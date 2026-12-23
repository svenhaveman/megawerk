<?php

namespace App\Console\Commands;

use App\Support\Imap\Session as ImapSession;
use App\Support\Smtp\Session as SmtpSession;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * IMAP and SMTP submission for mail apps: `mail:serve imap` (993) and `mail:serve smtp` (465), both with TLS from
 * the first byte (RFC 8314). Each connection gets its own process. --insecure serves plain text on 127.0.0.1 only,
 * for trying it out locally.
 */
class MailServe extends Command
{
    protected $signature = 'mail:serve {protocol : imap or smtp}
        {--host=0.0.0.0 : Address to listen on}
        {--port= : Port (993 for IMAP, 465 for SMTP)}
        {--cert= : TLS certificate chain (PEM)}
        {--key= : TLS private key (PEM)}
        {--insecure : No TLS, on 127.0.0.1 only}';

    protected $description = 'Serve IMAP or SMTP submission for mail apps';

    /** IMAP waits this long for a command (RFC 3501 asks for at least 30 minutes); SMTP less. */
    private const IDLE_TIMEOUT = ['imap' => 1800, 'smtp' => 300];

    /** Until someone signs in: seconds to do it in, and bytes a command may take. Anyone can connect. */
    private const SIGN_IN_TIMEOUT = 60;

    private const SIGN_IN_BYTES = 8192;

    /** A line without an end can't fill the memory. */
    private const MAX_LINE = 65536;

    /** Connections at the same time, each a process: in total, and from one address. */
    private const MAX_CONNECTIONS = 200;

    private const MAX_PER_ADDRESS = 20;

    /** How often an IDLE-ing client is told about new mail. */
    private const IDLE_POLL = 15;

    public function handle(): int
    {
        $protocol = strtolower((string) $this->argument('protocol'));
        if (! in_array($protocol, ['imap', 'smtp'], true)) {
            $this->error('Choose imap or smtp.');

            return self::INVALID;
        }
        $insecure = (bool) $this->option('insecure');
        $host = $insecure ? '127.0.0.1' : (string) $this->option('host');
        $port = (int) ($this->option('port') ?: ($protocol === 'imap' ? 993 : 465));
        $context = stream_context_create();
        if (! $insecure) {
            if (! is_readable((string) $this->option('cert')) || ! is_readable((string) $this->option('key'))) {
                $this->error('Give --cert and --key (or --insecure to try it locally).');

                return self::INVALID;
            }
            stream_context_set_option($context, ['ssl' => [
                'local_cert' => $this->option('cert'),
                'local_pk' => $this->option('key'),
                'crypto_method' => STREAM_CRYPTO_METHOD_TLSv1_2_SERVER | STREAM_CRYPTO_METHOD_TLSv1_3_SERVER,
                'disable_compression' => true,
                'honor_cipher_order' => true,
            ]]);
        }

        $server = @stream_socket_server("tcp://{$host}:{$port}", $errno, $error, STREAM_SERVER_BIND | STREAM_SERVER_LISTEN, $context);
        if (! $server) {
            $this->error("Can't listen on {$host}:{$port}: {$error}");

            return self::FAILURE;
        }
        $this->info(strtoupper($protocol)." on {$host}:{$port}".($insecure ? ' (no TLS)' : ' (TLS)'));
        $forking = function_exists('pcntl_fork');
        // Connections made before forking would be shared by every child.
        DB::disconnect();
        // Process ids, with the address each serves.
        $serving = [];

        while (true) {
            if ($forking) {
                while (($finished = pcntl_waitpid(-1, $status, WNOHANG)) > 0) {
                    unset($serving[$finished]);
                }
            }
            $connection = @stream_socket_accept($server, 5, $peer);
            if (! $connection) {
                continue;
            }
            $address = $this->address((string) $peer);
            if (count($serving) >= self::MAX_CONNECTIONS || count(array_keys($serving, $address, true)) >= self::MAX_PER_ADDRESS) {
                fclose($connection);

                continue;
            }
            $pid = $forking ? pcntl_fork() : 0;
            if ($pid > 0) {
                $serving[$pid] = $address;
                fclose($connection);

                continue;
            }
            if ($forking) {
                fclose($server);
            }
            try {
                $this->serve($protocol, $connection, $address, ! $insecure);
            } catch (Throwable $error) {
                report($error);
            } finally {
                @fclose($connection);
            }
            if ($forking) {
                exit(0);
            }
        }
    }

