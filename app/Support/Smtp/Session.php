<?php

namespace App\Support\Smtp;

use App\Models\Mailbox;
use App\Models\MailMessage;
use App\Support\Mail\AppPasswords;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\Postman;
use App\Support\Mail\RawMessages;
use Throwable;

/**
 * One SMTP submission connection (RFC 6409, over implicit TLS per RFC 8314):
 * a mail app signs in with an app password and hands over messages, which
 * MegaWerk sends as if written in the webmail (a copy in Sent, delivery to
 * colleagues here, DKIM-signed mail to everyone else). Like the IMAP
 * session, it never touches a socket: the server feeds it lines.
 */
class Session
{
    public const MAX_SIZE = 50 * 1024 * 1024;

    private const MAX_RECIPIENTS = 100;

    public bool $closed = false;

    private ?Mailbox $mailbox = null;

    private ?string $from = null;

    /** @var array<int, string> */
    private array $recipients = [];

    /** null, or what AUTH is waiting for: "plain", "login-user", "login-password" */
    private ?string $authenticating = null;

    private ?string $loginUser = null;

    private ?string $data = null;

    private bool $tooBig = false;

    public function __construct(private string $host, private string $client = 'unknown') {}

    public function greeting(): string
    {
        return "220 {$this->host} ESMTP MegaWerk\r\n";
    }

    public function signedIn(): bool
    {
        return $this->mailbox !== null;
    }

    public function receivingData(): bool
    {
        return $this->data !== null;
    }

    public function handle(string $line): string
    {
        $line = rtrim($line, "\r\n");
        if ($this->data !== null) {
            return $this->dataLine($line);
        }
        if ($this->authenticating !== null) {
            return $this->authStep($line);
        }
        [$verb, $argument] = array_pad(explode(' ', $line, 2), 2, '');

        return match (strtoupper($verb)) {
            'EHLO' => $this->reset() ?? "250-{$this->host}\r\n250-AUTH PLAIN LOGIN\r\n250-SIZE ".self::MAX_SIZE."\r\n250-8BITMIME\r\n250-ENHANCEDSTATUSCODES\r\n250 PIPELINING\r\n",
            'HELO' => $this->reset() ?? "250 {$this->host}\r\n",
            'AUTH' => $this->auth($argument),
            'MAIL' => $this->mail($argument),
            'RCPT' => $this->rcpt($argument),
            'DATA' => $this->startData(),
            'RSET' => $this->reset() ?? "250 2.0.0 OK\r\n",
            'NOOP' => "250 2.0.0 OK\r\n",
            'VRFY' => "252 2.5.0 Send some mail and see\r\n",
            'QUIT' => $this->quit(),
            'STARTTLS' => "502 5.5.1 This port speaks TLS from the start\r\n",
            default => "500 5.5.2 Command not recognised\r\n",
        };
    }

    private function reset(): null
    {
        [$this->from, $this->recipients, $this->data, $this->tooBig] = [null, [], null, false];

        return null;
    }

    private function quit(): string
    {
        $this->closed = true;

        return "221 2.0.0 Bye\r\n";
    }

    // --- Signing in ------------------------------------------------------------

    private function auth(string $argument): string
    {
        if ($this->mailbox) {
            return "503 5.5.1 Already signed in\r\n";
        }
        [$mechanism, $initial] = array_pad(explode(' ', trim($argument), 2), 2, null);

        return match (strtoupper((string) $mechanism)) {
            'PLAIN' => $initial !== null ? $this->plain($initial) : $this->ask('plain', ''),
            'LOGIN' => $initial !== null ? $this->loginUser($initial) : $this->ask('login-user', base64_encode('Username:')),
            default => "504 5.5.4 Use PLAIN or LOGIN\r\n",
        };
    }

    private function ask(string $step, string $prompt): string
    {
        $this->authenticating = $step;

        return "334 {$prompt}\r\n";
    }

    private function authStep(string $line): string
    {
        $step = $this->authenticating;
        $this->authenticating = null;
        if ($line === '*') {
            return "501 5.0.0 Authentication cancelled\r\n";
        }

        return match ($step) {
            'plain' => $this->plain($line),
            'login-user' => $this->loginUser($line),
            default => $this->signIn((string) $this->loginUser, (string) base64_decode($line, true)),
        };
    }

    private function loginUser(string $encoded): string
    {
        $this->loginUser = (string) base64_decode($encoded, true);

        return $this->ask('login-password', base64_encode('Password:'));
    }

