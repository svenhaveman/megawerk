<?php

namespace App\Models;

use App\Enums\OrganizationRole;
use App\Support\Groups;
use App\Support\Mail\Mailboxes;
use Database\Factories\OrganizationFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\DB;

class Organization extends Model
{
    /** @use HasFactory<OrganizationFactory> */
    use HasFactory;

    protected $fillable = ['name', 'storage_limit', 'security'];

    protected function casts(): array
    {
        return ['security' => 'array'];
    }

    public function members(): BelongsToMany
    {
        return $this->belongsToMany(User::class)->withPivot('role', 'storage_limit', 'suspended_at')->withTimestamps();
    }

    public function domains(): HasMany
    {
        return $this->hasMany(OrganizationDomain::class);
    }

    public function mailDomains(): HasMany
    {
        return $this->hasMany(MailDomain::class);
    }

    public function mailboxes(): HasMany
    {
        return $this->hasMany(Mailbox::class);
    }

    public function invitations(): HasMany
    {
        return $this->hasMany(Invitation::class);
    }

    /** Join as this role; someone who's already a member keeps the role they have. */
    public function addMember(User $user, OrganizationRole $role): void
    {
        if (! $this->members()->whereKey($user->id)->exists()) {
            $this->members()->attach($user->id, ['role' => $role->value]);
        }

        if (! $user->current_organization_id) {
            $user->forceFill(['current_organization_id' => $this->id])->save();
        }

        // Once the organization has mail, new members get a mailbox straight away.
        if ($this->mailDomains()->where('is_default', true)->exists()) {
            Mailboxes::in($this, $user);
        }
    }

    /**
     * Leaving: what they were given here goes with it (groups, shares, calendars, booking pages). Their mailbox stays
     * with the organization; mail apps can't sign in to it any more (AppPasswords).
     */
    public function removeMember(User $user): void
    {
        $this->members()->detach($user->id);
        Group::where('organization_id', $this->id)->whereHas('members', fn ($members) => $members->whereKey($user->id))->get()
            ->each(function (Group $group) use ($user) {
                $group->members()->detach($user->id);
                Groups::left($group, $user->id);
            });
        // Shares on this organization's items, and on older items whose owner they no longer share an organization with.
        $colleagues = DB::table('organization_user')->whereIn('organization_id', $user->organizations()->select('organizations.id'))->select('user_id');
        DriveItemShare::where('user_id', $user->id)->whereIn('drive_item_id', DriveItem::where('organization_id', $this->id)
            ->orWhere(fn ($legacy) => $legacy->whereNull('organization_id')->whereNotIn('user_id', $colleagues))->select('id'))->delete();
        DB::table('calendar_members')->where('user_id', $user->id)->whereIn('calendar_id', Calendar::where('organization_id', $this->id)->select('id'))->delete();
        BookingPage::where('organization_id', $this->id)->where('user_id', $user->id)->update(['active' => false]);
        if ($user->current_organization_id === $this->id) {
            $user->forceFill(['current_organization_id' => $user->organizations()->value('organizations.id')])->save();
        }
    }

    /** In the organization, and not suspended there. */
    public function hasActiveMember(User $user): bool
    {
        return $this->members()->whereKey($user->id)->whereNull('organization_user.suspended_at')->exists();
    }

    /** Whether an admin suspended this person here. */
    public function suspends(User $user): bool
    {
        return $this->members()->whereKey($user->id)->whereNotNull('organization_user.suspended_at')->exists();
    }

    public function roleOf(User $user): ?OrganizationRole
    {
        $role = $this->members()->whereKey($user->id)->value('role');

        return $role ? OrganizationRole::from($role) : null;
    }
}
