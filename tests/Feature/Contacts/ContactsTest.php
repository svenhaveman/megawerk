<?php

namespace Tests\Feature\Contacts;

use App\Enums\OrganizationRole;
use App\Models\Contact;
use App\Models\MailContact;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\AppPasswords;
use App\Support\Mail\Mailboxes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Contacts: your own address book per organization, labels, import and export, merging, and CardDAV. */
class ContactsTest extends TestCase
{
    use RefreshDatabase;

    private User $ada;

    private Organization $acme;

    protected function setUp(): void
    {
        parent::setUp();
        config(['megawerk.mail.domain' => 'acme.test']);
        $this->ada = User::factory()->create(['name' => 'Ada Lovelace', 'email' => 'ada@gmail.example']);
        $this->acme = Organization::factory()->create();
        $this->acme->addMember($this->ada, OrganizationRole::Owner);
        $this->actingAs($this->ada->fresh());
    }

    private function contact(array $data): string
    {
        return $this->postJson('/contacts', $data)->assertCreated()->json('id');
    }

    public function test_contacts_are_created_edited_labelled_and_trashed(): void
    {
        $friends = $this->postJson('/contacts/labels', ['name' => 'Friends'])->assertCreated()->json('id');
        $id = $this->contact([
            'given_name' => 'Grace', 'family_name' => 'Hopper', 'company' => 'Navy', 'birthday' => '--12-09',
            'emails' => [['value' => 'grace@navy.example', 'label' => 'work']], 'phones' => [['value' => '+31 6 1234 5678', 'label' => 'mobile']],
            'labels' => [$friends],
        ]);
        $this->postJson('/contacts', ['notes' => 'nameless'])->assertJsonValidationErrors('given_name');
        $this->postJson('/contacts', ['given_name' => 'X', 'emails' => [['value' => 'not an email']]])->assertJsonValidationErrors('emails.0.value');
        $this->postJson('/contacts', ['given_name' => 'X', 'birthday' => '2026-02-30'])->assertJsonValidationErrors('birthday');
        $this->postJson('/contacts', ['given_name' => 'X', 'websites' => [['value' => 'javascript:alert(1)']]])->assertJsonValidationErrors('websites.0.value');

        $this->patchJson("/contacts/{$id}", ['job_title' => 'Rear admiral'])->assertOk()->assertJsonPath('name', 'Grace Hopper')->assertJsonPath('job_title', 'Rear admiral')->assertJsonPath('labels', [$friends]);
        $this->get('/contacts')->assertInertia(fn (Assert $page) => $page->component('contacts/index')->where('contacts.0.name', 'Grace Hopper')->where('labels.0.contacts_count', 1));
        $this->get("/contacts/labels/{$friends}")->assertInertia(fn (Assert $page) => $page->where('view', 'label')->has('contacts', 1));

        $this->post('/contacts/batch', ['action' => 'trash', 'ids' => [$id]]);
        $this->get('/contacts')->assertInertia(fn (Assert $page) => $page->has('contacts', 0)->where('counts.trash', 1));
        $this->post('/contacts/batch', ['action' => 'restore', 'ids' => [$id]]);
        $this->post('/contacts/batch', ['action' => 'purge', 'ids' => [$id]]);
        $this->assertModelExists(Contact::find($id), 'only contacts in the trash are deleted forever');

        // Someone else's contacts and labels are out of reach.
        $grace = User::factory()->create();
        $this->acme->addMember($grace, OrganizationRole::Member);
        $this->actingAs($grace->fresh())->patchJson("/contacts/{$id}", ['given_name' => 'Hacked'])->assertNotFound();
        $this->get('/contacts')->assertInertia(fn (Assert $page) => $page->has('contacts', 0));
        $this->postJson('/contacts', ['given_name' => 'X', 'labels' => [$friends]])->assertJsonValidationErrors('labels.0');
        $this->deleteJson("/contacts/labels/{$friends}")->assertNotFound();
    }

