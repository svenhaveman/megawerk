<?php

namespace App\Mail;

use App\Models\MailForwardingAddress;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

/** "Someone wants to forward their mail to you": the owner of the address confirms first. */
class ForwardingConfirmationMail extends Mailable
{
    use Queueable;

    public function __construct(public MailForwardingAddress $forwarding, public string $url) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: config('app.name').' forwarding confirmation: receive mail from '.$this->forwarding->mailbox->address);
    }

    public function content(): Content
    {
        return new Content(markdown: 'mail.forwarding-confirmation');
    }
}
