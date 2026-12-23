<?php

namespace App\Mail;

use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

class NewSignInMail extends Mailable
{
    use Queueable;

    public function __construct(public User $user, public string $device, public ?string $ip) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'New sign-in to your MegaWerk account');
    }

    public function content(): Content
    {
        return new Content(markdown: 'mail.new-sign-in');
    }
}
