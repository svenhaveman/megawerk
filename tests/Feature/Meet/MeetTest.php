<?php

namespace Tests\Feature\Meet;

use App\Enums\OrganizationRole;
use App\Models\DriveItem;
use App\Models\Meeting;
use App\Models\MeetingAttendance;
use App\Models\MeetingKnock;
use App\Models\MeetingRecording;
use App\Models\Organization;
use App\Models\User;
use App\Support\Auth\Security;
use App\Support\Calendar\Calendars;
use App\Support\Mail\Mailboxes;
use App\Support\Meet\Meetings;
use App\Support\Meet\Recordings;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as SentRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Meet: meetings, who gets in (straight away, by knocking, or not at all), hosts' controls, and attendance. */
class MeetTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'test-meet-secret-that-is-long-enough-0001';

    private Organization $acme;

    private User $ada;

    private User $grace;

    private User $bob;

    protected function setUp(): void
    {
        parent::setUp();
        config(['megawerk.meet' => ['url' => 'wss://meet.example', 'api_url' => null, 'key' => 'APIkey', 'secret' => self::SECRET]]);
        $this->acme = Organization::factory()->create(['name' => 'Acme']);
        $this->ada = User::factory()->create(['name' => 'Ada']);
        $this->grace = User::factory()->create(['name' => 'Grace']);
        $this->bob = User::factory()->create(['name' => 'Bob']);
        $this->acme->addMember($this->ada, OrganizationRole::Owner);
        $this->acme->addMember($this->grace, OrganizationRole::Member);
        Organization::factory()->create()->addMember($this->bob, OrganizationRole::Owner);
    }

    private function meeting(): Meeting
    {
        $this->actingAs($this->ada->fresh())->postJson('/meet', ['later' => true])->assertCreated();

        return Meeting::sole();
    }

    private function claims(string $token): object
    {
        return JWT::decode($token, new Key(self::SECRET, 'HS256'));
    }

    public function test_a_meeting_has_a_code_and_members_join_with_a_token_for_that_room(): void
    {
        $meeting = $this->meeting();
        $this->assertMatchesRegularExpression('/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/', $meeting->code);
        $this->assertSame([$meeting->code, $meeting->code, null], [Meetings::codeFrom("https://megawerk.eu/meet/{$meeting->code}"), Meetings::codeFrom(str_replace('-', '', strtoupper($meeting->code))), Meetings::codeFrom('nope')]);

        $this->get("/meet/{$meeting->code}")->assertInertia(fn (Assert $page) => $page->component('meet/room')->where('decision', 'join')->where('host', true));
        $host = $this->claims($this->postJson("/meet/{$meeting->code}/join")->assertOk()->json('token'));
        $this->assertSame(['APIkey', 'user-'.$this->ada->id, 'Ada', $meeting->code, true], [$host->iss, $host->sub, $host->name, $host->video->room, $host->video->roomJoin]);
        $this->assertTrue(json_decode($host->metadata)->host);
        $this->assertFalse($host->video->roomAdmin ?? false, 'browsers never get admin rights; hosts act through MegaWerk');

        $grace = $this->claims($this->actingAs($this->grace->fresh())->postJson("/meet/{$meeting->code}/join")->assertOk()->json('token'));
        $this->assertFalse(json_decode($grace->metadata)->host);

        $this->post('/meet/find', ['code' => strtoupper($meeting->code)])->assertRedirect("/meet/{$meeting->code}");
        $this->post('/meet/find', ['code' => 'abc-defg-hij'])->assertSessionHasErrors('code');
    }

    public function test_outsiders_knock_and_get_in_only_when_a_host_admits_them(): void
    {
        $meeting = $this->meeting();
        auth()->logout();
        $this->get("/meet/{$meeting->code}")->assertInertia(fn (Assert $page) => $page->where('decision', 'knock')->where('me', null));
        $this->postJson("/meet/{$meeting->code}/join")->assertJsonValidationErrors('name');
        $knock = $this->postJson("/meet/{$meeting->code}/join", ['name' => 'Visitor'])->assertAccepted()->json();
        $this->getJson("/meet/knocks/{$knock['knock']}?secret=wrong")->assertNotFound();
        $this->getJson("/meet/knocks/{$knock['knock']}?secret={$knock['secret']}")->assertJson(['status' => 'pending'])->assertJsonMissingPath('token');

        // Grace isn't a host; Ada is.
        $this->actingAs($this->grace->fresh())->getJson("/meet/{$meeting->code}/knocks")->assertForbidden();
        $this->postJson("/meet/{$meeting->code}/knocks/{$knock['knock']}", ['admit' => true])->assertForbidden();
        $this->actingAs($this->ada->fresh())->getJson("/meet/{$meeting->code}/knocks")->assertJsonPath('knocks.0.name', 'Visitor');
        $this->postJson("/meet/{$meeting->code}/knocks/{$knock['knock']}", ['admit' => true])->assertOk();
        auth()->logout();
        $guest = $this->claims($this->getJson("/meet/knocks/{$knock['knock']}?secret={$knock['secret']}")->assertJson(['status' => 'admitted'])->json('token'));
        $this->assertSame(["guest-{$knock['knock']}", 'Visitor'], [$guest->sub, $guest->name]);
        $this->assertTrue(json_decode($guest->metadata)->guest);
        $this->assertDatabaseHas('audit_events', ['action' => 'meet.guest_admitted']);

        // An admission is good for a few minutes; a refusal is final.
        $this->travel(11)->minutes();
        $this->getJson("/meet/knocks/{$knock['knock']}?secret={$knock['secret']}")->assertStatus(410);
        $other = $this->postJson("/meet/{$meeting->code}/join", ['name' => 'Spammer'])->json();
        $this->actingAs($this->ada->fresh())->postJson("/meet/{$meeting->code}/knocks/{$other['knock']}", ['admit' => false])->assertOk();
        auth()->logout();
        $this->getJson("/meet/knocks/{$other['knock']}?secret={$other['secret']}")->assertJson(['status' => 'denied']);

        // Someone signed in to another organization knocks too, under their own name.
        $this->actingAs($this->bob->fresh())->postJson("/meet/{$meeting->code}/join")->assertAccepted();
        $this->assertSame('Bob', MeetingKnock::latest('id')->first()->name);
    }

    public function test_quick_access_locking_and_the_organizations_rule_for_outsiders(): void
    {
        $meeting = $this->meeting();
        $this->patchJson("/meet/{$meeting->code}", ['quick_access' => false])->assertOk();
        $this->actingAs($this->grace->fresh())->postJson("/meet/{$meeting->code}/join")->assertAccepted();
        $this->patchJson("/meet/{$meeting->code}", ['locked' => true])->assertForbidden();

        $this->actingAs($this->ada->fresh())->patchJson("/meet/{$meeting->code}", ['locked' => true, 'co_hosts' => [$this->grace->id, $this->bob->id]])->assertJsonPath('co_hosts', [$this->grace->id]);
        $this->actingAs($this->bob->fresh())->postJson("/meet/{$meeting->code}/join")->assertForbidden();
        $this->get("/meet/{$meeting->code}")->assertInertia(fn (Assert $page) => $page->where('decision', 'refused'));
        // Hosts and co-hosts still get in.
        $this->actingAs($this->grace->fresh())->postJson("/meet/{$meeting->code}/join")->assertOk()->assertJsonStructure(['token']);

        Meeting::whereKey($meeting->id)->update(['locked' => false]);
        $this->actingAs($this->ada->fresh())->put('/admin/security', [
            'require_two_factor' => false, 'session_hours' => 0, 'public_links' => true, 'external_forwarding' => true,
            'app_passwords' => true, 'password_min_length' => 8, 'breached_passwords' => true, 'admin_networks' => [], 'meet_external' => false,
        ])->assertSessionHasNoErrors();
        auth()->logout();
        $this->postJson("/meet/{$meeting->code}/join", ['name' => 'Visitor'])->assertForbidden()->assertJsonPath('message', 'Acme only lets its own people into meetings.');
    }

    public function test_hosts_mute_remove_and_end_through_the_media_servers_api(): void
    {
        Http::fake([
            'meet.example/twirp/livekit.RoomService/ListParticipants' => Http::response(['participants' => [
                ['identity' => 'user-'.$this->ada->id, 'metadata' => '{"host":true}', 'tracks' => [['sid' => 'TR_ada', 'type' => 'AUDIO', 'source' => 'MICROPHONE']]],
                ['identity' => 'guest-x', 'metadata' => '{"host":false}', 'tracks' => [
                    ['sid' => 'TR_mic', 'type' => 'AUDIO', 'source' => 'MICROPHONE'],
                    ['sid' => 'TR_cam', 'type' => 'VIDEO', 'source' => 'CAMERA'],
                    ['sid' => 'TR_screen', 'type' => 'AUDIO', 'source' => 'SCREEN_SHARE_AUDIO'],
                ]],
            ]]),
            'meet.example/twirp/*' => Http::response([]),
        ]);
        $meeting = $this->meeting();

        $this->postJson("/meet/{$meeting->code}/mute-all")->assertOk();
        $muted = collect(Http::recorded())->map(fn ($pair) => $pair[0])->filter(fn (SentRequest $request) => str_ends_with($request->url(), 'MutePublishedTrack'));
        $this->assertSame(['TR_mic'], $muted->map(fn ($request) => $request['track_sid'])->values()->all(), 'only others’ microphones');
        Http::assertSent(fn (SentRequest $request) => str_starts_with($request->url(), 'https://meet.example/twirp/') && $this->claims(substr($request->header('Authorization')[0], 7))->video->roomAdmin);

        $this->postJson("/meet/{$meeting->code}/participants/guest-x/remove")->assertOk();
        Http::assertSent(fn (SentRequest $request) => str_ends_with($request->url(), 'RemoveParticipant') && $request['identity'] === 'guest-x' && $request['room'] === $meeting->code);
        $this->postJson("/meet/{$meeting->code}/end")->assertOk();
        Http::assertSent(fn (SentRequest $request) => str_ends_with($request->url(), 'DeleteRoom'));

        $this->actingAs($this->grace->fresh())->postJson("/meet/{$meeting->code}/end")->assertForbidden();
        $this->postJson("/meet/{$meeting->code}/participants/guest-x/remove")->assertForbidden();
    }

    public function test_calendar_events_get_a_meeting_that_guests_find_in_the_invitation(): void
    {
        config(['megawerk.mail.domain' => 'acme.test']);
        Mail::fake();
        $calendar = Calendars::primary($this->ada->fresh());
        $this->actingAs($this->ada->fresh());
        $id = $this->postJson('/calendar/events', [
            'calendar_id' => $calendar->id, 'timezone' => 'UTC', 'title' => 'Planning', 'start' => '2026-11-10T09:00:00Z', 'end' => '2026-11-10T10:00:00Z',
            'meet' => true, 'guests' => [['email' => Mailboxes::for($this->grace->fresh())->address]],
        ])->assertCreated()->json('id');
        $code = $this->getJson("/calendar/events/{$id}")->json('meeting_code');
        $meeting = Meeting::where('code', $code)->sole();
        $this->assertSame(['Planning', $this->ada->id], [$meeting->title, $meeting->created_by]);
        $this->getJson('/calendar/events?start=2026-11-10T00:00:00Z&end=2026-11-11T00:00:00Z')->assertJsonPath('events.0.meeting_code', $code);

        // The invitation in Grace's mail has the link, in the message, the .ics and the card.
        $invitation = Mailboxes::for($this->grace->fresh())->messages()->with('attachments')->sole();
        $this->assertStringContainsString("/meet/{$code}", $invitation->html);
        $ics = (string) Storage::disk($invitation->attachments->first()->disk)->get($invitation->attachments->first()->path);
        $this->assertStringContainsString('X-MEGAWERK-MEET:'.url("/meet/{$code}"), str_replace("\r\n ", '', $ics));
        $this->actingAs($this->grace->fresh())->getJson("/mail/threads/{$invitation->thread_id}")->assertJsonPath('messages.0.invitation.meeting_code', $code);
        $this->travelTo('2026-10-01T08:00:00Z');
        $this->get('/meet')->assertInertia(fn (Assert $page) => $page->where('upcoming', []));
        $this->travelTo('2026-11-10T08:00:00Z');
        $this->get('/meet')->assertInertia(fn (Assert $page) => $page->where('upcoming.0.code', $code)->where('upcoming.0.title', 'Planning'));

        // Taking it off the event; adding it again makes a new meeting.
        $this->actingAs($this->ada->fresh())->patchJson("/calendar/events/{$id}", ['meet' => false])->assertOk();
        $this->assertNull($this->getJson("/calendar/events/{$id}")->json('meeting_code'));
        $this->patchJson("/calendar/events/{$id}", ['meet' => true])->assertOk();
        $this->assertNotSame($code, $this->getJson("/calendar/events/{$id}")->json('meeting_code'));
    }

    public function test_a_co_host_gets_the_controls_in_the_running_call(): void
    {
        $meeting = $this->meeting();
        Http::fake([
            'meet.example/twirp/livekit.RoomService/ListParticipants' => Http::response(['participants' => [
                ['identity' => 'user-'.$this->grace->id, 'metadata' => json_encode(['host' => false, 'user_id' => $this->grace->id, 'guest' => false])],
                ['identity' => 'guest-x', 'metadata' => json_encode(['host' => false, 'user_id' => null, 'guest' => true])],
            ]]),
            'meet.example/twirp/*' => Http::response([]),
        ]);
        $this->patchJson("/meet/{$meeting->code}", ['co_hosts' => [$this->grace->id]])->assertJsonPath('co_hosts', [$this->grace->id]);
        Http::assertSent(fn (SentRequest $request) => str_ends_with($request->url(), 'UpdateParticipant') && $request['identity'] === 'user-'.$this->grace->id && json_decode($request['metadata'])->host === true);
        Http::assertNotSent(fn (SentRequest $request) => str_ends_with($request->url(), 'UpdateParticipant') && $request['identity'] === 'guest-x');
        // And she can act as a host now.
        $this->actingAs($this->grace->fresh())->postJson("/meet/{$meeting->code}/mute-all")->assertOk();
        $this->get("/meet/{$meeting->code}")->assertInertia(fn (Assert $page) => $page->where('host', true)->where('meeting.co_hosts', [$this->grace->id])->where('meeting.creator', $this->ada->id));
    }

    public function test_hands_go_up_through_megawerk_with_the_join_token_and_metadata_stays_out_of_reach(): void
    {
        Http::fake(['meet.example/twirp/*' => Http::response([])]);
        $meeting = $this->meeting();
        auth()->logout();
        $knock = $this->postJson("/meet/{$meeting->code}/join", ['name' => 'Visitor'])->json();
        $this->actingAs($this->ada->fresh())->postJson("/meet/{$meeting->code}/knocks/{$knock['knock']}", ['admit' => true]);
        auth()->logout();
        $token = $this->getJson("/meet/knocks/{$knock['knock']}?secret={$knock['secret']}")->json('token');
        $this->assertFalse($this->claims($token)->video->canUpdateOwnMetadata ?? false, 'nobody sets their own metadata, where hosting lives');

        $this->postJson("/meet/{$meeting->code}/hand", ['raised' => true], ['Authorization' => "Bearer {$token}"])->assertOk();
        Http::assertSent(fn (SentRequest $request) => str_ends_with($request->url(), 'UpdateParticipant') && $request['identity'] === "guest-{$knock['knock']}" && $request['attributes']['hand'] !== '');
        $this->postJson("/meet/{$meeting->code}/hand", ['raised' => true])->assertForbidden();
        $this->postJson("/meet/{$meeting->code}/hand", ['raised' => true], ['Authorization' => 'Bearer not-a-token'])->assertForbidden();
        // A token for one meeting doesn't raise hands in another.
        $other = Meetings::create($this->ada->fresh());
        $this->postJson("/meet/{$other->code}/hand", ['raised' => true], ['Authorization' => "Bearer {$token}"])->assertForbidden();

        $this->actingAs($this->ada->fresh())->postJson("/meet/{$meeting->code}/participants/guest-{$knock['knock']}/lower-hand")->assertOk();
        Http::assertSent(fn (SentRequest $request) => str_ends_with($request->url(), 'UpdateParticipant') && $request['attributes']['hand'] === '');
        $this->actingAs($this->grace->fresh())->postJson("/meet/{$meeting->code}/participants/guest-x/lower-hand")->assertForbidden();
    }

    public function test_breakout_rooms_move_people_with_tokens_for_their_room_only(): void
    {
        $meeting = $this->meeting();
        $hostToken = $this->postJson("/meet/{$meeting->code}/join")->json('token');
        $graceToken = $this->actingAs($this->grace->fresh())->postJson("/meet/{$meeting->code}/join")->json('token');
        auth()->logout();
        $where = fn (string $token, string $query = '') => $this->getJson("/meet/{$meeting->code}/placement{$query}", ['Authorization' => "Bearer {$token}"]);

        // Nothing open: everyone stays put.
        $where($graceToken)->assertOk()->assertJson(['open' => false, 'room' => null])->assertJsonMissingPath('token');
        $this->actingAs($this->grace->fresh())->putJson("/meet/{$meeting->code}/breakouts", ['open' => true, 'rooms' => []])->assertForbidden();
        $this->actingAs($this->ada->fresh())->putJson("/meet/{$meeting->code}/breakouts", ['open' => true, 'rooms' => [
            ['name' => 'Design', 'members' => ['user-'.$this->grace->id]],
            ['name' => 'Build', 'members' => []],
        ]])->assertOk();
        auth()->logout();

        // Grace is sent to Design: a token for that room, under the name she joined with.
        $moved = $where($graceToken)->assertJson(['open' => true, 'room' => ['number' => 1, 'name' => 'Design'], 'rooms' => []])->json();
        $claims = $this->claims($moved['token']);
        $this->assertSame([$meeting->code.'~1', 'user-'.$this->grace->id, 'Grace'], [$claims->video->room, $claims->sub, $claims->name]);
        // From there she stays; she can't pick a room herself.
        $where($moved['token'])->assertJsonMissingPath('token');
        $where($moved['token'], '?room=2')->assertJsonPath('room.number', 1)->assertJsonMissingPath('token');

        // The host stays in the main room, can visit Build and come back.
        $where($hostToken)->assertJson(['room' => null])->assertJsonCount(2, 'rooms')->assertJsonMissingPath('token');
        $visit = $where($hostToken, '?room=2')->assertJsonPath('room.name', 'Build')->json('token');
        $this->assertSame($meeting->code.'~2', $this->claims($visit)->video->room);
        $where($visit)->assertJsonPath('room.number', 2)->assertJsonMissingPath('token');
        $this->assertSame($meeting->code, $this->claims($where($visit, '?room=0')->json('token'))->video->room);

        // Closed: everyone back to the main room.
        $this->actingAs($this->ada->fresh())->putJson("/meet/{$meeting->code}/breakouts", ['open' => false, 'rooms' => [['name' => 'Design', 'members' => []]]])->assertOk();
        auth()->logout();
        $this->assertSame($meeting->code, $this->claims($where($moved['token'])->assertJson(['open' => false, 'room' => null])->json('token'))->video->room);

        // Only tokens of this meeting count.
        $where('not-a-token')->assertForbidden();
        $other = Meetings::create($this->ada->fresh());
        $this->getJson("/meet/{$other->code}/placement", ['Authorization' => "Bearer {$graceToken}"])->assertForbidden();
    }

    public function test_recordings_go_from_egress_into_the_hosts_drive(): void
    {
        $meeting = $this->meeting();
        // Without object storage for Drive, there's nowhere for Egress to write.
        $this->get("/meet/{$meeting->code}")->assertInertia(fn (Assert $page) => $page->where('meeting.can_record', false));
        $this->postJson("/meet/{$meeting->code}/recording")->assertForbidden();

        config(['drive.disk' => 's3', 'filesystems.disks.s3' => ['driver' => 's3', 'key' => 'AK', 'secret' => 'SK', 'region' => 'fr-par', 'bucket' => 'drive', 'endpoint' => 'https://s3.fr-par.scw.cloud', 'use_path_style_endpoint' => false]]);
        Http::fake([
            'meet.example/twirp/livekit.Egress/StartRoomCompositeEgress' => Http::response(['egress_id' => 'EG_1', 'status' => 'EGRESS_STARTING']),
            'meet.example/twirp/*' => Http::response([]),
        ]);
        $this->get("/meet/{$meeting->code}")->assertInertia(fn (Assert $page) => $page->where('meeting.can_record', true));
        $this->actingAs($this->grace->fresh())->postJson("/meet/{$meeting->code}/recording")->assertForbidden();
        $this->actingAs($this->ada->fresh())->postJson("/meet/{$meeting->code}/recording")->assertCreated();
        Http::assertSent(fn (SentRequest $request) => str_ends_with($request->url(), 'StartRoomCompositeEgress') && $request['room_name'] === $meeting->code
            && $request['file_outputs'][0]['s3']['bucket'] === 'drive' && str_starts_with($request['file_outputs'][0]['filepath'], 'users/'.$this->ada->id.'/')
            && $this->claims(substr($request->header('Authorization')[0], 7))->video->roomRecord);
        $this->postJson("/meet/{$meeting->code}/recording")->assertStatus(409);
        $this->deleteJson("/meet/{$meeting->code}/recording")->assertOk();
        Http::assertSent(fn (SentRequest $request) => str_ends_with($request->url(), 'StopEgress') && $request['egress_id'] === 'EG_1');
        $this->assertDatabaseHas('audit_events', ['action' => 'meet.recording_started']);

        // Egress reports the file: it lands in Ada's Drive, in Meet Recordings.
        $body = json_encode(['event' => 'egress_ended', 'egressInfo' => ['egressId' => 'EG_1', 'roomName' => $meeting->code, 'status' => 'EGRESS_COMPLETE', 'fileResults' => [['filename' => 'x.mp4', 'size' => '73400320']]]]);
        $jwt = JWT::encode(['iss' => 'APIkey', 'sha256' => base64_encode(hash('sha256', $body, true)), 'exp' => time() + 60], self::SECRET, 'HS256');
        $this->call('POST', '/internal/meet/webhook', [], [], [], ['HTTP_AUTHORIZATION' => $jwt, 'CONTENT_TYPE' => 'application/webhook+json'], $body)->assertOk();
        $recording = MeetingRecording::sole();
        $item = DriveItem::find($recording->drive_item_id);
        $this->assertSame(['ready', $this->ada->id, 'video/mp4', 73400320, $recording->path, 's3'], [$recording->status, $item->user_id, $item->mime_type, (int) $item->size, $item->path, $item->disk]);
        $this->assertSame(Recordings::FOLDER, $item->parent->name);

        // A failed recording doesn't become a file; and the organization can turn recording off.
        MeetingRecording::create(['meeting_id' => $meeting->id, 'started_by' => $this->ada->id, 'egress_id' => 'EG_2', 'path' => 'users/x/y', 'status' => 'recording']);
        Recordings::finished(['egressId' => 'EG_2', 'status' => 'EGRESS_FAILED', 'fileResults' => []]);
        $this->assertSame('failed', MeetingRecording::where('egress_id', 'EG_2')->value('status'));
        $this->acme->update(['security' => [...Security::of($this->acme), 'meet_recording' => false]]);
        $this->postJson("/meet/{$meeting->code}/recording")->assertForbidden();
    }

    public function test_admins_see_how_meetings_were_used(): void
    {
        $meeting = $this->meeting();
        $this->travelTo('2026-11-02T10:00:00Z');
        MeetingAttendance::create(['meeting_id' => $meeting->id, 'identity' => 'user-'.$this->ada->id, 'name' => 'Ada', 'joined_at' => now(), 'left_at' => now()->addMinutes(30)]);
        MeetingAttendance::create(['meeting_id' => $meeting->id, 'identity' => 'guest-x', 'name' => 'Visitor', 'joined_at' => now()->addMinutes(5), 'left_at' => now()->addMinutes(25)]);
        // Another organization's meetings aren't counted.
        $theirs = Meetings::create($this->bob->fresh());
        MeetingAttendance::create(['meeting_id' => $theirs->id, 'identity' => 'user-'.$this->bob->id, 'name' => 'Bob', 'joined_at' => now(), 'left_at' => now()->addHour()]);

        $this->actingAs($this->ada->fresh())->get('/admin/meet')->assertInertia(fn (Assert $page) => $page->component('settings/meet')
            ->where('totals', ['meetings' => 1, 'minutes' => 50, 'participants' => 2, 'guests' => 1])
            ->where('meetings.0.code', $meeting->code)->where('meetings.0.minutes', 50)->where('meetings.0.recorded', false));
        $this->actingAs($this->grace->fresh())->get('/admin/meet')->assertForbidden();
    }

    public function test_attendance_comes_from_signed_webhooks_only(): void
    {
        $meeting = $this->meeting();
        $hook = function (array $event, ?string $secret = self::SECRET) {
            $body = json_encode($event);
            $token = JWT::encode(['iss' => 'APIkey', 'sha256' => base64_encode(hash('sha256', $body, true)), 'exp' => time() + 60], $secret, 'HS256');

            return $this->call('POST', '/internal/meet/webhook', [], [], [], ['HTTP_AUTHORIZATION' => $token, 'CONTENT_TYPE' => 'application/webhook+json'], $body);
        };
        $room = ['name' => $meeting->code];
        $hook(['event' => 'participant_joined', 'room' => $room, 'participant' => ['identity' => 'guest-x', 'name' => 'Visitor', 'metadata' => '{}'], 'createdAt' => now()->timestamp])->assertOk();
        $hook(['event' => 'participant_joined', 'room' => $room, 'participant' => ['identity' => 'user-'.$this->ada->id, 'name' => 'Ada', 'metadata' => json_encode(['user_id' => $this->ada->id])], 'createdAt' => now()->timestamp]);
        $this->travel(30)->minutes();
        $hook(['event' => 'participant_left', 'room' => $room, 'participant' => ['identity' => 'guest-x'], 'createdAt' => now()->timestamp]);
        $hook(['event' => 'participant_joined', 'room' => $room, 'participant' => ['identity' => 'guest-x', 'name' => 'Visitor'], 'createdAt' => now()->timestamp], 'someone-elses-secret-that-is-long-enough-01')->assertUnauthorized();

        $rows = MeetingAttendance::orderBy('id')->get();
        $this->assertSame(['Visitor', 'Ada'], $rows->pluck('name')->all());
        $this->assertSame([30, null], [(int) $rows[0]->joined_at->diffInMinutes($rows[0]->left_at), $rows[1]->left_at]);
        $this->assertSame($this->ada->id, $rows[1]->user_id);
        $hook(['event' => 'room_finished', 'room' => $room, 'createdAt' => now()->timestamp]);
        $this->actingAs($this->ada->fresh())->getJson("/meet/{$meeting->code}/attendance")->assertJsonCount(2, 'attendance')->assertJsonPath('attendance.1.left_at', fn ($at) => $at !== null);
        $this->actingAs($this->grace->fresh())->getJson("/meet/{$meeting->code}/attendance")->assertForbidden();
    }

    public function test_someone_taken_out_only_comes_back_when_a_host_lets_them(): void
    {
        Http::fake(['*' => Http::response([])]);
        $meeting = $this->meeting();
        $token = $this->actingAs($this->grace->fresh())->postJson("/meet/{$meeting->code}/join")->assertOk()->json('token');
        $this->assertLessThanOrEqual(600, $this->claims($token)->exp - time(), 'a token kept from before opens nothing later');

        $this->actingAs($this->ada->fresh())->postJson("/meet/{$meeting->code}/participants/user-{$this->grace->id}/remove")->assertOk();
        $this->withToken($token)->getJson("/meet/{$meeting->code}/placement")->assertForbidden();
        $this->withoutToken()->actingAs($this->grace->fresh())->get("/meet/{$meeting->code}")->assertInertia(fn (Assert $page) => $page->where('decision', 'knock'));
    }
}
