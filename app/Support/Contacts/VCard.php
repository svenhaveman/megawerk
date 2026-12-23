<?php

namespace App\Support\Contacts;

use App\Models\Contact;
use Sabre\VObject\Component\VCard as VObjectCard;
use Sabre\VObject\Reader;
use Sabre\VObject\Splitter\VCard as VCardSplitter;
use Throwable;

/** Contacts as vCards (RFC 6350, written as 3.0 for the widest support), read and written with sabre/vobject. */
class VCard
{
    private const LABELS = ['home' => 'HOME', 'work' => 'WORK', 'mobile' => 'CELL', 'main' => 'VOICE', 'fax' => 'FAX', 'other' => 'OTHER'];

    public static function build(Contact $contact): string
    {
        $card = new VObjectCard(['VERSION' => '3.0', 'PRODID' => '-//MegaWerk//Contacts//EN', 'UID' => $contact->uid ?: $contact->id]);
        $card->add('FN', $contact->displayName() ?: '(no name)');
        $card->add('N', [(string) $contact->family_name, (string) $contact->given_name, (string) $contact->middle_name, (string) $contact->prefix, (string) $contact->suffix]);
        if ($contact->nickname) {
            $card->add('NICKNAME', $contact->nickname);
        }
        if ($contact->company || $contact->department) {
            $card->add('ORG', array_values(array_filter([(string) $contact->company, $contact->department], fn ($part) => $part !== null)));
        }
        if ($contact->job_title) {
            $card->add('TITLE', $contact->job_title);
        }
        foreach ($contact->emails ?? [] as $email) {
            $card->add('EMAIL', $email['value'], ['TYPE' => array_values(array_filter(['INTERNET', self::LABELS[$email['label'] ?? ''] ?? null]))]);
        }
        foreach ($contact->phones ?? [] as $phone) {
            $card->add('TEL', $phone['value'], ['TYPE' => self::LABELS[$phone['label'] ?? ''] ?? 'VOICE']);
        }
        foreach ($contact->addresses ?? [] as $address) {
            $card->add('ADR', ['', '', (string) ($address['street'] ?? ''), (string) ($address['city'] ?? ''), (string) ($address['region'] ?? ''), (string) ($address['postcode'] ?? ''), (string) ($address['country'] ?? '')], ['TYPE' => self::LABELS[$address['label'] ?? ''] ?? 'HOME']);
        }
        foreach ($contact->websites ?? [] as $site) {
            $card->add('URL', $site['value']);
        }
        if ($contact->birthday) {
            $card->add('BDAY', str_starts_with($contact->birthday, '--') ? $contact->birthday : str_replace('-', '', $contact->birthday));
        }
        if ($contact->notes) {
            $card->add('NOTE', $contact->notes);
        }
        if ([$type, $bytes] = Photo::decode($contact->photo)) {
            $card->add('PHOTO', $bytes, ['ENCODING' => 'b', 'TYPE' => strtoupper(substr($type, 6))]);
        }
        if ($contact->relationLoaded('labels') && $contact->labels->isNotEmpty()) {
            $card->add('CATEGORIES', $contact->labels->pluck('name')->all());
        }
        $card->add('REV', $contact->updated_at?->utc()->format('Ymd\THis\Z') ?? now()->utc()->format('Ymd\THis\Z'));

        return $card->serialize();
    }

    /**
     * Every contact in a .vcf file (one or many cards), in Contact's fields plus its categories.
     *
     * @return list<array{fields: array, labels: list<string>, uid: ?string}>
     */
    public static function parseMany(string $data): array
    {
        $cards = [];
        try {
            $splitter = new VCardSplitter($data, Reader::OPTION_FORGIVING);
            while (($card = $splitter->getNext()) && count($cards) < 20000) {
                if ($parsed = self::fields($card)) {
                    $cards[] = $parsed;
                }
            }
        } catch (Throwable) {
            // A broken card ends the file; what was read so far is kept.
        }

        return $cards;
    }

    /** @return array{fields: array, labels: list<string>, uid: ?string}|null */
    public static function parse(string $data): ?array
    {
        try {
            $card = Reader::read($data, Reader::OPTION_FORGIVING);
        } catch (Throwable) {
            return null;
        }

        return $card instanceof VObjectCard ? self::fields($card) : null;
    }

