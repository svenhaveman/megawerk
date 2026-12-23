<?php

namespace App\Support\Imap;

use ZBateson\MailMimeParser\MailMimeParser;

/**
 * A message's MIME structure as IMAP describes it (RFC 3501 §6.4.5, §7.4.2):
 * byte-exact sections (BODY[1.2], BODY[HEADER.FIELDS (…)], …), ENVELOPE and
 * BODYSTRUCTURE. Parts are split from the source without decoding anything,
 * so a part fetched later is exactly what the structure described.
 */
class Mime
{
    /** @var array{header: string, body: string, type: string, subtype: string, params: array<string, string>, headers: array<string, string>, children: array, message: ?array} */
    private array $root;

    public function __construct(private string $raw)
    {
        $this->root = self::parse($raw);
    }

    public function size(): int
    {
        return strlen($this->raw);
    }

    /** The bytes of a section: "", "HEADER", "TEXT", "1.2", "2.MIME", "HEADER.FIELDS (FROM TO)", "1.HEADER.FIELDS.NOT (…)". */
    public function section(string $spec): ?string
    {
        $spec = trim($spec);
        if ($spec === '') {
            return $this->raw;
        }
        preg_match('/^((?:\d+\.)*\d+)?\.?(HEADER\.FIELDS(?:\.NOT)?\s*\((.*)\)|HEADER|TEXT|MIME)?$/i', $spec, $match);
        if (! $match) {
            return null;
        }
        $path = $match[1] ?? '';
        $what = strtoupper(preg_replace('/\s*\(.*$/', '', $match[2] ?? ''));
        $fields = isset($match[3]) ? array_map('strtolower', preg_split('/\s+/', trim(str_replace('"', '', $match[3])))) : [];

        // The message whose HEADER/TEXT is meant, and the part a number points at.
        $message = $this->root;
        $part = null;
        if ($path !== '') {
            foreach (explode('.', $path) as $i => $number) {
                $container = $i === 0 ? $message : ($part['message'] ?? $part);
                if ($i > 0 && $part['message']) {
                    $message = $part['message'];
                }
                $part = self::child($container, (int) $number);
                if (! $part) {
                    return null;
                }
            }
        }

        return match (true) {
            $what === '' => $part['body'],
            $what === 'MIME' => $part ? $part['header'] : null,
            default => (function () use ($part, $message, $what, $fields) {
                // HEADER and TEXT of a numbered part only exist for an attached message.
                $target = $part ? $part['message'] : $message;
                if (! $target) {
                    return null;
                }

                return match ($what) {
                    'TEXT' => $target['body'],
                    'HEADER' => $target['header'],
                    default => self::headerFields($target['header'], $fields, str_ends_with($what, '.NOT')),
                };
            })(),
        };
    }

    public function envelope(): string
    {
        return self::envelopeOf($this->root);
    }

    public function bodyStructure(bool $extensible = true): string
    {
        return self::structure($this->root, $extensible);
    }

    // ---------------------------------------------------------------------

    private static function parse(string $raw): array
    {
        if (str_starts_with($raw, "\r\n")) {
            [$header, $body] = ["\r\n", substr($raw, 2)];
        } else {
            $end = strpos($raw, "\r\n\r\n");
            [$header, $body] = $end === false ? [$raw, ''] : [substr($raw, 0, $end + 4), substr($raw, $end + 4)];
        }
        $headers = self::headers($header);
        [$type, $params] = self::typed($headers['content-type'] ?? 'text/plain; charset=us-ascii');
        [$main, $sub] = array_pad(explode('/', $type, 2), 2, '');
        $part = ['header' => $header, 'body' => $body, 'type' => $main ?: 'text', 'subtype' => $sub ?: 'plain', 'params' => $params, 'headers' => $headers, 'children' => [], 'message' => null];

        if ($part['type'] === 'multipart' && ($params['boundary'] ?? '') !== '') {
            $delimiter = '--'.$params['boundary'];
            $lines = preg_split('/(?<=\r\n)/', "\r\n".$body);
            $chunks = [];
            $current = null;
            foreach ($lines as $line) {
                $bare = rtrim($line, "\r\n");
                if ($bare === $delimiter.'--' || rtrim($bare, " \t") === $delimiter.'--') {
                    if ($current !== null) {
                        $chunks[] = $current;
                    }
                    $current = null;
                    break;
                }
                if (rtrim($bare, " \t") === $delimiter) {
                    if ($current !== null) {
                        $chunks[] = $current;
                    }
                    $current = '';

                    continue;
                }
                if ($current !== null) {
                    $current .= $line;
                }
            }
            if ($current !== null) {
                $chunks[] = $current;
            }
            // The CRLF before a delimiter belongs to the delimiter.
            $part['children'] = array_map(fn ($chunk) => self::parse(str_ends_with($chunk, "\r\n") ? substr($chunk, 0, -2) : $chunk), $chunks);
        } elseif ($part['type'] === 'message' && $part['subtype'] === 'rfc822') {
            $part['message'] = self::parse($body);
        }

        return $part;
    }

    private static function child(array $container, int $number): ?array
    {
        if ($container['type'] === 'multipart') {
            return $container['children'][$number - 1] ?? null;
        }

        // A single-part message is its own part 1.
        return $number === 1 ? $container : null;
    }

