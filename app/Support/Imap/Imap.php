<?php

namespace App\Support\Imap;

use Carbon\CarbonInterface;

/** IMAP's data formats (RFC 3501 §4, §9): strings, lists, dates and sequence sets. */
class Imap
{
    /** NIL, a quoted string, or a literal when the value has line breaks, quotes to spare, or bytes outside ASCII. */
    public static function string(?string $value): string
    {
        if ($value === null) {
            return 'NIL';
        }
        if (preg_match('/[\r\n\x00\x80-\xff]/', $value) || strlen($value) > 1000) {
            return self::literal($value);
        }

        return '"'.addcslashes($value, '"\\').'"';
    }

    public static function literal(string $value): string
    {
        return '{'.strlen($value)."}\r\n".$value;
    }

    /** @param array<int, string> $items */
    public static function list(array $items): string
    {
        return '('.implode(' ', $items).')';
    }

    /** INTERNALDATE: "04-Nov-2026 18:53:02 +0000". */
    public static function date(CarbonInterface $date): string
    {
        return $date->copy()->utc()->format('d-M-Y H:i:s').' +0000';
    }

    /**
     * Which of the given numbers a sequence set ("1:4,7,9:*") picks, in ascending order. "*" is the largest
     * number there is; a range may run either way.
     *
     * @param  array<int, int>  $numbers  the sequence numbers or UIDs that exist, ascending
     * @return array<int, int>
     */
    public static function set(string $set, array $numbers): array
    {
        if ($numbers === []) {
            return [];
        }
        $max = max($numbers);
        $wanted = [];
        foreach (explode(',', $set) as $piece) {
            $bounds = explode(':', trim($piece), 2);
            $value = fn (string $bound) => $bound === '*' ? $max : (ctype_digit($bound) ? (int) $bound : null);
            $from = $value($bounds[0]);
            $to = isset($bounds[1]) ? $value($bounds[1]) : $from;
            if ($from === null || $to === null) {
                throw new ImapError('BAD', 'Invalid sequence set');
            }
            [$low, $high] = [min($from, $to), max($from, $to)];
            foreach ($numbers as $number) {
                if ($number >= $low && $number <= $high) {
                    $wanted[$number] = true;
                }
            }
        }

        return array_values(array_filter($numbers, fn ($number) => isset($wanted[$number])));
    }

    /** "1,3:5" style, shortest form, for COPYUID and APPENDUID. @param array<int, int> $numbers */
    public static function compact(array $numbers): string
    {
        $parts = [];
        $start = $previous = null;
        foreach ($numbers as $number) {
            if ($start === null) {
                $start = $previous = $number;
            } elseif ($number === $previous + 1) {
                $previous = $number;
            } else {
                $parts[] = $start === $previous ? (string) $start : "{$start}:{$previous}";
                $start = $previous = $number;
            }
        }
        if ($start !== null) {
            $parts[] = $start === $previous ? (string) $start : "{$start}:{$previous}";
        }

        return implode(',', $parts);
    }
}
