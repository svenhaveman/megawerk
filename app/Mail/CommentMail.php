<?php

namespace App\Mail;

use App\Models\Comment;
use App\Models\DriveItem;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

class CommentMail extends Mailable
{
    use Queueable;

    public function __construct(public Comment $comment, public DriveItem $document, public string $url, public bool $mentioned) {}

    public function envelope(): Envelope
    {
        $author = $this->comment->author->name;

        return new Envelope(subject: $this->mentioned
            ? "{$author} mentioned you in “{$this->document->name}”"
            : "{$author} commented on “{$this->document->name}”");
    }

    public function content(): Content
    {
        return new Content(markdown: 'mail.comment');
    }
}