    /** "203.0.113.7:51234" or "[2001:db8::1]:51234" without the port. */
    private function address(string $peer): string
    {
        return trim(substr($peer, 0, (int) strrpos($peer, ':')), '[]');
    }

    /** @param resource $connection */
    private function serve(string $protocol, $connection, string $client, bool $tls): void
    {
        stream_set_timeout($connection, 15);
        if ($tls && ! @stream_socket_enable_crypto($connection, true, STREAM_CRYPTO_METHOD_TLSv1_2_SERVER | STREAM_CRYPTO_METHOD_TLSv1_3_SERVER)) {
            return;
        }
        stream_set_timeout($connection, self::SIGN_IN_TIMEOUT);

        $protocol === 'imap' ? $this->imap($connection, $client) : $this->smtp($connection, $client);
    }

    /** @param resource $connection */
    private function imap($connection, string $client): void
    {
        $session = new ImapSession($client);
        fwrite($connection, $session->greeting());
        while (! $session->closed && ! feof($connection)) {
            if ($session->idling()) {
                $read = [$connection];
                [$write, $except] = [null, null];
                // Some data may already sit in PHP's buffer after a TLS read.
                $ready = stream_get_meta_data($connection)['unread_bytes'] > 0 || @stream_select($read, $write, $except, self::IDLE_POLL) > 0;
                if (! $ready) {
                    fwrite($connection, $session->poll());

                    continue;
                }
            }
            $command = $this->imapCommand($connection, $session->signedIn() ? SmtpSession::MAX_SIZE + self::MAX_LINE : self::SIGN_IN_BYTES);
            if ($command === null) {
                return;
            }
            fwrite($connection, $session->handle($command));
            if ($session->signedIn()) {
                stream_set_timeout($connection, self::IDLE_TIMEOUT['imap']);
            }
        }
    }

    /** A command line with its literals read in: "{12}" asks for 12 bytes after a go-ahead, "{12+}" sends them right away. Null when the connection ends, or the command is larger than the limit. */
    private function imapCommand($connection, int $limit): ?string
    {
        $command = '';
        while (true) {
            $line = fgets($connection, self::MAX_LINE);
            if ($line === false) {
                return null;
            }
            $command .= $line;
            if (strlen($command) > $limit) {
                return null;
            }
            if (! preg_match('/\{(\d+)(\+?)\}\r?\n$/', $line, $match)) {
                return $command;
            }
            $size = (int) $match[1];
            if (strlen($command) + $size > $limit) {
                return null;
            }
            if ($match[2] === '') {
                fwrite($connection, "+ Ready for literal data\r\n");
            }
            $command = substr($command, 0, -strlen($line)).rtrim($line, "\r\n")."\r\n".$this->readBytes($connection, $size);
        }
    }

    private function readBytes($connection, int $size): string
    {
        $data = '';
        while (strlen($data) < $size && ! feof($connection)) {
            $chunk = fread($connection, min(65536, $size - strlen($data)));
            if ($chunk === false || ($chunk === '' && stream_get_meta_data($connection)['timed_out'])) {
                break;
            }
            $data .= $chunk;
        }

        return $data;
    }

    /** @param resource $connection */
    private function smtp($connection, string $client): void
    {
        $session = new SmtpSession((string) (config('megawerk.mail.imap_host') ?: config('megawerk.mail.mx_host') ?: gethostname()), $client);
        fwrite($connection, $session->greeting());
        while (! $session->closed && ($line = fgets($connection, $session->signedIn() ? self::MAX_LINE : self::SIGN_IN_BYTES)) !== false) {
            $response = $session->handle($line);
            if ($session->signedIn()) {
                stream_set_timeout($connection, self::IDLE_TIMEOUT['smtp']);
            }
            if ($response !== '') {
                fwrite($connection, $response);
            }
        }
    }
}
