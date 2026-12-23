<?php

namespace App\Http\Controllers\Contacts;

use App\Http\Controllers\Controller;
use App\Models\Contact;
use App\Models\ContactLabel;
use App\Models\MailContact;
use App\Models\User;
use App\Support\Calendar\EventWriter;
use App\Support\Contacts\ContactCsv;
use App\Support\Contacts\Contacts;
use App\Support\Contacts\Photo;
use App\Support\Contacts\VCard;
use App\Support\Mail\Mailboxes;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response as HttpResponse;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/** Contacts: your own address book, other contacts from Mail, and the directory. */
class ContactController extends Controller
{
    private const LABELS = ['home', 'work', 'mobile', 'main', 'fax', 'other'];

    public function index(Request $request, ?string $view = 'contacts', ?string $label = null): Response
    {
        $user = $request->user();
        abort_unless($user->currentOrganization, 409, 'Join or create an organization first.');
        abort_unless(in_array($view, ['contacts', 'frequent', 'other', 'directory', 'merge', 'trash', 'label'], true), 404);
        $labels = ContactLabel::where('organization_id', $user->current_organization_id)->where('user_id', $user->id)->withCount(['contacts' => fn ($contacts) => $contacts->whereNull('trashed_at')])->orderBy('name')->get();
        if ($view === 'label') {
            abort_unless($labels->contains('id', $label), 404);
        }

        $contacts = Contact::ownedBy($user)->with('labels:id')->orderByRaw("lower(coalesce(given_name, '') || coalesce(family_name, '') || coalesce(company, ''))");
        $contacts = match ($view) {
            'trash' => $contacts->whereNotNull('trashed_at'),
            'label' => $contacts->whereNull('trashed_at')->whereHas('labels', fn ($labels) => $labels->whereKey($label)),
            default => $contacts->whereNull('trashed_at'),
        };

        return Inertia::render('contacts/index', [
            'view' => $view,
            'label' => $label,
            'contacts' => in_array($view, ['other', 'directory'], true) ? [] : $contacts->limit(5000)->get()->map(fn (Contact $contact) => $this->present($contact)),
            'labels' => $labels->map->only('id', 'name', 'contacts_count'),
            'counts' => ['contacts' => Contact::ownedBy($user)->whereNull('trashed_at')->count(), 'trash' => Contact::ownedBy($user)->whereNotNull('trashed_at')->count()],
            'frequent' => $view === 'frequent' ? $this->frequent($user) : [],
            'others' => $view === 'other' ? $this->others($user) : [],
            'directory' => $view === 'directory' ? $this->directory($user) : [],
            'duplicates' => $view === 'merge' ? Contacts::duplicates($user) : [],
        ]);
    }

    public function label(Request $request, string $label): Response
    {
        return $this->index($request, 'label', $label);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user();
        $data = $this->validated($request, $user);
        $contact = Contact::create([...collect($data)->except('labels')->all(), 'organization_id' => $user->current_organization_id, 'user_id' => $user->id])->refresh();
        $contact->labels()->sync($data['labels'] ?? []);

        return response()->json($this->present($contact->load('labels:id')), 201);
    }

    public function update(Request $request, Contact $contact): JsonResponse
    {
        $this->own($request, $contact);
        $data = $this->validated($request, $request->user(), partial: true);
        $contact->update(collect($data)->except('labels')->all());
        if (array_key_exists('labels', $data)) {
            $contact->labels()->sync($data['labels'] ?? []);
        }

        return response()->json($this->present($contact->fresh('labels:id')));
    }

