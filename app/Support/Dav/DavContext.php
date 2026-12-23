<?php

namespace App\Support\Dav;

use App\Models\Mailbox;
use App\Models\User;

/** Who is signed in to CalDAV: the mailbox an app password opened, and its owner in that organization. */
class DavContext
{
    public ?Mailbox $mailbox = null;

    public function user(): ?User
    {
        $user = $this->mailbox?->owner;

        return $user?->setRelation('currentOrganization', $this->mailbox->organization)->forceFill(['current_organization_id' => $this->mailbox->organization_id]);
    }

    public function principal(): ?string
    {
        return $this->mailbox ? 'principals/'.$this->mailbox->address : null;
    }
}
