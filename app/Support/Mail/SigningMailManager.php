<?php

namespace App\Support\Mail;

use Illuminate\Mail\MailManager;

/** Every mailer's transport, wrapped so outgoing mail is DKIM-signed. */
class SigningMailManager extends MailManager
{
    public function createSymfonyTransport(array $config)
    {
        return new DkimTransport(parent::createSymfonyTransport($config));
    }
}