    /** Several at once: to the trash and back, delete forever, star, and add or remove a label. */
    public function batch(Request $request): RedirectResponse
    {
        $user = $request->user();
        $data = $request->validate([
            'action' => ['required', Rule::in(['trash', 'restore', 'purge', 'star', 'unstar', 'label', 'unlabel'])],
            'ids' => ['required', 'array', 'max:5000'],
            'ids.*' => ['string'],
            'label' => [Rule::requiredIf(in_array($request->input('action'), ['label', 'unlabel'], true)), 'nullable', 'string'],
        ]);
        $contacts = Contact::ownedBy($user)->whereIn('id', $data['ids']);
        $label = $data['label'] ?? null ? ContactLabel::where('organization_id', $user->current_organization_id)->where('user_id', $user->id)->findOrFail($data['label']) : null;

        match ($data['action']) {
            'trash' => $contacts->update(['trashed_at' => now()]),
            'restore' => $contacts->update(['trashed_at' => null]),
            'purge' => $contacts->whereNotNull('trashed_at')->delete(),
            'star' => $contacts->update(['starred' => true]),
            'unstar' => $contacts->update(['starred' => false]),
            'label' => $label->contacts()->syncWithoutDetaching($contacts->pluck('id')),
            'unlabel' => $label->contacts()->detach($contacts->pluck('id')),
        };

        return back();
    }

    public function merge(Request $request): JsonResponse
    {
        $data = $request->validate(['ids' => ['required', 'array', 'min:2', 'max:50'], 'ids.*' => ['string']]);

        return response()->json($this->present(Contacts::merge($request->user(), $data['ids'])));
    }

    /** Import a .vcf (vCard) or .csv (Google, Outlook) file. */
    public function import(Request $request): RedirectResponse
    {
        $request->validate(['file' => ['required', 'file', 'max:10240']]);
        $file = $request->file('file');
        $content = (string) file_get_contents($file->getRealPath());
        $cards = str_contains(strtoupper(substr($content, 0, 2000)), 'BEGIN:VCARD') ? VCard::parseMany($content) : ContactCsv::parse($content);
        if (! $cards) {
            throw ValidationException::withMessages(['file' => 'No contacts were found in this file. Use a .vcf or a .csv from Google Contacts or Outlook.']);
        }
        $count = Contacts::import($request->user(), $cards);

        return back()->with('notice', $count === 1 ? 'Imported 1 contact.' : "Imported {$count} contacts.");
    }

    /** Export the chosen contacts, a label or everything, as Google CSV or vCard. */
    public function export(Request $request): HttpResponse
    {
        $user = $request->user();
        $data = $request->validate(['format' => ['required', 'in:csv,vcf'], 'ids' => ['nullable', 'array'], 'ids.*' => ['string'], 'label' => ['nullable', 'string']]);
        $contacts = Contact::ownedBy($user)->whereNull('trashed_at')->with('labels')
            ->when($data['ids'] ?? null, fn ($query, $ids) => $query->whereIn('id', $ids))
            ->when($data['label'] ?? null, fn ($query, $label) => $query->whereHas('labels', fn ($labels) => $labels->whereKey($label)))
            ->orderBy('given_name')->get();

        return $data['format'] === 'csv'
            ? response(ContactCsv::export($contacts), 200, ['Content-Type' => 'text/csv; charset=utf-8', 'Content-Disposition' => 'attachment; filename="contacts.csv"'])
            : response($contacts->map(fn (Contact $contact) => VCard::build($contact))->implode(''), 200, ['Content-Type' => 'text/vcard; charset=utf-8', 'Content-Disposition' => 'attachment; filename="contacts.vcf"']);
    }

    /** "Add to contacts" for someone from Other contacts or the directory. */
    public function add(Request $request): JsonResponse
    {
        $user = $request->user();
        $data = $request->validate(['email' => ['required', 'email', 'max:255'], 'name' => ['nullable', 'string', 'max:255']]);
        $existing = Contact::ownedBy($user)->whereNull('trashed_at')->get()->first(fn (Contact $contact) => in_array(strtolower($data['email']), $contact->emailAddresses(), true));
        if ($existing) {
            return response()->json($this->present($existing->load('labels:id')));
        }
        [$given, $family] = array_pad(explode(' ', trim((string) ($data['name'] ?? '')), 2), 2, null);
        $contact = Contact::create(['organization_id' => $user->current_organization_id, 'user_id' => $user->id, 'given_name' => $given ?: null, 'family_name' => $family, 'emails' => [['value' => strtolower($data['email']), 'label' => null]]]);

        return response()->json($this->present($contact->load('labels:id')), 201);
    }