    /** @return array<string, string> first occurrence of each header, unfolded */
    private static function headers(string $block): array
    {
        $headers = [];
        foreach (preg_split('/\r\n(?![ \t])/', rtrim($block, "\r\n")) as $line) {
            if (str_contains($line, ':')) {
                $name = strtolower(trim(substr($line, 0, strpos($line, ':'))));
                $headers[$name] ??= trim(preg_replace('/\r\n[ \t]+/', ' ', substr($line, strpos($line, ':') + 1)));
            }
        }

        return $headers;
    }

    /** @return array{0: string, 1: array<string, string>} "text/plain; charset=utf-8" → ["text/plain", ["charset" => "utf-8"]] */
    private static function typed(string $value): array
    {
        $parts = str_getcsv($value, ';', '"', '');
        $type = strtolower(trim(array_shift($parts)));
        $params = [];
        foreach ($parts as $param) {
            if (str_contains($param, '=')) {
                [$name, $v] = explode('=', $param, 2);
                $params[strtolower(trim($name))] = trim(trim($v), '"');
            }
        }

        return [$type, $params];
    }

    private static function headerFields(string $block, array $fields, bool $not): string
    {
        $out = '';
        foreach (preg_split('/(?<=\r\n)(?![ \t])/', $block) as $line) {
            if (! str_contains($line, ':')) {
                continue;
            }
            $name = strtolower(trim(substr($line, 0, strpos($line, ':'))));
            if (in_array($name, $fields, true) !== $not) {
                $out .= str_ends_with($line, "\r\n") ? $line : $line."\r\n";
            }
        }

        return $out."\r\n";
    }

    private static function structure(array $part, bool $extensible): string
    {
        if ($part['type'] === 'multipart') {
            $children = implode('', array_map(fn ($child) => self::structure($child, $extensible), $part['children'] ?: [self::parse("\r\n")]));
            $extension = $extensible ? ' '.self::params($part['params']).' '.self::disposition($part).' NIL NIL' : '';

            return '('.$children.' '.Imap::string(strtoupper($part['subtype'])).$extension.')';
        }
        $fields = [
            Imap::string(strtoupper($part['type'])),
            Imap::string(strtoupper($part['subtype'])),
            self::params($part['params']),
            Imap::string($part['headers']['content-id'] ?? null),
            Imap::string($part['headers']['content-description'] ?? null),
            Imap::string(strtoupper($part['headers']['content-transfer-encoding'] ?? '7BIT')),
            (string) strlen($part['body']),
        ];
        if ($part['type'] === 'text') {
            $fields[] = (string) self::lines($part['body']);
        } elseif ($part['message']) {
            $fields[] = self::envelopeOf($part['message']);
            $fields[] = self::structure($part['message'], $extensible);
            $fields[] = (string) self::lines($part['body']);
        }
        if ($extensible) {
            array_push($fields, 'NIL', self::disposition($part), 'NIL', 'NIL');
        }

        return '('.implode(' ', $fields).')';
    }

    private static function lines(string $body): int
    {
        return substr_count($body, "\r\n") + ($body !== '' && ! str_ends_with($body, "\r\n") ? 1 : 0);
    }

    private static function params(array $params): string
    {
        if (! $params) {
            return 'NIL';
        }

        return '('.implode(' ', array_map(fn ($name, $value) => Imap::string(strtoupper($name)).' '.Imap::string($value), array_keys($params), $params)).')';
    }

    private static function disposition(array $part): string
    {
        $header = $part['headers']['content-disposition'] ?? null;
        if (! $header) {
            return 'NIL';
        }
        [$kind, $params] = self::typed($header);

        return '('.Imap::string(strtoupper($kind)).' '.self::params($params).')';
    }

    private static function envelopeOf(array $message): string
    {
        $headers = $message['headers'];
        $parsed = (new MailMimeParser)->parse($message['header'], false);
        $addresses = function (string $name) use ($parsed, $headers) {
            if (! isset($headers[$name])) {
                return 'NIL';
            }
            $list = $parsed->getHeader($name)?->getAddresses() ?? [];
            if (! $list) {
                return 'NIL';
            }

            return '('.implode('', array_map(function ($address) {
                $email = $address->getEmail();
                [$local, $host] = array_pad(explode('@', $email, 2), 2, null);
                $display = $address->getName();
                $display = $display !== '' && $display !== null && preg_match('/[^\x20-\x7e]/', $display)
                    ? mb_encode_mimeheader($display, 'UTF-8', 'B', '') : ($display ?: null);

                return '('.Imap::string($display).' NIL '.Imap::string($local).' '.Imap::string($host).')';
            }, $list)).')';
        };
        $from = $addresses('from');

        return '('.implode(' ', [
            Imap::string($headers['date'] ?? null),
            Imap::string($headers['subject'] ?? null),
            $from,
            isset($headers['sender']) ? $addresses('sender') : $from,
            isset($headers['reply-to']) ? $addresses('reply-to') : $from,
            $addresses('to'),
            $addresses('cc'),
            $addresses('bcc'),
            Imap::string($headers['in-reply-to'] ?? null),
            Imap::string($headers['message-id'] ?? null),
        ]).')';
    }
}
