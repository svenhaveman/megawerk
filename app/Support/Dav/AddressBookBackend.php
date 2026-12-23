<?php

namespace App\Support\Dav;

use App\Models\Contact;
use App\Support\Contacts\Contacts;
use App\Support\Contacts\VCard;
use Sabre\CardDAV\Backend\AbstractBackend;
use Sabre\DAV\Exception\BadRequest;
use Sabre\DAV\Exception\Forbidden;
use Sabre\DAV\PropPatch;

/**
 * Your contacts over CardDAV, for iPhone, macOS Contacts, Thunderbird and DAVx⁵: one address book,
 * each contact one vCard. Contacts deleted in an app go to the trash in MegaWerk.
 */
class AddressBookBackend extends AbstractBackend
{
    private const BOOK = 'contacts';

    public function __construct(private DavContext $context) {}

    public function getAddressBooksForUser($principalUri): array
    {
        if ($principalUri !== $this->context->principal()) {
            return [];
        }
        $latest = $this->contacts()->max('updated_at');

        return [[
            'id' => self::BOOK,
            'uri' => self::BOOK,
            'principaluri' => $principalUri,
            '{DAV:}displayname' => 'Contacts',
            '{urn:ietf:params:xml:ns:carddav}addressbook-description' => 'MegaWerk Contacts',
            // Changes whenever a contact does, so apps know to look again.
            '{http://calendarserver.org/ns/}getctag' => md5($latest.'|'.$this->contacts()->count().'|'.Contact::ownedBy($this->context->user())->whereNotNull('trashed_at')->count()),
        ]];
    }

    public function updateAddressBook($addressBookId, PropPatch $propPatch): void {}

    public function createAddressBook($principalUri, $url, array $properties): void
    {
        throw new Forbidden('MegaWerk has one address book.');
    }

    public function deleteAddressBook($addressBookId): void
    {
        throw new Forbidden('Your address book can’t be deleted.');
    }

    public function getCards($addressbookId): array
    {
        $this->book($addressbookId);

        return $this->contacts()->get()->map(fn (Contact $contact) => $this->card($contact, false))->all();
    }

    public function getCard($addressBookId, $cardUri): array|false
    {
        $this->book($addressBookId);
        $contact = $this->find($cardUri);

        return $contact ? $this->card($contact->load('labels'), true) : false;
    }

    public function createCard($addressBookId, $cardUri, $cardData): ?string
    {
        return $this->store($addressBookId, $cardUri, (string) $cardData);
    }

    public function updateCard($addressBookId, $cardUri, $cardData): ?string
    {
        return $this->store($addressBookId, $cardUri, (string) $cardData);
    }

    public function deleteCard($addressBookId, $cardUri): bool
    {
        $this->book($addressBookId);
        $this->find($cardUri)?->update(['trashed_at' => now()]);

        return true;
    }

    private function store(string $book, string $uri, string $data): string
    {
        $this->book($book);
        $parsed = VCard::parse($data) ?? throw new BadRequest('That isn’t a vCard.');
        $user = $this->context->user();
        $contact = $this->find($uri) ?? new Contact(['organization_id' => $user->current_organization_id, 'user_id' => $user->id, 'dav_uri' => $uri]);
        // Empty lists from the app mean "none", so clear what it no longer has.
        $contact->fill([...array_fill_keys(['prefix', 'given_name', 'middle_name', 'family_name', 'suffix', 'nickname', 'company', 'job_title', 'department', 'birthday', 'notes', 'photo'], null), ...$parsed['fields'], 'uid' => $parsed['uid'] ?? $contact->uid]);
        $contact->save();
        // Categories from the app become labels (labels apps don't know about stay).
        if ($parsed['labels']) {
            $contact->labels()->syncWithoutDetaching(collect($parsed['labels'])->map(fn (string $name) => Contacts::label($user, $name)->id)->all());
        }

        return $this->etag($contact->fresh());
    }

    private function card(Contact $contact, bool $withData): array
    {
        $card = ['uri' => $contact->dav_uri ?? $contact->id.'.vcf', 'lastmodified' => $contact->updated_at?->getTimestamp(), 'etag' => $this->etag($contact)];
        if ($withData) {
            $card['carddata'] = VCard::build($contact);
            $card['size'] = strlen($card['carddata']);
        }

        return $card;
    }

    private function etag(Contact $contact): string
    {
        return '"'.md5($contact->id.'|'.$contact->updated_at?->format('U.u')).'"';
    }

    private function find(string $uri): ?Contact
    {
        return $this->contacts()->where(fn ($match) => $match->where('dav_uri', $uri)->orWhere(fn ($byId) => $byId->whereNull('dav_uri')->whereKey(preg_replace('/\.vcf$/', '', $uri))))->first();
    }

    private function contacts()
    {
        return Contact::ownedBy($this->context->user())->whereNull('trashed_at');
    }

    private function book(string $id): void
    {
        if ($id !== self::BOOK) {
            throw new Forbidden('Not your address book.');
        }
    }
}
