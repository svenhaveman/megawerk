<?php

namespace App\Support;

use App\Models\DriveFileVersion;
use App\Models\DriveItem;
use App\Models\MailAttachment;
use App\Models\MailMessage;
use App\Models\Meeting;
use App\Models\Organization;
use Carbon\CarbonImmutable;

/** The demo's limits (config/demo.php). On every other edition there are none. */
class Demo
{
    public static function memberLimit(): ?int
    {
        return self::limit('members');
    }

    public static function storagePerPerson(): ?int
    {
        return self::limit('storage');
    }

    public static function meetingMinutes(): ?int
    {
        return self::limit('meeting_minutes');
    }

    public static function meetingPeople(): ?int
    {
        return self::limit('meeting_people');
    }

    /** No room for another team until older ones are wiped. */
    public static function full(): bool
    {
        return Edition::isDemo() && Organization::count() >= config('demo.teams');
    }

    /** These bytes don't fit on the server any more, whoever stores them. */
    public static function storageFull(int $bytes): bool
    {
        return Edition::isDemo() && self::stored() + $bytes > config('demo.total_storage');
    }

    /** As many meetings going on as the server can carry; one that's running already can still be joined. */
    public static function meetingsFull(Meeting $meeting): bool
    {
        return Edition::isDemo() && self::running()->whereKeyNot($meeting->id)->count() >= config('demo.meetings');
    }

    /** When the team and everything in it is deleted. */
    public static function endsAt(Organization $organization): ?CarbonImmutable
    {
        return Edition::isDemo() ? $organization->created_at->toImmutable()->addDays(config('demo.days')) : null;
    }

    /**
     * For the pages: the limits, and when this team ends.
     *
     * @return array<string, mixed>|null
     */
    public static function summary(?Organization $organization = null): ?array
    {
        return Edition::isDemo() ? [
            ...array_intersect_key(config('demo'), array_flip(['days', 'members', 'storage', 'meeting_minutes', 'meeting_people'])),
            'ends_at' => $organization ? self::endsAt($organization)->toIso8601String() : null,
        ] : null;
    }

    /**
     * For the platform console: how full the demo is.
     *
     * @return array<string, int>|null
     */
    public static function usage(): ?array
    {
        return Edition::isDemo() ? [
            'teams' => Organization::count(),
            'team_limit' => config('demo.teams'),
            'storage' => self::stored(),
            'storage_limit' => config('demo.total_storage'),
            'meetings' => self::running()->count(),
            'meeting_limit' => config('demo.meetings'),
        ] : null;
    }

    private static function limit(string $key): ?int
    {
        return Edition::isDemo() ? config("demo.{$key}") : null;
    }

    private static function running()
    {
        return Meeting::where('session_started_at', '>', now()->subMinutes(config('demo.meeting_minutes')));
    }

    /** Files with their earlier versions, and mail. */
    private static function stored(): int
    {
        return (int) DriveItem::sum('size') + (int) DriveFileVersion::sum('size') + (int) MailAttachment::sum('size') + (int) MailMessage::sum('raw_size');
    }
}
