<?php

namespace App\Support\Imap;

/**
 * Splits an IMAP command's arguments (RFC 3501 §9): atoms, "quoted strings",
 * {n} literals (already read in by the connection) and (parenthesised lists),
 * keeping section specifiers such as BODY.PEEK[HEADER.FIELDS (FROM)]<0.100>
 * in one piece. Lists become arrays; everything else a string.
 */
class Parser
{
    private int $at = 0;

    private function __construct(private string $input) {}

    /** @return array<int, string|array> */
    public static function parse(string $input): array
    {
        $parser = new self($input);
        $values = $parser->values(null);
        if ($parser->at < strlen($input)) {
            throw new ImapError('BAD', 'Unexpected ")"');
        }

        return $values;
    }

    private function values(?string $closing): array
    {
        $values = [];
        $length = strlen($this->input);
        while ($this->at < $length) {
            $char = $this->input[$this->at];
            if ($char === ' ' || $char === "\r" || $char === "\n") {
                $this->at++;

                continue;
            }
            if ($char === ')') {
                if ($closing === null) {
                    return $values;
                }
                $this->at++;

                return $values;
            }
            if ($char === '(') {
                $this->at++;
                $values[] = $this->values(')');

                continue;
            }
            $values[] = match ($char) {
                '"' => $this->quoted(),
                '{' => $this->literal(),
                default => $this->atom(),
            };
        }
        if ($closing !== null) {
            throw new ImapError('BAD', 'Missing ")"');
        }

        return $values;
    }

    private function quoted(): string
    {
        $value = '';
        $this->at++;
        while ($this->at < strlen($this->input)) {
            $char = $this->input[$this->at++];
            if ($char === '\\' && $this->at < strlen($this->input)) {
                $value .= $this->input[$this->at++];
            } elseif ($char === '"') {
                return $value;
            } else {
                $value .= $char;
            }
        }
        throw new ImapError('BAD', 'Unterminated string');
    }

    private function literal(): string
    {
        if (! preg_match('/\G\{(\d+)\+?\}\r\n/', $this->input, $match, 0, $this->at)) {
            return $this->atom();
        }
        $this->at += strlen($match[0]);
        $value = substr($this->input, $this->at, (int) $match[1]);
        $this->at += (int) $match[1];

        return $value;
    }

    /** An atom, with any [section] and <partial> in it read whole. */
    private function atom(): string
    {
        $start = $this->at;
        $depth = 0;
        $length = strlen($this->input);
        while ($this->at < $length) {
            $char = $this->input[$this->at];
            if ($char === '[') {
                $depth++;
            } elseif ($char === ']') {
                $depth--;
            } elseif ($depth === 0 && ($char === ' ' || $char === '(' || $char === ')' || $char === "\r" || $char === "\n")) {
                break;
            }
            $this->at++;
        }

        return substr($this->input, $start, $this->at - $start);
    }
}
