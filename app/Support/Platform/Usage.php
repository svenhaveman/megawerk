<?php

namespace App\Support\Platform;

use App\Models\DriveFileVersion;
use App\Models\DriveItem;
use App\Models\MailDomain;
use App\Models\MailMessage;
use App\Models\Meeting;
use App\Models\MeetingAttendance;
use App\Models\Organization;
use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * What the platform console shows about the install as a whole: every organization and how it uses the service.
 * Each figure is one grouped query over all organizations, however many there are.
 */
class Usage
{
    /**
     * Every organization, with its owner, people, team mail domain, storage and when someone last used it.
     *
     * @return Collection<int, array<string, mixed>>
     */
    public static function organizations(): Collection
    {
        $members = DB::table('organization_user')->groupBy('organization_id')->selectRaw('organization_id, count(*) as people')->pluck('people', 'organization_id');
        $owners = DB::table('organization_user')->join('users', 'users.id', '=', 'organization_user.user_id')
            ->where('organization_user.role', 'owner')->orderBy('organization_user.created_at')
            ->get(['organization_user.organization_id', 'users.name', 'users.email'])->unique('organization_id')->keyBy('organization_id');
        $domains = MailDomain::where('is_default', true)->pluck('domain', 'organization_id');
        $storage = self::storagePerOrganization();
        $activity = self::lastActivityPerOrganization();

        return Organization::get(['id', 'name', 'created_at'])->map(fn (Organization $organization) => [
            'id' => $organization->id,
            'name' => $organization->name,
            'owner' => ($owner = $owners->get($organization->id)) ? ['name' => $owner->name, 'email' => $owner->email] : null,
            'created_at' => $organization->created_at?->toIso8601String(),
            'members' => (int) ($members[$organization->id] ?? 0),
            'mail_domain' => $domains[$organization->id] ?? null,
            'storage' => $storage[$organization->id] ?? 0,
            'last_active_at' => $activity[$organization->id] ?? null,
        ]);
    }

    /**
     * The platform's totals: organizations, people, storage, and the last 30 days'
     * mail and meetings.
     *
     * @return array<string, mixed>
     */
    public static function totals(): array
    {
        $since = now()->subDays(30);

        return [
            'organizations' => Organization::count(),
            'users' => User::count(),
            'storage' => (int) DriveItem::where('pending', false)->sum('size') + (int) DriveFileVersion::sum('size'),
            'mail' => self::mail($since),
            'meetings' => self::meetings($since),
        ];
    }

    /**
     * New organizations per day over the last 30 days, and per month over the last 12.
     *
     * @return array{days: list<array{date: string, count: int}>, months: list<array{date: string, count: int}>}
     */
    public static function signUps(): array
    {
        $since = now()->startOfMonth()->subMonths(11);
        $created = Organization::where('created_at', '>=', $since)->pluck('created_at');
        $count = fn (CarbonInterface $start, CarbonInterface $end) => $created->filter(fn (Carbon $at) => $at >= $start && $at < $end)->count();

        $days = array_map(fn (int $ago) => now()->startOfDay()->subDays($ago), range(29, 0));
        $months = array_map(fn (int $ago) => now()->startOfMonth()->subMonths($ago), range(11, 0));

        return [
            'days' => array_map(fn (Carbon $day) => ['date' => $day->toDateString(), 'count' => $count($day, $day->copy()->addDay())], $days),
            'months' => array_map(fn (Carbon $month) => ['date' => $month->format('Y-m'), 'count' => $count($month, $month->copy()->addMonth())], $months),
        ];
    }

    /**
     * Messages sent and received since then (each recipient's copy counts once), on the whole platform or in one organization.
     *
     * @return array{sent: int, received: int}
     */
    public static function mail(CarbonInterface $since, ?Organization $organization = null): array
    {
        $messages = fn () => MailMessage::where('created_at', '>=', $since)
            ->when($organization, fn (Builder $query) => $query->whereIn('mailbox_id', $organization->mailboxes()->select('id')));

        return [
            'sent' => $messages()->whereJsonContains('labels', MailMessage::SENT)->count(),
            'received' => $messages()->whereJsonDoesntContain('labels', MailMessage::SENT)->whereJsonDoesntContain('labels', MailMessage::DRAFT)->count(),
        ];
    }

