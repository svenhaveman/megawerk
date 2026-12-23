<?php

namespace App\Support\Contacts;

use App\Models\Contact;
use Illuminate\Support\Collection;

/**
 * Contacts as CSV: Google Contacts' format (new and old column names) and Outlook's are read;
 * Google's current format is written, so files go back and forth.
 */
class ContactCsv
{
    private const SINGLE = [
        'first name' => 'given_name', 'given name' => 'given_name',
        'middle name' => 'middle_name', 'additional name' => 'middle_name',
        'last name' => 'family_name', 'family name' => 'family_name',
        'name prefix' => 'prefix', 'title' => 'prefix',
        'name suffix' => 'suffix', 'suffix' => 'suffix',
        'nickname' => 'nickname',
        'organization name' => 'company', 'organization 1 - name' => 'company', 'company' => 'company',
        'organization title' => 'job_title', 'organization 1 - title' => 'job_title', 'job title' => 'job_title',
        'organization department' => 'department', 'organization 1 - department' => 'department', 'department' => 'department',
        'birthday' => 'birthday',
        'notes' => 'notes',
        'labels' => 'labels', 'group membership' => 'labels', 'categories' => 'labels',
        'name' => 'name',
    ];

    /** Outlook's fixed columns. */
    private const OUTLOOK = [
        'e-mail address' => ['emails', null], 'e-mail 2 address' => ['emails', null], 'e-mail 3 address' => ['emails', null],
        'mobile phone' => ['phones', 'mobile'], 'home phone' => ['phones', 'home'], 'business phone' => ['phones', 'work'], 'primary phone' => ['phones', null], 'other phone' => ['phones', 'other'],
        'web page' => ['websites', null],
    ];

    /** @return list<array{fields: array, labels: list<string>}> */
    public static function parse(string $data): array
    {
        $data = preg_replace('/^\xEF\xBB\xBF/', '', $data);
        $stream = fopen('php://memory', 'r+');
        fwrite($stream, $data);
        rewind($stream);
        $header = fgetcsv($stream, escape: '');
        if (! $header) {
            return [];
        }
        $header = array_map(fn ($column) => strtolower(trim((string) $column)), $header);

        $contacts = [];
        while (($row = fgetcsv($stream, escape: '')) !== false && count($contacts) < 20000) {
            if ($row === [null]) {
                continue;
            }
            $fields = ['emails' => [], 'phones' => [], 'addresses' => [], 'websites' => []];
            $labels = [];
            $multi = [];
            foreach ($header as $index => $column) {
                $value = trim((string) ($row[$index] ?? ''));
                if ($value === '') {
                    continue;
                }
                if (preg_match('/^(e-mail|phone|address|website) (\d+) - (label|type|value|formatted|street|city|po box|region|postal code|country|extended address)$/', $column, $match)) {
                    $multi[$match[1]][(int) $match[2]][$match[3]] = $value;
                } elseif (isset(self::OUTLOOK[$column])) {
                    [$kind, $label] = self::OUTLOOK[$column];
                    $fields[$kind][] = ['value' => mb_substr($value, 0, 255), 'label' => $label];
                } elseif (isset(self::SINGLE[$column])) {
                    $key = self::SINGLE[$column];
                    if ($key === 'labels') {
                        $labels = array_merge($labels, self::labels($value));
                    } else {
                        $fields[$key] = $key === 'notes' ? mb_substr($value, 0, 10000) : mb_substr($value, 0, 255);
                    }
                }
            }
            foreach ($multi as $kind => $entries) {
                ksort($entries);
                foreach ($entries as $entry) {
                    $label = self::label($entry['label'] ?? $entry['type'] ?? null);
                    if ($kind === 'address') {
                        $address = array_filter([
                            'street' => $entry['street'] ?? (isset($entry['formatted']) && ! isset($entry['city']) ? $entry['formatted'] : null),
                            'city' => $entry['city'] ?? null, 'region' => $entry['region'] ?? null,
                            'postcode' => $entry['postal code'] ?? null, 'country' => $entry['country'] ?? null, 'label' => $label,
                        ]);
                        if (count(array_diff_key($address, ['label' => true]))) {
                            $fields['addresses'][] = $address;
                        }

                        continue;
                    }
                    // Google puts several values in one cell, separated by " ::: ".
                    foreach (explode(' ::: ', $entry['value'] ?? '') as $value) {
                        if (trim($value) !== '') {
                            $fields[['e-mail' => 'emails', 'phone' => 'phones', 'website' => 'websites'][$kind]][] = ['value' => mb_substr(trim($value), 0, 255), 'label' => $label];
                        }
                    }
                }
            }
            $fields['emails'] = array_values(array_filter($fields['emails'], fn ($email) => filter_var($email['value'], FILTER_VALIDATE_EMAIL)));
            $fields['websites'] = array_values(array_filter($fields['websites'], fn ($site) => preg_match('#^https?://#i', $site['value'])));
            if (isset($fields['name']) && empty($fields['given_name']) && empty($fields['family_name'])) {
                $fields['given_name'] = $fields['name'];
            }
            unset($fields['name']);
            $fields['birthday'] = VCard::birthday($fields['birthday'] ?? null);
            if (array_filter($fields)) {
                $contacts[] = ['fields' => $fields, 'labels' => array_values(array_unique($labels))];
            }
        }
        fclose($stream);

        return $contacts;
    }