    public function test_vcards_and_google_csv_go_in_and_out(): void
    {
        $vcf = "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Alan Turing\r\nN:Turing;Alan;Mathison;;\r\nORG:Bletchley Park;Hut 8\r\nTITLE:Cryptanalyst\r\nEMAIL;TYPE=INTERNET,WORK:alan@bletchley.example\r\nTEL;TYPE=CELL:+44 20 7946 0000\r\n"
            ."ADR;TYPE=HOME:;;2 Hut Lane;Milton Keynes;;MK3 6EB;United Kingdom\r\nBDAY:1912-06-23\r\nURL:https://turing.example\r\nURL:javascript:alert(1)\r\nCATEGORIES:Scientists\r\nNOTE:Computable numbers\r\nEND:VCARD\r\n"
            ."BEGIN:VCARD\r\nVERSION:4.0\r\nFN:Katherine Johnson\r\nEMAIL:katherine@nasa.example\r\nEND:VCARD\r\n";
        $this->post('/contacts/import', ['file' => UploadedFile::fake()->createWithContent('contacts.vcf', $vcf)])->assertSessionHas('notice', 'Imported 2 contacts.');

        $alan = Contact::where('family_name', 'Turing')->sole();
        $this->assertSame(['Alan', 'Mathison', 'Bletchley Park', 'Hut 8', 'Cryptanalyst', '1912-06-23'], [$alan->given_name, $alan->middle_name, $alan->company, $alan->department, $alan->job_title, $alan->birthday]);
        $this->assertSame([['value' => 'alan@bletchley.example', 'label' => 'work']], $alan->emails);
        $this->assertSame([['value' => 'https://turing.example']], $alan->websites);
        $this->assertSame(['street' => '2 Hut Lane', 'city' => 'Milton Keynes', 'postcode' => 'MK3 6EB', 'country' => 'United Kingdom', 'label' => 'home'], $alan->addresses[0]);
        $this->assertEqualsCanonicalizing(['Scientists', 'Imported on '.now()->format('j M Y')], $alan->labels->pluck('name')->all());
        $this->assertSame('Katherine Johnson', Contact::where('given_name', 'like', 'Katherine%')->sole()->displayName());

        // Out as Google CSV and back in gives the same contact.
        $csv = $this->get('/contacts/export?format=csv')->assertOk()->assertHeader('Content-Type', 'text/csv; charset=utf-8')->getContent();
        $this->assertStringStartsWith('"First Name","Middle Name","Last Name"', $csv);
        $this->assertStringContainsString(',"+44 20 7946 0000",', $csv);
        $this->assertStringContainsString('* myContacts ::: ', $csv);
        Contact::query()->delete();
        $this->post('/contacts/import', ['file' => UploadedFile::fake()->createWithContent('contacts.csv', $csv)])->assertSessionHas('notice', 'Imported 2 contacts.');
        $again = Contact::where('family_name', 'Turing')->sole();
        $this->assertSame([$alan->emails, $alan->phones[0]['value'], $alan->birthday, $alan->addresses[0]['city']], [$again->emails, $again->phones[0]['value'], $again->birthday, $again->addresses[0]['city']]);
        $this->assertContains('Scientists', $again->labels->pluck('name')->all());

        // Outlook's columns, and cells that would run as formulas in a spreadsheet are defused on export.
        $outlook = "First Name,Last Name,E-mail Address,Mobile Phone,Company,Job Title\r\nMary,Jackson,mary@nasa.example,555-0100,NASA,=HYPERLINK(\"x\")\r\n";
        $this->post('/contacts/import', ['file' => UploadedFile::fake()->createWithContent('outlook.csv', $outlook)]);
        $mary = Contact::where('given_name', 'Mary')->sole();
        $this->assertSame([[['value' => 'mary@nasa.example', 'label' => null]], [['value' => '555-0100', 'label' => 'mobile']]], [$mary->emails, $mary->phones]);
        $this->assertStringContainsString("'=HYPERLINK", $this->get('/contacts/export?format=csv&ids[]='.$mary->id)->getContent());

        $vcard = $this->get('/contacts/export?format=vcf&ids[]='.$again->id)->assertOk()->getContent();
        $this->assertStringContainsString('EMAIL;TYPE=INTERNET,WORK:alan@bletchley.example', $vcard);
        $this->post('/contacts/import', ['file' => UploadedFile::fake()->createWithContent('empty.csv', "nothing\r\n")])->assertSessionHasErrors('file');
    }

    public function test_duplicates_are_found_and_merged(): void
    {
        $a = $this->contact(['given_name' => 'Grace', 'family_name' => 'Hopper', 'emails' => [['value' => 'grace@navy.example']], 'notes' => 'Admiral']);
        $b = $this->contact(['given_name' => 'G.', 'company' => 'Navy', 'emails' => [['value' => 'GRACE@navy.example']], 'phones' => [['value' => '06 1234 5678']], 'starred' => true]);
        $c = $this->contact(['given_name' => 'Amazing Grace', 'phones' => [['value' => '+31 6 1234 5678']]]);
        $this->contact(['given_name' => 'Someone', 'family_name' => 'Else']);

        $this->get('/contacts/merge')->assertInertia(fn (Assert $page) => $page->where('duplicates', [[$a, $b, $c]]));
        $merged = $this->postJson('/contacts/merge', ['ids' => [$a, $b, $c]])->assertOk();
        $merged->assertJsonPath('name', 'Grace Hopper')->assertJsonPath('company', 'Navy')->assertJsonPath('starred', true)->assertJsonCount(1, 'emails')->assertJsonCount(1, 'phones');
        $this->assertSame(2, Contact::count());
        $this->get('/contacts/merge')->assertInertia(fn (Assert $page) => $page->where('duplicates', []));
    }

