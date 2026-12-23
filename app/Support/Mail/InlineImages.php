<?php

namespace App\Support\Mail;

use App\Models\MailAttachment;
use App\Models\MailMessage;

/**
 * Images in a message body point at their attachment as cid:<content-id>,
 * which is what mail clients send. Shown here, that becomes the mailbox's own
 * link to the attachment; saved from the editor, the link becomes cid: again.
 */
class InlineImages
{
    public static function forDisplay(MailMessage $message): ?string
    {
        if ($message->html === null || ! str_contains($message->html, 'cid:')) {
            return $message->html;
        }
        $links = $message->attachments->whereNotNull('content_id')->mapWithKeys(
            fn ($attachment) => ['cid:'.$attachment->content_id => route('mail.attachments.show', ['attachment' => $attachment->id, 'inline' => 1])]
        );

        return strtr($message->html, $links->all());
    }

    public static function forStorage(string $html, MailMessage $draft): string
    {
        $draft->loadMissing('attachments');
        $contentIds = $draft->attachments->whereNotNull('content_id')->pluck('content_id')->all();
        if ($contentIds === []) {
            return $html;
        }

        // A link may point at this draft's image or, when forwarding, at the
        // original's: either way it is the same content-id in this mailbox.
        return (string) preg_replace_callback(
            '#(?:https?://[^"\'\s]+)?/mail/attachments/([0-9a-z]{26})\?inline(?:=|&\#61;)1#i',
            function (array $match) use ($draft, $contentIds) {
                $contentId = MailAttachment::whereKey(strtolower($match[1]))
                    ->whereHas('message', fn ($message) => $message->where('mailbox_id', $draft->mailbox_id))
                    ->value('content_id');

                return in_array($contentId, $contentIds, true) ? 'cid:'.$contentId : $match[0];
            },
            $html,
        );
    }
}
