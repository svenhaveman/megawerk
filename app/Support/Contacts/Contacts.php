<?php

namespace App\Support\Contacts;

use App\Models\Contact;
use App\Models\ContactLabel;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;

/** A person's address book: imports, finding duplicates, merging, and searching for people to write to. */
class Contacts
{
    /**
     * Adds imported contacts, with their own labels and one for the import ("Imported on 4 Nov").
     *
     * @param  list<array{fields: array, labels: list<string>, uid?: ?string}>  $cards
     */
    public static function import(User $user, array $cards): int
    {
        if (! $cards) {
            return 0;
        }

        return DB::transaction(function () use ($user, $cards) {
            $imported = self::label($user, 'Imported on '.now()->format('j M Y'));
            foreach ($cards as $card) {
                $contact = Contact::create([...$card['fields'], 'organization_id' => $user->current_organization_id, 'user_id' => $user->id, 'uid' => $card['uid'] ?? null]);
                $labels = collect($card['labels'])->unique()->take(20)->map(fn (string $name) => self::label($user, $name)->id)->push($imported->id);
                $contact->labels()->sync($labels->all());
            }

            return count($cards);
        });
    }

    public static function label(User $user, string $name): ContactLabel
    {
        return ContactLabel::firstOrCreate(['organization_id' => $user->current_organization_id, 'user_id' => $user->id, 'name' => mb_substr($name, 0, 100)]);
    }

    /**
     * Contacts that look like the same person: the same email address, phone number or full name.
     *
     * @return list<list<string>> groups of contact ids
     */
    public static function duplicates(User $user): array
    {
        $contacts = Contact::ownedBy($user)->whereNull('trashed_at')->get();
        $parent = $contacts->pluck('id', 'id')->all();
        $find = function (string $id) use (&$parent, &$find): string {
            return $parent[$id] === $id ? $id : ($parent[$id] = $find($parent[$id]));
        };
        $seen = [];
        foreach ($contacts as $contact) {
            $keys = [
                ...array_map(fn ($email) => "e:{$email}", $contact->emailAddresses()),
                ...array_map(fn ($phone) => 'p:'.substr(preg_replace('/\D/', '', (string) $phone['value']), -9), array_filter($contact->phones ?? [], fn ($phone) => strlen(preg_replace('/\D/', '', (string) $phone['value'])) >= 6)),
            ];
            $name = mb_strtolower(trim($contact->given_name.' '.$contact->family_name));
            if ($name !== '') {
                $keys[] = "n:{$name}";
            }
            foreach ($keys as $key) {
                if (isset($seen[$key])) {
                    $parent[$find($contact->id)] = $find($seen[$key]);
                } else {
                    $seen[$key] = $contact->id;
                }
            }
        }

        return collect(array_keys($parent))->groupBy(fn (string $id) => $find($id))->filter(fn ($group) => $group->count() > 1)->map(fn ($group) => $group->values()->all())->values()->all();
    }

    /** Merges contacts into the first: every address, number and label kept once, empty fields filled from the others. */
    public static function merge(User $user, array $ids): Contact
    {
        return DB::transaction(function () use ($user, $ids) {
            /** @var Collection<int, Contact> $contacts */
            $contacts = Contact::ownedBy($user)->whereIn('id', $ids)->with('labels')->get()->sortBy(fn (Contact $contact) => array_search($contact->id, $ids, true))->values();
            abort_if($contacts->count() < 2, 422, 'Choose at least two contacts to merge.');
            $keep = $contacts->first();
            $others = $contacts->slice(1);

            $unique = fn (array $entries, callable $key) => collect($entries)->unique($key)->values()->all();
            $changes = [];
            foreach (['prefix', 'given_name', 'middle_name', 'family_name', 'suffix', 'nickname', 'company', 'job_title', 'department', 'birthday', 'photo'] as $field) {
                $changes[$field] = $keep->{$field} ?: $others->pluck($field)->filter()->first();
            }
            $changes['notes'] = $contacts->pluck('notes')->filter()->unique()->implode("\n\n") ?: null;
            $changes['emails'] = $unique($contacts->flatMap(fn (Contact $contact) => $contact->emails ?? [])->all(), fn ($email) => mb_strtolower($email['value']));
            // 06 1234 5678 and +31 6 1234 5678 are the same number: compare the last nine digits, as duplicates do.
            $changes['phones'] = $unique($contacts->flatMap(fn (Contact $contact) => $contact->phones ?? [])->all(), fn ($phone) => substr(preg_replace('/\D/', '', $phone['value']), -9));
            $changes['addresses'] = $unique($contacts->flatMap(fn (Contact $contact) => $contact->addresses ?? [])->all(), fn ($address) => mb_strtolower(implode('|', array_diff_key($address, ['label' => true]))));
            $changes['websites'] = $unique($contacts->flatMap(fn (Contact $contact) => $contact->websites ?? [])->all(), fn ($site) => mb_strtolower($site['value']));
            $changes['starred'] = $contacts->contains('starred', true);
            $keep->update($changes);
            $keep->labels()->sync($contacts->flatMap->labels->pluck('id')->unique()->all());
            Contact::whereIn('id', $others->pluck('id'))->delete();

            return $keep->fresh('labels');
        });
    }

    /**
     * Where to find the photos of the contacts with these email addresses, by address (lower case).
     *
     * @param  list<string>  $emails
     * @return array<string, string>
     */
    public static function photoUrls(User $user, array $emails): array
    {
        $wanted = array_flip(array_map('strtolower', $emails));
        $urls = [];
        // Only what's needed to match: the pictures themselves stay in the database.
        foreach (Contact::ownedBy($user)->whereNull('trashed_at')->whereNotNull('photo')->get(['id', 'emails', 'updated_at']) as $contact) {
            foreach ($contact->emails ?? [] as $email) {
                $address = strtolower($email['value'] ?? '');
                if (isset($wanted[$address]) && ! isset($urls[$address])) {
                    $urls[$address] = self::photoUrl($contact);
                }
            }
        }

        return $urls;
    }

    /** A contact's photo address; the version changes with the contact, so browsers can keep it for long. */
    public static function photoUrl(Contact $contact): string
    {
        return route('contacts.photo', ['contact' => $contact, 'v' => $contact->updated_at?->getTimestamp()]);
    }

    /**
     * People in the address book matching a search, one row per email address.
     *
     * @return list<array{name: string, email: string}>
     */
    public static function search(User $user, string $query, int $limit = 8): array
    {
        $like = '%'.mb_strtolower(str_replace(['!', '%', '_'], ['!!', '!%', '!_'], trim($query))).'%';

        return Contact::ownedBy($user)->whereNull('trashed_at')->whereNotNull('emails')
            ->where(fn ($match) => $match->whereRaw("lower(cast(emails as text)) like ? escape '!'", [$like])
                ->orWhereRaw("lower(coalesce(given_name, '') || ' ' || coalesce(family_name, '')) like ? escape '!'", [$like])
                ->orWhereRaw("lower(coalesce(company, '')) like ? escape '!'", [$like]))
            ->orderByDesc('starred')->orderBy('given_name')->limit($limit * 2)->get()
            ->flatMap(fn (Contact $contact) => collect($contact->emails ?? [])->map(fn ($email) => ['name' => $contact->displayName(), 'email' => strtolower($email['value'])]))
            ->filter(fn ($person) => str_contains(mb_strtolower($person['name'].' '.$person['email']), trim(mb_strtolower($query))))
            ->take($limit)->values()->all();
    }
}