    public function test_other_contacts_come_from_mail_and_suggestions_include_contacts(): void
    {
        $mailbox = Mailboxes::for($this->ada->fresh());
        MailContact::create(['mailbox_id' => $mailbox->id, 'email' => 'alan@bletchley.example', 'name' => 'Alan', 'uses' => 5, 'last_used_at' => now()]);
        MailContact::create(['mailbox_id' => $mailbox->id, 'email' => 'katherine@nasa.example', 'name' => 'Katherine', 'uses' => 1, 'last_used_at' => now()]);
        $this->contact(['given_name' => 'Katherine', 'family_name' => 'Johnson', 'emails' => [['value' => 'katherine@nasa.example']]]);

        $this->get('/contacts/other')->assertInertia(fn (Assert $page) => $page->where('others.0.email', 'alan@bletchley.example')->has('others', 1));
        $this->postJson('/contacts/add', ['email' => 'alan@bletchley.example', 'name' => 'Alan Turing'])->assertCreated()->assertJsonPath('family_name', 'Turing');
        $this->postJson('/contacts/add', ['email' => 'ALAN@bletchley.example'])->assertOk();
        $this->get('/contacts/frequent')->assertInertia(fn (Assert $page) => $page->where('frequent.0.uses', 5)->whereNot('frequent.0.contact_id', null));
        $this->get('/contacts/directory')->assertInertia(fn (Assert $page) => $page->where('directory.0.email', $mailbox->address));

        $this->getJson('/mail/contacts?q=john')->assertJsonPath('people.0', ['name' => 'Katherine Johnson', 'email' => 'katherine@nasa.example']);
        $this->getJson('/calendar/people?q=kath&contacts=1')->assertJsonPath('people.0.email', 'katherine@nasa.example')->assertJsonPath('people.0.id', null);
        $this->getJson('/calendar/people?q=kath')->assertJsonCount(0, 'people');
    }

    private function dav(string $method, string $path, string $password, string $body = '', array $headers = []): TestResponse
    {
        $server = ['HTTP_AUTHORIZATION' => 'Basic '.base64_encode(Mailboxes::for($this->ada->fresh())->address.':'.$password), 'CONTENT_TYPE' => 'application/xml; charset=utf-8'];
        foreach ($headers as $name => $value) {
            $server['HTTP_'.strtoupper(str_replace('-', '_', $name))] = $value;
        }

        return $this->call($method, $path, [], [], [], $server, $body);
    }

    public function test_phones_sync_contacts_over_carddav(): void
    {
        [, $password] = AppPasswords::issue($this->ada, 'iPhone');
        $address = Mailboxes::for($this->ada->fresh())->address;
        $this->contact(['given_name' => 'Grace', 'family_name' => 'Hopper', 'emails' => [['value' => 'grace@navy.example']]]);
        $this->get('/.well-known/carddav')->assertRedirect('/dav/');

        $books = $this->dav('PROPFIND', "/dav/addressbooks/{$address}/", $password, '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/></d:prop></d:propfind>', ['Depth' => '1']);
        $books->assertStatus(207);
        $this->assertStringContainsString('<d:displayname>Contacts</d:displayname>', $books->getContent());

        $list = $this->dav('PROPFIND', "/dav/addressbooks/{$address}/contacts/", $password, '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>', ['Depth' => '1']);
        $id = Contact::sole()->id;
        $this->assertStringContainsString("{$id}.vcf", $list->getContent());
        $this->assertStringContainsString('FN:Grace Hopper', $this->dav('GET', "/dav/addressbooks/{$address}/contacts/{$id}.vcf", $password)->getContent());

        $card = "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:ABC-123\r\nFN:Alan Turing\r\nN:Turing;Alan;;;\r\nTEL;TYPE=CELL:+44 20 7946 0000\r\nCATEGORIES:Scientists\r\nEND:VCARD\r\n";
        $this->dav('PUT', "/dav/addressbooks/{$address}/contacts/ABC-123.vcf", $password, $card, ['Content-Type' => 'text/vcard'])->assertStatus(201);
        $alan = Contact::where('dav_uri', 'ABC-123.vcf')->sole();
        $this->assertSame(['Alan', 'Turing', 'ABC-123', ['Scientists']], [$alan->given_name, $alan->family_name, $alan->uid, $alan->labels->pluck('name')->all()]);
        $this->dav('PUT', "/dav/addressbooks/{$address}/contacts/ABC-123.vcf", $password, str_replace('Alan Turing', 'Alan M. Turing', str_replace('N:Turing;Alan;;;', 'N:Turing;Alan;M.;;', $card)), ['Content-Type' => 'text/vcard'])->assertStatus(204);
        $this->assertSame('M.', $alan->fresh()->middle_name);

        $this->dav('DELETE', "/dav/addressbooks/{$address}/contacts/ABC-123.vcf", $password)->assertStatus(204);
        $this->assertNotNull($alan->fresh()->trashed_at, 'deleted in the app: to the trash');
        $this->dav('PROPFIND', '/dav/addressbooks/'.$address.'/contacts/', 'wrong-password', '', ['Depth' => '0'])->assertStatus(401);
    }

