<?php

namespace App\Models;

use App\Enums\OrganizationRole;
use App\Support\Audit;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

class Invitation extends Model
{
    use HasUlids;

    protected $fillable = ['email', 'role', 'token_hash', 'expires_at', 'invited_by'];

    protected $hidden = ['token_hash'];

    protected function casts(): array
    {
        return [
            'role' => OrganizationRole::class,
            'expires_at' => 'datetime',
        ];
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    /**
     * Create an invitation and return it with the plain token, which is only
     * stored hashed.
     *
     * @return array{0: self, 1: string}
     */
    public static function issue(Organization $organization, User $inviter, string $email, OrganizationRole $role): array
    {
        $token = Str::random(48);

        $invitation = $organization->invitations()->updateOrCreate(['email' => Str::lower($email)], [
            'role' => $role,
            'invited_by' => $inviter->id,
            'token_hash' => hash('sha256', $token),
            'expires_at' => now()->addDays(config('megawerk.invitation_ttl_days')),
        ]);

        return [$invitation, $token];
    }

    public static function findByToken(string $token): ?self
    {
        return self::where('token_hash', hash('sha256', $token))->where('expires_at', '>', now())->first();
    }

    public function accept(User $user): void
    {
        $this->organization->addMember($user, $this->role);
        Audit::record($this->organization, 'member.joined', ['name' => $user->name, 'email' => $user->email, 'role' => $this->role->value], $user);
        $user->forceFill(['current_organization_id' => $this->organization_id])->save();
        $this->delete();
    }
}
