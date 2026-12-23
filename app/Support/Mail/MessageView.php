<?php

namespace App\Support\Mail;

use App\Models\Calendar;
use App\Models\CalendarEvent;
use App\Models\MailMessage;
use App\Support\Calendar\ICalendar;
use App\Support\Meet\Meetings;
use Illuminate\Support\Facades\Storage;

/** A message as the webmail shows it. */
class MessageView
{
    /** @param bool $images whether remote images show (through the proxy) or wait until asked for */
    public static function toArray(MailMessage $message, bool $images = true): array
    {
        $message->loadMissing('attachments');
        $body = RemoteImages::proxy((string) InlineImages::forDisplay($message), $images);
        $auth = $message->auth ?? [];

        return [
            'id' => $message->id,
            'message_id' => $message->message_id,
            'from' => ['name' => $message->from_name, 'email' => $message->from_email],
            'to' => $message->to,
            'cc' => $message->cc,
            'bcc' => $message->bcc,
            'subject' => $message->subject,
            'html' => $message->html === null ? null : $body['html'],
            'images_blocked' => $body['blocked'],
            // What the mail server found (only for mail from elsewhere), and why it's in Spam.
            'auth' => empty($auth['external']) && empty($auth['spam_reason']) ? null : array_intersect_key($auth, array_flip(['spf', 'dkim', 'dkim_domain', 'dmarc', 'mailfrom', 'spam_reason'])),
            'snippet' => $message->snippet,
            'sent_at' => $message->sent_at,
            'scheduled_at' => $message->scheduled_at,
            'snoozed_until' => $message->snoozed_until,
            'in_reply_to' => $message->in_reply_to,
            'starred' => $message->starred,
            'labels' => $message->labels,
            'draft' => $message->hasLabel(MailMessage::DRAFT),
            'attachments' => $message->attachments->where('inline', false)->values()->map->only('id', 'name', 'size', 'mime_type'),
            'invitation' => self::invitation($message),
            // A mailing list's way out, for the Unsubscribe link.
            'unsubscribe' => isset($auth['unsubscribe']) && ($auth['unsubscribe']['mailto'] || $auth['unsubscribe']['url']) ? [
                'mailto' => $auth['unsubscribe']['mailto'] ? substr($auth['unsubscribe']['mailto'], 7) : null,
                'url' => $auth['unsubscribe']['url'],
                'one_click' => (bool) $auth['unsubscribe']['one_click'],
            ] : null,
        ];
    }

    /** An invitation in a message: the event it is in the reader's calendar, and their answer. */
    private static function invitation(MailMessage $message): ?array
    {
        $file = $message->attachments->first(fn ($attachment) => str_starts_with((string) $attachment->mime_type, 'text/calendar'));
        if (! $file) {
            return null;
        }
        $ics = ICalendar::parse((string) Storage::disk($file->disk)->get($file->path));
        $data = $ics['events'][0] ?? null;
        if (! $data) {
            return null;
        }
        $owner = $message->mailbox->user_id;
        $event = CalendarEvent::where('uid', $data['uid'])->whereNull('series_id')
            ->where(fn ($mine) => $mine->whereIn('calendar_id', Calendar::where('user_id', $owner)->select('id'))
                ->orWhereHas('attendees', fn ($guest) => $guest->where('user_id', $owner)))
            ->first();

        return [
            'method' => $ics['method'],
            'title' => $data['title'],
            'start' => $data['start']->toIso8601ZuluString(),
            'end' => $data['end']->toIso8601ZuluString(),
            'all_day' => $data['all_day'],
            'location' => $data['location'],
            // A video call on this MegaWerk (never a link to somewhere else dressed up as one).
            'meeting_code' => ($data['meet'] ?? null) && str_starts_with((string) $data['meet'], url('/meet/')) ? Meetings::codeFrom((string) $data['meet']) : null,
            'event_id' => $event?->id,
            'response' => $event?->attendees()->where('user_id', $owner)->where('organizer', false)->value('response'),
            'cancelled' => $ics['method'] === 'CANCEL',
        ];
    }
}
