<?php

namespace App\Mail;

use App\Enums\DriveRole;
use App\Models\DriveItem;
use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

class ItemSharedMail extends Mailable
{
    use Queueable;

    public function __construct(public DriveItem $item, public User $sharer, public DriveRole $role, public string $url) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: "{$this->sharer->name} shared “{$this->item->name}” with you");
    }

    public function content(): Content
    {
        return new Content(markdown: 'mail.item-shared');
    }
}
