<?php

namespace App\Support\Calendar;

use App\Models\Calendar;
use App\Models\User;
use Illuminate\Support\Collection;

/** A person's calendars in their current organization, and what they may do with one. */
class Calendars
{
    public const COLORS = ['#039be5', '#7986cb', '#33b679', '#8e24aa', '#e67c73', '#f6bf26', '#f4511e', '#0b8043', '#3f51b5', '#d50000', '#616161'];

    /** Their primary calendar, made the first time it's needed. */
    public static function primary(User $user): ?Calendar
    {
        $organization = $user->currentOrganization;
        if (! $organization) {
            return null;
        }

        return Calendar::firstOrCreate(
            ['organization_id' => $organization->id, 'user_id' => $user->id, 'is_primary' => true],
            ['name' => $user->name, 'color' => self::COLORS[0], 'timezone' => config('app.timezone_default', 'Europe/Amsterdam'), 'org_access' => 'free_busy'],
        );
    }

    /** Least to most: what a role lets someone do with a calendar. */
    public const ROLES = ['free_busy', 'reader', 'writer'];

    /**
     * Their own calendars, primary first, then others in their list (shared with them, or a colleague's
     * they added), each with the `role` they have on it.
     *
     * @return Collection<int, Calendar>
     */
    public static function visibleTo(User $user): Collection
    {
        self::primary($user);
        $organization = $user->current_organization_id;
        $own = Calendar::where('organization_id', $organization)->where('user_id', $user->id)->orderByDesc('is_primary')->orderBy('name')->get()
            // A subscribed feed is yours, but read-only.
            ->each(fn (Calendar $calendar) => $calendar->setAttribute('role', $calendar->source_url ? 'reader' : 'owner'));
        $others = $user->belongsToMany(Calendar::class, 'calendar_members')->withPivot('role', 'hidden', 'color')
            ->where('calendars.organization_id', $organization)->with('owner:id,name')->orderBy('name')->get()
            ->each(fn (Calendar $calendar) => $calendar->setAttribute('role', self::strongest($calendar->pivot->role === 'org' ? null : $calendar->pivot->role, $calendar->org_access)))
            ->filter(fn (Calendar $calendar) => $calendar->getAttribute('role') !== null);

        return $own->concat($others)->values();
    }

    /** owner, writer, reader, free_busy, or null: what someone shared it with may do, or what the organization may */
    public static function role(User $user, Calendar $calendar): ?string
    {
        if ($calendar->user_id === $user->id) {
            return 'owner';
        }
        // Shared or not, only for people still in the calendar's organization, and not suspended there.
        if (! $calendar->organization?->hasActiveMember($user)) {
            return null;
        }
        if ($calendar->organization_id !== $user->current_organization_id && ! $calendar->members()->whereKey($user->id)->exists()) {
            return null;
        }
        $member = $calendar->members()->whereKey($user->id)->value('role');
        $orgAccess = $user->organizations()->whereKey($calendar->organization_id)->exists() ? $calendar->org_access : null;

        return self::strongest($member === 'org' ? null : $member, $orgAccess);
    }

    public static function strongest(?string ...$roles): ?string
    {
        $rank = array_flip(self::ROLES);
        $best = null;
        foreach ($roles as $role) {
            if ($role !== null && isset($rank[$role]) && ($best === null || $rank[$role] > $rank[$best])) {
                $best = $role;
            }
        }

        return $best;
    }

    public static function canEdit(User $user, Calendar $calendar): bool
    {
        return $calendar->source_url === null && in_array(self::role($user, $calendar), ['owner', 'writer'], true);
    }
}
