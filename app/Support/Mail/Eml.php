<?php

namespace App\Support\Mail;

use App\Models\MailMessage;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\Email;
use Symfony\Component\Mime\Part\DataPart;

/** A message as an .eml file (RFC 822), rebuilt from what's stored: headers, the HTML and text bodies, and every part. */
class Eml
{
    public static function render(MailMessage $message): string
    {
        $message->loadMissing('attachments');
        $address = fn (array $person) => new Address($person['email'], (string) ($person['name'] ?? ''));
        $email = (new Email)
            ->from(new Address($message->from_email, (string) $message->from_name))
            ->subject((string) $message->subject)
            ->date($message->sent_at ?? $message->created_at)
            ->html($message->html ?? '')
            ->text($message->text ?? HtmlCleaner::text($message->html ?? ''));
        foreach (['to' => 'addTo', 'cc' => 'addCc', 'bcc' => 'addBcc'] as $field => $add) {
            foreach ($message->{$field} ?? [] as $person) {
                $email->{$add}($address($person));
            }
        }
        $headers = $email->getHeaders();
        $headers->addIdHeader('Message-ID', trim($message->message_id, '<>'));
        if ($message->in_reply_to) {
            $headers->addIdHeader('In-Reply-To', trim($message->in_reply_to, '<>'));
        }
        foreach ($message->attachments as $file) {
            $part = new DataPart(Storage::disk($file->disk)->get($file->path) ?? '', $file->name, $file->mime_type ?? 'application/octet-stream');
            $email->addPart($file->inline && $file->content_id ? $part->asInline()->setContentId($file->content_id) : $part);
        }

        return $email->toString();
    }
}
