<?php

namespace App\Support\Dav;

use App\Support\Mail\AppPasswords;
use Sabre\DAV\Auth\Backend\AbstractBasic;
use Sabre\HTTP\RequestInterface;
use Sabre\HTTP\ResponseInterface;

/** CalDAV signs in like IMAP and SMTP: a mailbox address (or alias) and an app password. */
class AuthBackend extends AbstractBasic
{
    public function __construct(private DavContext $context, private string $client)
    {
        $this->realm = config('app.name').' Calendar';
    }

    protected function validateUserPass($username, $password): bool
    {
        $this->context->mailbox = AppPasswords::authenticate((string) $username, (string) $password, $this->client);
        if ($this->context->mailbox) {
            // The principal is named by the mailbox's own address, even when signing in with an alias.
            $this->principalPrefix = 'principals/';
        }

        return $this->context->mailbox !== null;
    }

    public function check(RequestInterface $request, ResponseInterface $response)
    {
        [$ok, $principal] = parent::check($request, $response);

        return $ok ? [true, $this->context->principal()] : [$ok, $principal];
    }
}