    public function photo(Request $request, Contact $contact): HttpResponse
    {
        abort_unless($contact->user_id === $request->user()->id && $contact->organization_id === $request->user()->current_organization_id, 404);
        [$type, $bytes] = Photo::decode($contact->photo) ?? abort(404);

        return response($bytes, 200, ['Content-Type' => $type, 'Cache-Control' => 'private, max-age=31536000, immutable', 'X-Content-Type-Options' => 'nosniff']);
    }

    /** Birthdays in a range of days, for Calendar: one a year, with the age when the year is known. */
    public function birthdays(Request $request): JsonResponse
    {
        $data = $request->validate(['start' => ['required', 'date_format:Y-m-d'], 'end' => ['required', 'date_format:Y-m-d', 'after_or_equal:start']]);
        $start = CarbonImmutable::parse($data['start']);
        $end = CarbonImmutable::parse($data['end']);
        abort_if($start->diffInDays($end) > 400, 422, 'Ask for at most a year at a time.');

        $birthdays = [];
        foreach (Contact::ownedBy($request->user())->whereNull('trashed_at')->whereNotNull('birthday')->get() as $contact) {
            [$year, $month, $day] = str_starts_with($contact->birthday, '--')
                ? [null, (int) substr($contact->birthday, 2, 2), (int) substr($contact->birthday, 5, 2)]
                : array_map('intval', explode('-', $contact->birthday));
            for ($each = $start->year; $each <= $end->year; $each++) {
                // 29 February is celebrated on the 28th in other years.
                $date = CarbonImmutable::create($each, $month, checkdate($month, $day, $each) ? $day : 28);
                if ($date->betweenIncluded($start, $end) && (! $year || $each >= $year)) {
                    $birthdays[] = ['contact_id' => $contact->id, 'name' => $contact->displayName(), 'date' => $date->toDateString(), 'age' => $year ? $each - $year : null];
                }
            }
        }
        usort($birthdays, fn ($a, $b) => [$a['date'], $a['name']] <=> [$b['date'], $b['name']]);

        return response()->json(['birthdays' => $birthdays]);
    }

    private function present(Contact $contact): array
    {
        return [
            ...$contact->only('id', ...Contact::FIELDS),
            'name' => $contact->displayName(),
            // The picture comes from its own address, so lists stay light; the version keeps caches honest.
            'photo_url' => $contact->photo ? Contacts::photoUrl($contact) : null,
            'labels' => $contact->labels->pluck('id'),
            'trashed_at' => $contact->trashed_at,
            'updated_at' => $contact->updated_at,
        ];
    }

    /** People you write to most, from Mail, with their contact when there is one. */
    private function frequent(User $user): array
    {
        $mailbox = Mailboxes::for($user);
        $written = MailContact::where('mailbox_id', $mailbox->id)->orderByDesc('uses')->limit(30)->get();
        $contacts = Contact::ownedBy($user)->whereNull('trashed_at')->get();

        return $written->map(fn (MailContact $person) => [
            'email' => $person->email,
            'name' => $person->name,
            'uses' => $person->uses,
            'contact_id' => $contacts->first(fn (Contact $contact) => in_array($person->email, $contact->emailAddresses(), true))?->id,
        ])->all();
    }

