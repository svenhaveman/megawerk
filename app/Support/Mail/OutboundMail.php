<?php

namespace App\Support\Mail;

use App\Models\MailMessage;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Attachment;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Mail\Mailables\Headers;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\Mime\Email;
use Symfony\Component\Mime\Part\DataPart;

/** A message leaving MegaWerk for someone elsewhere, through the configured mailer (SMTP or Scaleway TEM). */
class OutboundMail extends Mailable
{
    /** @param array<int, array{name?: string|null, email: string}> $recipients */
    public function __construct(public MailMessage $message, public array $recipients, public bool $automatic = false) {}

    public function envelope(): Envelope
    {
        $address = fn (array $person) => new Address($person['email'], $person['name'] ?? null);
        $external = fn (array $list) => array_values(array_filter($list, fn ($person) => in_array(strtolower($person['email']), array_map(fn ($r) => strtolower($r['email']), $this->recipients), true)));

        return new Envelope(
            from: new Address($this->message->from_email, $this->message->from_name),
            to: array_map($address, $external($this->message->to)),
            cc: array_map($address, $external($this->message->cc)),
            bcc: array_map($address, $external($this->message->bcc)),
            subject: $this->message->subject,
        );
    }

    public function headers(): Headers
    {
        return new Headers(
            messageId: trim($this->message->message_id, '<>'),
            references: $this->message->in_reply_to ? [trim($this->message->in_reply_to, '<>')] : [],
            text: [
                ...($this->message->in_reply_to ? ['In-Reply-To' => $this->message->in_reply_to] : []),
                // Vacation replies say so, so other servers don't answer them back.
                ...($this->automatic ? ['Auto-Submitted' => 'auto-replied'] : []),
            ],
        );
    }

    public function content(): Content
    {
        return new Content(htmlString: $this->message->html ?? '');
    }

    /** @return array<int, Attachment> */
    public function attachments(): array
    {
        return $this->message->attachments->where('inline', false)->map(
            fn ($file) => Attachment::fromData(fn () => Storage::disk($file->disk)->get($file->path), $file->name)->withMime($file->mime_type ?? 'application/octet-stream')
        )->values()->all();
    }

    /** Images in the body travel as inline parts the HTML points at with cid:. */
    public function build(): static
    {
        return $this->withSymfonyMessage(function (Email $email) {
            foreach ($this->message->attachments->where('inline', true) as $file) {
                $email->addPart((new DataPart(Storage::disk($file->disk)->get($file->path), $file->name, $file->mime_type ?? 'application/octet-stream'))
                    ->asInline()->setContentId($file->content_id));
            }
        });
    }
}
