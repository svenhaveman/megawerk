<?php

namespace Tests\Feature;

use App\Enums\OrganizationRole;
use App\Mail\InvitationMail;
use App\Models\DriveItem;
use App\Models\MailMessage;
use App\Models\Meeting;
use App\Models\Organization;
use App\Models\User;
use App\Support\Mail\Mailboxes;
use App\Support\Storage\Quotas;
use Illuminate\Auth\Notifications\VerifyEmail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as SentRequest;
use Illuminate\Mail\Events\MessageSent;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** The public demo: open to anyone, so limited, closed to the outside world, and wiped after a while. */
class DemoTest extends TestCase
{
    use RefreshDatabase;

    private Organization $acme;

    private User $ada;

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'megawerk.edition' => 'demo',
            'megawerk.mail.inbound_secret' => 'inbound-test-secret',
            'megawerk.meet' => ['url' => 'wss://meet.example', 'api_url' => null, 'key' => 'APIkey', 'secret' => 'test-meet-secret-that-is-long-enough-0001'],
        ]);
        Storage::fake(config('drive.disk'));
        [$this->acme, $this->ada] = $this->team('Acme', 'ada@gmail.com');
    }

    /** @return array{0: Organization, 1: User} */
    private function team(string $name, string $email): array
    {
        $organization = Organization::factory()->create(['name' => $name]);
        $owner = User::factory()->create(['email' => $email]);
        $organization->addMember($owner, OrganizationRole::Owner);

        return [$organization, $owner->fresh()];
    }

    /** @return list<string> the recipients of mail that really left */
    private function sent(callable $during): array
    {
        $to = [];
        Event::listen(MessageSent::class, function (MessageSent $event) use (&$to) {
            $to[] = $event->message->getTo()[0]->getAddress();
        });
        $during();

        return $to;
    }

    public function test_signing_up_asks_to_confirm_the_address_before_anything_else(): void
    {
        $sent = $this->sent(fn () => $this->post('/register', [
            'organization' => 'Globex', 'name' => 'Grace', 'email' => 'grace@example.org', 'password' => 'a long enough password', 'password_confirmation' => 'a long enough password',
        ])->assertRedirect());
        $this->assertSame(['grace@example.org'], $sent);
        $grace = User::firstWhere('email', 'grace@example.org');

        $this->actingAs($grace)->get('/drive')->assertRedirect(route('verification.notice'));
        $this->postJson('/meet', ['later' => true])->assertForbidden();
        $this->get('/help')->assertOk();
        // A typo in the address can still be put right.
        $this->get('/settings/profile')->assertOk();

        $this->get((new VerifyEmail)->toMail($grace)->actionUrl);
        $this->get('/drive')->assertOk()->assertInertia(fn (Assert $page) => $page->where('demo.days', 14)->where('demo.ends_at', $grace->fresh()->currentOrganization->created_at->addDays(14)->toIso8601String()));
    }

    public function test_other_editions_neither_ask_for_it_nor_have_limits(): void
    {
        config(['megawerk.edition' => 'cloud']);
        $this->ada->forceFill(['email_verified_at' => null])->save();
        $this->actingAs($this->ada)->get('/drive')->assertOk()->assertInertia(fn (Assert $page) => $page->where('demo', null));
        $this->postJson('/meet', ['later' => true])->assertCreated();
        $this->postJson('/meet/'.Meeting::sole()->code.'/join')->assertOk()->assertJsonPath('ends_at', null);
        $this->artisan('demo:wipe')->assertFailed();
    }

    public function test_mail_never_leaves_or_enters_the_demo(): void
    {
        [, $grace] = $this->team('Globex', 'grace@example.org');
        $address = Mailboxes::for($this->ada)->address;
        $this->actingAs($this->ada);

        $sent = $this->sent(function () use ($grace) {
            $this->postJson('/mail/send', ['to' => [['email' => 'alan@example.org']], 'subject' => 'Hi', 'html' => 'Hello'])->assertCreated();
            $this->postJson('/mail/send', ['to' => [['email' => Mailboxes::for($grace)->address]], 'subject' => 'Hi Grace', 'html' => 'Hello'])->assertCreated();
            $this->post('/admin/organization/invitations', ['email' => 'stranger@example.org', 'role' => 'member'])->assertSessionHas('invitationUrl');
            $this->postJson('/mail/forwarding', ['address' => 'stranger@example.org'])->assertJsonValidationErrors('address');
        });
        $this->assertSame([], $sent);
        $this->assertStringContainsString('alan@example.org', Mailboxes::for($this->ada)->messages()->where('subject', 'Not sent outside the demo')->sole()->text);
        $this->assertTrue(Mailboxes::for($grace)->messages()->where('subject', 'Hi Grace')->exists(), 'mail among people on the demo arrives');

        $this->call('POST', '/internal/mail/inbound?to[]='.$address, [], [], [], ['HTTP_AUTHORIZATION' => 'Bearer inbound-test-secret'], "From: a@example.org\r\nTo: {$address}\r\n\r\nHi")->assertNotFound();
        $this->getJson('/internal/mail/recipient?address='.urlencode($address), ['Authorization' => 'Bearer inbound-test-secret'])->assertNotFound();
    }

    public function test_nothing_is_shared_with_the_whole_internet_and_there_are_no_own_domains(): void
    {
        $file = DriveItem::factory()->for($this->ada, 'owner')->create(['public_token' => str_repeat('a', 32)]);
        $this->get('/s/'.$file->public_token)->assertNotFound();
        $this->actingAs($this->ada);
        $file->update(['public_token' => null]);
        $this->patchJson("/drive/items/{$file->id}/sharing/link", ['public' => true])->assertJsonValidationErrors('public');
        $this->post('/admin/mail-domains', ['domain' => 'bank.example'])->assertSessionHasErrors('domain');
        $this->post('/admin/web-address', ['host' => 'login.bank.example'])->assertSessionHasErrors('host');
    }

    public function test_a_team_has_a_few_people_and_a_little_storage(): void
    {
        config(['demo.members' => 2, 'demo.storage' => 1000, 'demo.total_storage' => 1500]);
        $this->actingAs($this->ada);
        $this->post('/admin/organization/invitations', ['email' => 'b@example.org', 'role' => 'member'])->assertSessionHasNoErrors();
        $this->post('/admin/organization/invitations', ['email' => 'c@example.org', 'role' => 'member'])->assertSessionHasErrors('email');

        $this->assertNull(Quotas::refusal($this->ada, 900));
        $this->assertNotNull(Quotas::refusal($this->ada, 1100));
        // Everyone together fills the server's disk.
        [, $grace] = $this->team('Globex', 'grace@example.org');
        DriveItem::factory()->for($grace, 'owner')->create(['size' => 900]);
        $this->assertStringContainsString('demo’s storage is full', (string) Quotas::refusal($this->ada, 900));
    }

    public function test_sign_ups_wait_when_the_demo_is_full(): void
    {
        config(['demo.teams' => 1]);
        $this->get('/register')->assertInertia(fn (Assert $page) => $page->component('auth/sign-ups-paused')->where('full', true));
        $this->post('/register', ['organization' => 'Globex'])->assertForbidden();
    }

    public function test_meetings_end_after_thirty_minutes_and_hold_a_few_people(): void
    {
        $this->freezeSecond();
        $present = [];
        Http::fake(function (SentRequest $request) use (&$present) {
            return Http::response(str_ends_with($request->url(), '/ListParticipants') ? ['participants' => $present] : []);
        });
        $this->actingAs($this->ada)->postJson('/meet', ['later' => true])->assertCreated();
        $meeting = Meeting::sole();

        $this->postJson("/meet/{$meeting->code}/join")->assertJsonPath('ends_at', now()->addMinutes(30)->toIso8601String());
        Http::assertSent(fn (SentRequest $request) => str_ends_with($request->url(), '/CreateRoom') && $request['max_participants'] === 6);

        // Six others are in it: full. Coming back after a reload is fine.
        $present = array_map(fn (int $n) => ['identity' => "guest-{$n}"], range(1, 6));
        $this->postJson("/meet/{$meeting->code}/join")->assertForbidden();
        $present[0] = ['identity' => "user-{$this->ada->id}"];
        $this->postJson("/meet/{$meeting->code}/join")->assertOk();

        $this->travel(31)->minutes();
        $this->artisan('schedule:run');
        Http::assertSent(fn (SentRequest $request) => str_ends_with($request->url(), '/DeleteRoom') && $request['room'] === $meeting->code);
        $this->assertNull($meeting->fresh()->session_started_at);
    }

    public function test_only_so_many_meetings_go_on_at_once(): void
    {
        config(['demo.meetings' => 1]);
        Http::fake(['meet.example/twirp/*' => Http::response([])]);
        [, $grace] = $this->team('Globex', 'grace@example.org');
        $code = fn (User $user) => $this->actingAs($user)->postJson('/meet', ['later' => true])->json('code');
        [$first, $second] = [$code($this->ada), $code($grace)];

        $this->actingAs($this->ada)->postJson("/meet/{$first}/join")->assertOk();
        $this->actingAs($grace)->postJson("/meet/{$second}/join")->assertStatus(503);
        $this->actingAs($this->ada)->postJson("/meet/{$first}/join")->assertOk();
        Meeting::where('code', $first)->sole()->forceFill(['session_started_at' => null])->save();
        $this->actingAs($grace)->postJson("/meet/{$second}/join")->assertOk();
    }

    public function test_after_two_weeks_a_team_is_deleted_with_its_people_files_and_mail(): void
    {
        config(['megawerk.platform_admins' => ['ops@megawerk.eu']]);
        [$operators] = $this->team('Operators', 'ops@megawerk.eu');
        [$globex, $grace] = $this->team('Globex', 'grace@example.org');
        // Grace is in both teams; Acme goes, Globex stays.
        $this->acme->addMember($grace, OrganizationRole::Member);
        $disk = Storage::disk(config('drive.disk'));
        $file = fn (User $owner, Organization $in) => tap(DriveItem::factory()->for($owner, 'owner')->create(['organization_id' => $in->id]), fn (DriveItem $item) => $disk->put($item->path, 'x'));
        [$old, $shared, $kept] = [$file($this->ada, $this->acme), $file($grace, $this->acme), $file($grace, $globex)];
        $this->actingAs($this->ada)->postJson('/mail/send', ['to' => [['email' => Mailboxes::for($grace)->address]], 'subject' => 'Hi', 'html' => 'Hello'])->assertCreated();
        $mailbox = Mailboxes::for($this->ada)->id;
        foreach ([$this->acme, $operators] as $organization) {
            $organization->forceFill(['created_at' => now()->subDays(15)])->save();
        }

        $this->artisan('demo:wipe')->assertSuccessful();

        $this->assertEqualsCanonicalizing(['Operators', 'Globex'], Organization::pluck('name')->all());
        $this->assertNull($this->ada->fresh());
        $this->assertSame($globex->id, $grace->fresh()->current_organization_id);
        $this->assertSame([$kept->id], DriveItem::pluck('id')->all());
        $disk->assertMissing([$old->path, $shared->path]);
        $disk->assertExists($kept->path);
        $this->assertFalse(MailMessage::where('mailbox_id', $mailbox)->exists());
    }

    public function test_a_team_whose_owner_never_confirms_goes_after_a_day(): void
    {
        $this->ada->forceFill(['email_verified_at' => null])->save();
        $this->artisan('demo:wipe');
        $this->assertModelExists($this->acme);
        $this->travel(25)->hours();
        $this->artisan('demo:wipe');
        $this->assertModelMissing($this->acme);
        $this->assertModelMissing($this->ada);
    }

    public function test_invitations_are_mailed_on_other_editions(): void
    {
        config(['megawerk.edition' => 'cloud']);
        Mail::fake();
        $this->actingAs($this->ada)->post('/admin/organization/invitations', ['email' => 'b@example.org', 'role' => 'member']);
        Mail::assertSent(InvitationMail::class);
    }
}