    /** Other contacts: people you've written to who aren't in your contacts. */
    private function others(User $user): array
    {
        $mailbox = Mailboxes::for($user);
        $known = Contact::ownedBy($user)->whereNull('trashed_at')->get()->flatMap->emailAddresses()->flip();

        return MailContact::where('mailbox_id', $mailbox->id)->orderByRaw('lower(coalesce(name, email))')->limit(2000)->get()
            ->reject(fn (MailContact $person) => isset($known[strtolower($person->email)]))
            ->map(fn (MailContact $person) => ['email' => $person->email, 'name' => $person->name, 'last_used_at' => $person->last_used_at])->values()->all();
    }

    /** Everyone in the organization, with their MegaWerk address. */
    private function directory(User $user): array
    {
        return $user->currentOrganization->members()->orderBy('users.name')->get()->map(fn (User $member) => [
            'id' => $member->id,
            'name' => $member->name,
            'email' => EventWriter::addressOf($member->setRelation('currentOrganization', $user->currentOrganization)->forceFill(['current_organization_id' => $user->current_organization_id])),
            'role' => $member->pivot->role ?? null,
        ])->all();
    }

    private function own(Request $request, Contact $contact): void
    {
        $user = $request->user();
        abort_unless($contact->user_id === $user->id && $contact->organization_id === $user->current_organization_id, 404);
    }

    private function validated(Request $request, User $user, bool $partial = false): array
    {
        $text = fn (int $max = 255) => ['nullable', 'string', "max:{$max}"];
        $data = $request->validate([
            ...collect(['prefix', 'given_name', 'middle_name', 'family_name', 'suffix', 'nickname', 'company', 'job_title', 'department'])->mapWithKeys(fn ($field) => [$field => $text()])->all(),
            'notes' => $text(10000),
            'birthday' => ['nullable', 'string', 'regex:/^(\d{4}|-)-\d{2}-\d{2}$/'],
            'starred' => ['sometimes', 'boolean'],
            'emails' => ['sometimes', 'nullable', 'array', 'max:20'],
            'emails.*.value' => ['required', 'email', 'max:255'],
            'emails.*.label' => ['nullable', Rule::in(self::LABELS)],
            'phones' => ['sometimes', 'nullable', 'array', 'max:20'],
            'phones.*.value' => ['required', 'string', 'max:64', 'regex:/^[\d\s()+\-.\/#*xX]+$/'],
            'phones.*.label' => ['nullable', Rule::in(self::LABELS)],
            'addresses' => ['sometimes', 'nullable', 'array', 'max:10'],
            'addresses.*.street' => $text(500),
            'addresses.*.city' => $text(),
            'addresses.*.region' => $text(),
            'addresses.*.postcode' => $text(32),
            'addresses.*.country' => $text(),
            'addresses.*.label' => ['nullable', Rule::in(self::LABELS)],
            'websites' => ['sometimes', 'nullable', 'array', 'max:10'],
            'websites.*.value' => ['required', 'url:http,https', 'max:500'],
            // A small picture, resized in the browser; null takes it away.
            'photo' => ['sometimes', 'nullable', 'string', 'max:'.(int) (Photo::MAX_BYTES * 1.4)],
            'labels' => ['sometimes', 'array'],
            'labels.*' => ['string', Rule::exists('contact_labels', 'id')->where('organization_id', $user->current_organization_id)->where('user_id', $user->id)],
        ]);
        if (! empty($data['birthday']) && ! VCard::birthday($data['birthday'])) {
            throw ValidationException::withMessages(['birthday' => 'That date doesn’t exist.']);
        }
        if (! empty($data['photo']) && ! ($data['photo'] = Photo::fromDataUri($data['photo']))) {
            throw ValidationException::withMessages(['photo' => 'Use a JPEG, PNG, WebP or GIF picture.']);
        }
        if (! $partial && ! array_filter(collect($data)->only(['given_name', 'family_name', 'company', 'nickname', 'emails', 'phones'])->all())) {
            throw ValidationException::withMessages(['given_name' => 'Add a name, company, email or phone number.']);
        }

        return $data;
    }
}
