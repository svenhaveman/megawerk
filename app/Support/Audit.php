<?php

namespace App\Support;

use App\Models\AuditEvent;
use App\Models\Organization;
use App\Models\User;

/** Notes what happened in an organization for its audit log (Settings → Audit log). */
class Audit
{
    /** By whoever is signed in, from where the request came, unless someone else is named. */
    public static function record(Organization|int|null $organization, string $action, array $details = [], User|int|null $actor = null): void
    {
        $organizationId = $organization instanceof Organization ? $organization->id : $organization;
        if (! $organizationId) {
            return;
        }
        AuditEvent::create([
            'organization_id' => $organizationId,
            'user_id' => $actor instanceof User ? $actor->id : ($actor ?? auth()->id()),
            'action' => $action,
            'details' => $details ?: null,
            'ip' => request()->ip(),
        ]);
    }
}