    private function plain(string $encoded): string
    {
        $parts = explode("\0", (string) base64_decode(trim($encoded), true));

        return count($parts) === 3 ? $this->signIn($parts[1], $parts[2]) : "501 5.5.2 Malformed credentials\r\n";
    }

    private function signIn(string $user, string $password): string
    {
        $this->mailbox = AppPasswords::authenticate($user, $password, $this->client);

        return $this->mailbox
            ? "235 2.7.0 Signed in\r\n"
            : "535 5.7.8 Wrong address or app password. Make an app password in Settings > Mail apps.\r\n";
    }

    // --- The envelope -------------------------------------------------------------

    private function mail(string $argument): string
    {
        if (! $this->mailbox) {
            return "530 5.7.0 Sign in first\r\n";
        }
        if (! preg_match('/^FROM:\s*<([^>]*)>(.*)$/i', $argument, $match)) {
            return "501 5.5.4 Use MAIL FROM:<address>\r\n";
        }
        if (preg_match('/\bSIZE=(\d+)/i', $match[2], $size) && (int) $size[1] > self::MAX_SIZE) {
            return "552 5.3.4 Messages can be 50 MB at most\r\n";
        }
        $address = strtolower(trim($match[1]));
        // Only as yourself: your address, or one of your aliases.
        if (Mailboxes::byAddress([$address])->first()?->id !== $this->mailbox->id) {
            return "553 5.7.1 You can only send as {$this->mailbox->address}\r\n";
        }
        $this->reset();
        $this->from = $address;

        return "250 2.1.0 OK\r\n";
    }

    private function rcpt(string $argument): string
    {
        if ($this->from === null) {
            return "503 5.5.1 MAIL FROM first\r\n";
        }
        if (! preg_match('/^TO:\s*<([^>]+)>/i', $argument, $match) || ! filter_var(trim($match[1]), FILTER_VALIDATE_EMAIL)) {
            return "501 5.1.3 Use RCPT TO:<address>\r\n";
        }
        if (count($this->recipients) >= self::MAX_RECIPIENTS) {
            return "452 4.5.3 Too many recipients\r\n";
        }
        $this->recipients[] = strtolower(trim($match[1]));

        return "250 2.1.5 OK\r\n";
    }

    private function startData(): string
    {
        if ($this->from === null || $this->recipients === []) {
            return "503 5.5.1 MAIL FROM and RCPT TO first\r\n";
        }
        $this->data = '';

        return "354 End data with <CR><LF>.<CR><LF>\r\n";
    }

    private function dataLine(string $line): string
    {
        if ($line !== '.') {
            if (! $this->tooBig) {
                // A leading dot was doubled by the client (RFC 5321 §4.5.2).
                $this->data .= (str_starts_with($line, '.') ? substr($line, 1) : $line)."\r\n";
                $this->tooBig = strlen($this->data) > self::MAX_SIZE;
            }

            return '';
        }
        [$raw, $tooBig, $recipients] = [(string) $this->data, $this->tooBig, $this->recipients];
        $this->reset();
        if ($tooBig) {
            return "552 5.3.4 Messages can be 50 MB at most\r\n";
        }
        try {
            $sent = $this->send($raw, $recipients);
        } catch (Throwable $error) {
            report($error);

            return "451 4.3.0 Couldn't send just now; try again\r\n";
        }

        return "250 2.0.0 OK sent as {$sent->message_id}\r\n";
    }

    /** Send a message as written in the webmail: its parts kept, envelope recipients outside To and Cc as Bcc. */
    private function send(string $raw, array $recipients): MailMessage
    {
        $postman = app(Postman::class);
        $draft = $postman->import($this->mailbox, $raw, [MailMessage::DRAFT], true);
        $listed = collect([...$draft->to, ...$draft->cc])->pluck('email')->map(fn ($email) => strtolower($email))->all();
        $bcc = array_values(array_diff($recipients, $listed));
        $named = fn (array $people) => array_values(array_filter($people, fn ($person) => in_array(strtolower($person['email']), $recipients, true)));

        $sent = $postman->send($this->mailbox, [
            'to' => $named($draft->to),
            'cc' => $named($draft->cc),
            'bcc' => array_map(fn ($email) => ['name' => null, 'email' => $email], $bcc),
            'subject' => $draft->subject,
            'html' => $draft->html,
            'in_reply_to' => $draft->in_reply_to,
            'message_id' => $draft->message_id,
        ], $draft);
        // In Sent, the app finds exactly what it sent.
        RawMessages::store($sent, $raw);

        return $sent;
    }
}