    /** @return array{fields: array, labels: list<string>, uid: ?string}|null */
    private static function fields(VObjectCard $card): ?array
    {
        $text = fn ($property) => $property ? mb_substr(trim((string) $property), 0, 255) : null;
        $label = function ($property): ?string {
            $types = array_map('strtoupper', explode(',', implode(',', (array) ($property['TYPE']?->getParts() ?? []))));
            foreach (['CELL' => 'mobile', 'WORK' => 'work', 'HOME' => 'home', 'FAX' => 'fax'] as $type => $name) {
                if (in_array($type, $types, true)) {
                    return $name;
                }
            }

            return null;
        };

        $n = isset($card->N) ? $card->N->getParts() : [];
        $org = isset($card->ORG) ? $card->ORG->getParts() : [];
        $fields = [
            'family_name' => $text($n[0] ?? null),
            'given_name' => $text($n[1] ?? null),
            'middle_name' => $text($n[2] ?? null),
            'prefix' => $text($n[3] ?? null),
            'suffix' => $text($n[4] ?? null),
            'nickname' => $text($card->NICKNAME ?? null),
            'company' => $text($org[0] ?? null),
            'department' => $text($org[1] ?? null),
            'job_title' => $text($card->TITLE ?? null),
            'notes' => isset($card->NOTE) ? mb_substr((string) $card->NOTE, 0, 10000) : null,
            'birthday' => self::birthday(isset($card->BDAY) ? (string) $card->BDAY : null),
            'emails' => collect($card->select('EMAIL'))->map(fn ($email) => ['value' => mb_substr(trim((string) $email), 0, 255), 'label' => $label($email)])->filter(fn ($email) => filter_var($email['value'], FILTER_VALIDATE_EMAIL))->values()->take(20)->all(),
            'phones' => collect($card->select('TEL'))->map(fn ($phone) => ['value' => mb_substr(preg_replace('/^tel:/i', '', trim((string) $phone)), 0, 64), 'label' => $label($phone)])->filter(fn ($phone) => $phone['value'] !== '')->values()->take(20)->all(),
            'addresses' => collect($card->select('ADR'))->map(function ($address) use ($label) {
                $parts = $address->getParts();

                return array_filter(['street' => trim(($parts[1] ?? '').' '.($parts[2] ?? '')), 'city' => $parts[3] ?? '', 'region' => $parts[4] ?? '', 'postcode' => $parts[5] ?? '', 'country' => $parts[6] ?? '', 'label' => $label($address)], fn ($value) => $value !== '' && $value !== null);
            })->filter(fn ($address) => count(array_diff_key($address, ['label' => true])) > 0)->values()->take(10)->all(),
            'photo' => self::photo($card),
            'websites' => collect($card->select('URL'))->map(fn ($url) => ['value' => mb_substr(trim((string) $url), 0, 500)])->filter(fn ($url) => preg_match('#^https?://#i', $url['value']))->values()->take(10)->all(),
        ];
        // A card with only FN: put it in the given name.
        if (! $fields['given_name'] && ! $fields['family_name'] && isset($card->FN) && trim((string) $card->FN) !== '' && ! $fields['company']) {
            $fields['given_name'] = $text($card->FN);
        }
        if (! array_filter($fields)) {
            return null;
        }

        return [
            'fields' => $fields,
            'labels' => isset($card->CATEGORIES) ? array_values(array_filter(array_map(fn ($name) => mb_substr(trim($name), 0, 100), $card->CATEGORIES->getParts()))) : [],
            'uid' => isset($card->UID) ? mb_substr((string) $card->UID, 0, 255) : null,
        ];
    }

    /** "1990-05-17", "19900517", "--0517" or "--05-17" → "1990-05-17" / "--05-17". */
    /** An embedded picture (vCard 3 base64, or a vCard 4 data: URI); pictures elsewhere on the web are left out. */
    private static function photo(VObjectCard $card): ?string
    {
        if (! isset($card->PHOTO)) {
            return null;
        }
        $value = $card->PHOTO->getValue();

        return str_starts_with($value, 'data:') ? Photo::fromDataUri($value) : (preg_match('#^https?://#i', $value) ? null : Photo::fromBytes($value));
    }

    public static function birthday(?string $value): ?string
    {
        $value = trim((string) $value);
        if (preg_match('/^(\d{4})-?(\d{2})-?(\d{2})/', $value, $match) && checkdate((int) $match[2], (int) $match[3], (int) $match[1])) {
            return "{$match[1]}-{$match[2]}-{$match[3]}";
        }
        if (preg_match('/^--(\d{2})-?(\d{2})$/', $value, $match) && checkdate((int) $match[1], (int) $match[2], 2000)) {
            return "--{$match[1]}-{$match[2]}";
        }

        return null;
    }
}