    /** @param Collection<int, Contact> $contacts */
    public static function export(Collection $contacts): string
    {
        $count = fn (string $field) => max(1, (int) $contacts->max(fn (Contact $contact) => count($contact->{$field} ?? [])));
        [$emails, $phones, $addresses, $websites] = [$count('emails'), $count('phones'), $count('addresses'), $count('websites')];

        $header = ['First Name', 'Middle Name', 'Last Name', 'Name Prefix', 'Name Suffix', 'Nickname', 'Organization Name', 'Organization Title', 'Organization Department', 'Birthday', 'Notes', 'Labels'];
        for ($i = 1; $i <= $emails; $i++) {
            array_push($header, "E-mail {$i} - Label", "E-mail {$i} - Value");
        }
        for ($i = 1; $i <= $phones; $i++) {
            array_push($header, "Phone {$i} - Label", "Phone {$i} - Value");
        }
        for ($i = 1; $i <= $addresses; $i++) {
            array_push($header, "Address {$i} - Label", "Address {$i} - Street", "Address {$i} - City", "Address {$i} - Region", "Address {$i} - Postal Code", "Address {$i} - Country");
        }
        for ($i = 1; $i <= $websites; $i++) {
            array_push($header, "Website {$i} - Label", "Website {$i} - Value");
        }

        $stream = fopen('php://memory', 'r+');
        fputcsv($stream, $header, escape: '');
        foreach ($contacts as $contact) {
            $row = [$contact->given_name, $contact->middle_name, $contact->family_name, $contact->prefix, $contact->suffix, $contact->nickname, $contact->company, $contact->job_title, $contact->department, $contact->birthday, $contact->notes,
                collect(['* myContacts'])->concat($contact->labels->pluck('name'))->implode(' ::: ')];
            foreach ([['emails', $emails], ['phones', $phones]] as [$field, $max]) {
                for ($i = 0; $i < $max; $i++) {
                    $entry = $contact->{$field}[$i] ?? null;
                    array_push($row, $entry ? ucfirst((string) ($entry['label'] ?? '')) : '', $entry['value'] ?? '');
                }
            }
            for ($i = 0; $i < $addresses; $i++) {
                $entry = $contact->addresses[$i] ?? [];
                array_push($row, ucfirst((string) ($entry['label'] ?? '')), $entry['street'] ?? '', $entry['city'] ?? '', $entry['region'] ?? '', $entry['postcode'] ?? '', $entry['country'] ?? '');
            }
            for ($i = 0; $i < $websites; $i++) {
                $entry = $contact->websites[$i] ?? null;
                array_push($row, '', $entry['value'] ?? '');
            }
            // Cells starting like a formula are quoted, so spreadsheets don't run them (phone numbers like +31 6… stay as they are).
            fputcsv($stream, array_map(fn ($cell) => is_string($cell) && preg_match('/^[=+\-@\t\r]/', $cell) && ! preg_match('/^[+\-][\d\s().\-]+$/', $cell) ? "'".$cell : $cell, $row), escape: '');
        }
        rewind($stream);
        $csv = stream_get_contents($stream);
        fclose($stream);

        return $csv;
    }

    /** @return list<string> */
    private static function labels(string $value): array
    {
        return array_values(array_filter(array_map(
            fn ($label) => mb_substr(trim(ltrim(trim($label), '*')), 0, 100),
            preg_split('/ ::: |;/', $value),
        ), fn ($label) => $label !== '' && ! in_array(strtolower($label), ['mycontacts', 'my contacts', 'starred'], true)));
    }

    private static function label(?string $value): ?string
    {
        $value = strtolower(trim(ltrim((string) $value, '* ')));

        return match (true) {
            $value === '' => null,
            str_contains($value, 'mobile') || str_contains($value, 'cell') => 'mobile',
            str_contains($value, 'work') || str_contains($value, 'business') => 'work',
            str_contains($value, 'home') => 'home',
            str_contains($value, 'fax') => 'fax',
            str_contains($value, 'main') => 'main',
            default => 'other',
        };
    }
}
