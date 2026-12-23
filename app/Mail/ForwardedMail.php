<?php

namespace App\Mail;

use App\Models\Mailbox;
use App\Models\MailMessage;
use App\Support\Mail\OutboundMail;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Mail\Mailables\Headers;

/**
 * A message forwarded to an address elsewhere. It's sent from the forwarding mailbox (MegaWerk may only
 * send as its own domains, or the original sender's DMARC would fail), named after the original sender,
 * with replies going to them. X-Loop stops it coming back round.
 */
class ForwardedMail extends OutboundMail
{
    public function __construct(MailMessage $message, public Mailbox $by, public string $destination)
    {
        parent::__construct($message, [['email' => $destination]]);
    }

    public function envelope(): Envelope
    {
        $sender = $this->message->from_name ?: $this->message->from_email;

        return new Envelope(
            from: new Address($this->by->address, $sender.' via '.config('app.name')),
            to: [new Address($this->destination)],
            replyTo: [new Address($this->message->from_email, $this->message->from_name)],
            subject: $this->message->subject,
        );
    }

    public function headers(): Headers
    {
        return new Headers(text: [
            'X-Forwarded-For' => $this->by->address.' '.$this->destination,
            'X-Loop' => $this->by->address,
        ]);
    }
}
