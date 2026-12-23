<?php

namespace App\Support\Dav;

use Sabre\DAV\PropPatch;
use Sabre\DAVACL\PrincipalBackend\AbstractBackend;

/** The one principal a CalDAV session sees: the person signed in. */
class PrincipalBackend extends AbstractBackend
{
    public function __construct(private DavContext $context) {}

    public function getPrincipalsByPrefix($prefixPath): array
    {
        $principal = $this->principal();

        return $principal && trim($prefixPath, '/') === 'principals' ? [$principal] : [];
    }

    public function getPrincipalByPath($path): ?array
    {
        $principal = $this->principal();

        return $principal && trim($path, '/') === $principal['uri'] ? $principal : null;
    }

    public function updatePrincipal($path, PropPatch $propPatch): void {}

    public function searchPrincipals($prefixPath, array $searchProperties, $test = 'allof'): array
    {
        return [];
    }

    public function getGroupMemberSet($principal): array
    {
        return [];
    }

    public function getGroupMembership($principal): array
    {
        return [];
    }

    public function setGroupMemberSet($principal, array $members): void {}

    private function principal(): ?array
    {
        $mailbox = $this->context->mailbox;

        return $mailbox ? [
            'uri' => $this->context->principal(),
            '{DAV:}displayname' => $mailbox->owner->name,
            '{http://sabredav.org/ns}email-address' => $mailbox->address,
        ] : null;
    }
}
