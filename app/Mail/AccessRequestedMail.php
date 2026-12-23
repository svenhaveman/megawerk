<?php

namespace App\Mail;

use App\Models\DriveAccessRequest;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

class AccessRequestedMail extends Mailable
{
    use Queueable;

    public function __construct(public DriveAccessRequest $request, public string $url) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: "Share request for “{$this->request->item->name}”");
    }

    public function content(): Content
    {
        return new Content(markdown: 'mail.access-requested');
    }
}