    /** Meetings someone joined since then, on the whole platform or in one organization. */
    public static function meetings(CarbonInterface $since, ?Organization $organization = null): int
    {
        return MeetingAttendance::where('joined_at', '>=', $since)
            ->when($organization, fn (Builder $query) => $query->whereIn('meeting_id', Meeting::where('organization_id', $organization->id)->select('id')))
            ->distinct()->count('meeting_id');
    }

    /**
     * What each organization's people store, earlier versions and the trash included (as Quotas::used counts it).
     *
     * @return array<int, int>
     */
    private static function storagePerOrganization(): array
    {
        $files = DB::table('drive_items')->join('organization_user', 'organization_user.user_id', '=', 'drive_items.user_id')
            ->where('drive_items.pending', false)->groupBy('organization_user.organization_id')
            ->selectRaw('organization_user.organization_id, sum(drive_items.size) as bytes')->pluck('bytes', 'organization_id');
        $versions = DB::table('drive_file_versions')->join('drive_items', 'drive_items.id', '=', 'drive_file_versions.drive_item_id')
            ->join('organization_user', 'organization_user.user_id', '=', 'drive_items.user_id')
            ->where('drive_items.pending', false)->groupBy('organization_user.organization_id')
            ->selectRaw('organization_user.organization_id, sum(drive_file_versions.size) as bytes')->pluck('bytes', 'organization_id');

        return $files->keys()->merge($versions->keys())->unique()
            ->mapWithKeys(fn ($id) => [$id => (int) ($files[$id] ?? 0) + (int) ($versions[$id] ?? 0)])->all();
    }

    /**
     * When one of each organization's people last did something: their latest request in a signed-in browser, or
     * their latest sign-in (sessions expire).
     *
     * @return array<int, string>
     */
    private static function lastActivityPerOrganization(): array
    {
        $requests = DB::table('sessions')->join('organization_user', 'organization_user.user_id', '=', 'sessions.user_id')
            ->groupBy('organization_user.organization_id')->selectRaw('organization_user.organization_id, max(sessions.last_activity) as at')->pluck('at', 'organization_id');
        $signIns = DB::table('user_devices')->join('organization_user', 'organization_user.user_id', '=', 'user_devices.user_id')
            ->groupBy('organization_user.organization_id')->selectRaw('organization_user.organization_id, max(user_devices.last_seen_at) as at')->pluck('at', 'organization_id');

        return self::latest($requests, $signIns);
    }

    /**
     * When each of these people last did something (as above).
     *
     * @param  Collection<int, int>  $ids
     * @return array<int, string>
     */
    public static function lastActivityOf(Collection $ids): array
    {
        $requests = DB::table('sessions')->whereIn('user_id', $ids)->groupBy('user_id')->selectRaw('user_id, max(last_activity) as at')->pluck('at', 'user_id');
        $signIns = DB::table('user_devices')->whereIn('user_id', $ids)->groupBy('user_id')->selectRaw('user_id, max(last_seen_at) as at')->pluck('at', 'user_id');

        return self::latest($requests, $signIns);
    }

    /**
     * The later of a session's last request (a Unix time) and a sign-in, per key.
     *
     * @return array<int, string>
     */
    private static function latest(Collection $requests, Collection $signIns): array
    {
        return $requests->keys()->merge($signIns->keys())->unique()->mapWithKeys(fn ($id) => [$id => max(
            isset($requests[$id]) ? Carbon::createFromTimestamp((int) $requests[$id]) : null,
            isset($signIns[$id]) ? Carbon::parse($signIns[$id]) : null,
        )->toIso8601String()])->all();
    }
}