    public function test_birthdays_show_in_calendar_once_a_year(): void
    {
        $this->contact(['given_name' => 'Ada', 'birthday' => '1990-12-10']);
        $this->contact(['given_name' => 'Leap', 'birthday' => '2000-02-29']);
        $this->contact(['given_name' => 'Ageless', 'birthday' => '--12-24']);
        $this->contact(['given_name' => 'Nobody']);

        $this->getJson('/contacts/birthdays?start=2026-12-01&end=2027-03-01')->assertOk()->assertExactJson(['birthdays' => [
            ['contact_id' => Contact::where('given_name', 'Ada')->value('id'), 'name' => 'Ada', 'date' => '2026-12-10', 'age' => 36],
            ['contact_id' => Contact::where('given_name', 'Ageless')->value('id'), 'name' => 'Ageless', 'date' => '2026-12-24', 'age' => null],
            // 2027 has no 29 February.
            ['contact_id' => Contact::where('given_name', 'Leap')->value('id'), 'name' => 'Leap', 'date' => '2027-02-28', 'age' => 27],
        ]]);
    }

    public function test_photos_are_kept_served_and_travel_in_vcards(): void
    {
        $png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
        $id = $this->contact(['given_name' => 'Pic', 'photo' => 'data:image/png;base64,'.base64_encode($png)]);
        $this->postJson('/contacts', ['given_name' => 'Fake', 'photo' => 'data:image/png;base64,'.base64_encode('<svg onload=alert(1)>')])->assertJsonValidationErrors('photo');

        $url = $this->get('/contacts')->viewData('page')['props']['contacts'][0]['photo_url'];
        $this->get($url)->assertOk()->assertHeader('Content-Type', 'image/png')->assertContent($png);
        $vcf = $this->get('/contacts/export?format=vcf')->getContent();
        $this->assertStringContainsString('PHOTO;ENCODING=b;TYPE=PNG:'.base64_encode($png), str_replace(["\r\n ", "\r\n"], ['', "\n"], $vcf));

        // Nobody else sees it.
        $other = User::factory()->create();
        $this->acme->addMember($other, OrganizationRole::Member);
        $this->actingAs($other->fresh())->get($url)->assertNotFound();
        $this->actingAs($this->ada->fresh());

        // A vCard with a picture brings it along; null takes it away.
        $this->post('/contacts/import', ['file' => UploadedFile::fake()->createWithContent('pic.vcf', "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Imported\r\nN:;Imported;;;\r\nPHOTO;ENCODING=b;TYPE=PNG:".base64_encode($png)."\r\nEND:VCARD\r\n")]);
        $this->assertNotNull(Contact::where('given_name', 'Imported')->value('photo'));
        $this->patchJson("/contacts/{$id}", ['photo' => null])->assertOk()->assertJson(['photo_url' => null]);
    }

    public function test_mail_shows_senders_contact_photos(): void
    {
        $png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
        $this->contact(['given_name' => 'Grace', 'emails' => [['value' => 'Grace@Navy.example']], 'photo' => 'data:image/png;base64,'.base64_encode($png)]);
        $mailbox = Mailboxes::for($this->ada->fresh());
        foreach (['grace@navy.example', 'stranger@elsewhere.example'] as $from) {
            $mailbox->messages()->create([
                'thread_id' => 'thread1', 'message_id' => $from.'-1@example.test', 'from_email' => $from, 'to' => [], 'cc' => [], 'bcc' => [],
                'subject' => 'Hi', 'snippet' => 'Hi', 'text' => 'Hi', 'labels' => ['INBOX'], 'sent_at' => now(),
            ]);
        }

        $photos = $this->getJson('/mail/threads/thread1')->assertOk()->json('photos');

        $this->assertSame(['grace@navy.example'], array_keys($photos));
        $this->get($photos['grace@navy.example'])->assertOk()->assertContent($png);
    }
}
