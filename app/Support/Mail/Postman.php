<?php

namespace App\Support\Mail;

use App\Mail\ForwardedMail;
use App\Models\Mailbox;
use App\Models\MailContact;
use App\Models\MailDomain;
use App\Models\MailForwardingAddress;
use App\Models\MailMessage;
use App\Models\MailSetting;
use App\Models\MailTemplate;
use App\Support\Auth\Security;
use App\Support\Calendar\Invitations;
use App\Support\Groups;
use Carbon\CarbonInterface;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\Mailer\Exception\TransportExceptionInterface;
use ZBateson\MailMimeParser\Header\HeaderConsts;
use ZBateson\MailMimeParser\IMessage;
use ZBateson\MailMimeParser\MailMimeParser;

/**
 * Sends and delivers mail between mailboxes. Addresses on domains this
 * MegaWerk hosts are delivered here, whichever organization they belong to;
 * everything else leaves through the configured mailer.
 * Mail from elsewhere arrives as raw MIME from the mail server.
 */
class Postman
{
    /** How often held mail is tried when the mail service can't take it for now (2, 4, 8… minutes apart: about four hours). */
    public const SEND_ATTEMPTS = 8;

    /**
     * Send a message (or a draft being sent) from a mailbox.
     *
     * @param  array{to: array, cc?: array, bcc?: array, subject?: string|null, html?: string|null, in_reply_to?: string|null}  $data
     */
    public function send(Mailbox $from, array $data, ?MailMessage $draft = null, bool $automatic = false): MailMessage
    {
        return DB::transaction(function () use ($from, $data, $draft, $automatic) {
            $sent = $this->compose($from, $data, $draft, [MailMessage::SENT]);
            if ($automatic) {
                // Vacation replies and templates from filters: not something to follow up on.
                $sent->forceFill(['auth' => [...($sent->auth ?? []), 'automatic' => true]])->save();
            }
            $this->deliver($sent, $automatic);

            return $sent;
        });
    }

    /** Hold a message to send at a time: the end of the undo window, or a scheduled send. */
    public function schedule(Mailbox $from, array $data, ?MailMessage $draft, CarbonInterface $at): MailMessage
    {
        return $this->compose($from, $data, $draft, [MailMessage::SCHEDULED], $at);
    }

    /**
     * Send a held message now. False when it has already gone, or was cancelled.
     *
     * When the mail service can't take it for now (unreachable, or a 4xx answer), it stays held and is tried again
     * a little later; after the last attempt it counts as sent and the sender gets a bounce. The error is thrown.
     */
    public function release(MailMessage $message): bool
    {
        try {
            return $this->claimAndDeliver($message);
        } catch (TransportExceptionInterface $error) {
            $attempts = (int) MailMessage::whereKey($message->id)->value('send_attempts') + 1;
            if ($attempts >= self::SEND_ATTEMPTS) {
                report($error);

                return $this->claimAndDeliver($message, $error);
            }
            MailMessage::whereKey($message->id)->whereNotNull('scheduled_at')
                ->update(['send_attempts' => $attempts, 'scheduled_at' => now()->addMinutes(2 ** $attempts)]);

            throw $error;
        }
    }

    /** Mark a held message sent and deliver it; given up on, it goes to everyone here and bounces for the rest. */
    private function claimAndDeliver(MailMessage $message, ?TransportExceptionInterface $givenUp = null): bool
    {
        return DB::transaction(function () use ($message, $givenUp) {
            $claimed = MailMessage::whereKey($message->id)->whereNotNull('scheduled_at')
                ->update(['scheduled_at' => null, 'labels' => json_encode([MailMessage::SENT]), 'sent_at' => now()]);
            if ($claimed === 0) {
                return false;
            }
            $this->deliver($message->fresh(), false, $givenUp);

            return true;
        });
    }

    /** Undo send, or cancel a scheduled send: the message becomes a draft again. */
    public function cancel(MailMessage $message): bool
    {
        return MailMessage::whereKey($message->id)->whereNotNull('scheduled_at')
            ->update(['scheduled_at' => null, 'labels' => json_encode([MailMessage::DRAFT]), 'send_attempts' => 0]) > 0;
    }

    /** The message as it will go out, in the sender's mailbox. */
    private function compose(Mailbox $from, array $data, ?MailMessage $draft, array $labels, ?CarbonInterface $at = null): MailMessage
    {
        $html = HtmlCleaner::clean((string) ($data['html'] ?? ''));
        $people = fn (array $list) => collect($list)->map(fn ($person) => ['name' => $person['name'] ?? null, 'email' => strtolower(trim((string) $person['email']))])
            ->filter(fn ($person) => filter_var($person['email'], FILTER_VALIDATE_EMAIL))->unique('email')->values()->all();
        $inReplyTo = $data['in_reply_to'] ?? null;

        $message = $draft ?? new MailMessage;
        if ($draft) {
            RawMessages::forget($draft);
        }
        $message->forceFill(['mailbox_id' => $from->id])->fill([
            'thread_id' => $this->threadFor($from, $inReplyTo) ?? ($draft?->thread_id ?? (string) Str::ulid()),
            // A mail app's own Message-ID is kept, so its copy in Sent is recognised.
            'message_id' => $data['message_id'] ?? '<'.Str::ulid().'@'.Str::after($from->address, '@').'>',
            'in_reply_to' => $inReplyTo,
            'from_name' => $from->owner->name,
            // An alias, when sent as one (checked by the caller); the mailbox's own address otherwise.
            'from_email' => strtolower($data['from'] ?? $from->address),
            'to' => $people($data['to'] ?? []),
            'cc' => $people($data['cc'] ?? []),
            'bcc' => $people($data['bcc'] ?? []),
            'subject' => mb_substr((string) ($data['subject'] ?? ''), 0, 255),
            'snippet' => mb_substr(HtmlCleaner::text($html), 0, 200),
            'html' => $html,
            'text' => HtmlCleaner::text($html),
            'labels' => $labels,
            'read' => true,
            'sent_at' => $at ?? now(),
            'scheduled_at' => $at,
        ])->save();

        return $message;
    }

    /** Hand a sent message to its recipients: copies here, a bounce for unknown hosted addresses, the rest to the mailer. */
    private function deliver(MailMessage $sent, bool $automatic, ?TransportExceptionInterface $givenUp = null): void
    {
        $sent->load('attachments', 'mailbox.owner');
        $from = $sent->mailbox;
        $everyone = [...$sent->to, ...$sent->cc, ...$sent->bcc];
        $addresses = collect($everyone)->pluck('email')->unique();
        $hosted = Mailboxes::byAddress($addresses);
        // A group's address reaches each of its members.
        $groups = Groups::mailboxes($addresses);
        $known = fn ($address) => $hosted->has($address) || $groups->has($address);
        // An address and its alias (or a group someone's in) reach the same mailbox once.
        foreach ($hosted->values()->concat($groups->flatten(1))->unique('id') as $recipient) {
            $this->deliverCopy($sent, $recipient, $automatic);
        }

        // Addresses on our own domains that have no mailbox go nowhere; tell the sender, as a mail server would.
        $missing = $addresses->reject($known)->filter(fn ($address) => Mailboxes::hostsDomainOf($address));
        if ($missing->isNotEmpty() && ! $automatic) {
            $this->bounce($from, $sent, 'Address not found', $missing->values()->all(), 'because the address couldn’t be found. Check it for typos or unnecessary spaces.');
        }

        $external = collect($everyone)->reject(fn ($person) => $known($person['email']) || $missing->contains($person['email']))->values()->all();
        if ($external) {
            $failed = $givenUp ?? $this->post(new OutboundMail($sent, $external, $automatic));
            if ($failed && ! $automatic) {
                $this->bounce($from, $sent, 'Message not delivered', array_column($external, 'email'), $this->whyUndelivered($sent, $failed));
            }
        }
        if (! $automatic) {
            $this->remember($from, $everyone);
            // Answering a message tells the spam filter it was good mail.
            $answered = $sent->in_reply_to ? $from->messages()->where('message_id', $sent->in_reply_to)
                ->whereJsonDoesntContain('labels', MailMessage::SENT)->whereJsonDoesntContain('labels', MailMessage::SPAM)->first() : null;
            if ($answered && empty($answered->auth['trained'])) {
                SpamFilter::learn($answered, false);
            }
        }
    }

    /**
     * Why a message is spam, if it is: it claims to be from a domain we host but wasn't sent by us,
     * it failed DMARC, the mail server says so, or it looks like what this mailbox called spam before.
     * People you write to and colleagues only end up there by failing authentication.
     */
    private function spamReason(Mailbox $mailbox, MailMessage $message): ?string
    {
        $auth = $message->auth ?? [];
        $sender = strtolower($message->from_email);
        $fromDomain = substr(strrchr($sender, '@') ?: '', 1);
        if (! empty($auth['external']) && Mailboxes::hostsDomainOf($sender)
            && ($auth['dmarc'] ?? null) !== 'pass' && ! (($auth['dkim'] ?? null) === 'pass' && ($auth['dkim_domain'] ?? null) === $fromDomain)) {
            return 'spoofed';
        }
        // A domain whose policy is "none" only asks to hear about failures, not to have them stopped.
        if (($auth['dmarc'] ?? null) === 'fail' && ($auth['dmarc_policy'] ?? 'reject') !== 'none') {
            return 'dmarc';
        }
        if (! empty($auth['server_spam'])) {
            return 'server';
        }
        $known = MailContact::where('mailbox_id', $mailbox->id)->where('email', $sender)->exists()
            || Mailboxes::isColleague($mailbox, $sender);

        return ! $known && SpamFilter::isSpam($mailbox, $message) ? 'learned' : null;
    }

    /** Everyone you write to becomes one of your "other contacts", ranked by how often you write. */
    private function remember(Mailbox $from, array $people): void
    {
        foreach (collect($people)->unique('email')->reject(fn ($person) => $person['email'] === $from->address) as $person) {
            $contact = MailContact::firstOrNew(['mailbox_id' => $from->id, 'email' => $person['email']]);
            $contact->fill(['name' => $person['name'] ?: $contact->name, 'uses' => $contact->uses + 1, 'last_used_at' => now()])->save();
        }
    }

    /** Put a copy of a message in a mailbox: its own thread, attachments shared, the vacation responder answering. */
    public function deliverCopy(MailMessage $message, Mailbox $recipient, bool $automatic = false): MailMessage
    {
        // Sent to yourself: the one copy keeps both labels.
        if ($recipient->id === $message->mailbox_id) {
            $message->update(['labels' => array_values(array_unique([...$message->labels, MailMessage::INBOX]))]);

            return $message;
        }
        $copy = $message->replicate(['id', 'mailbox_id', 'thread_id', 'labels', 'read', 'starred', 'scheduled_at', 'snoozed_until', 'woke_at', 'raw_path', 'raw_size']);
        $copy->forceFill(['mailbox_id' => $recipient->id])->fill([
            'thread_id' => $this->threadFor($recipient, $message->in_reply_to) ?? (string) Str::ulid(),
            'labels' => [MailMessage::INBOX],
            'read' => false,
            'starred' => false,
            // Bcc stays with the sender.
            'bcc' => [],
        ])->save();
        foreach ($message->attachments as $attachment) {
            $copy->attachments()->create($attachment->only('name', 'mime_type', 'size', 'disk', 'path', 'content_id', 'inline'));
        }
        $this->arrived($recipient, $copy, $automatic);

        return $copy;
    }

    /**
     * Mail from elsewhere, as raw MIME, for the given envelope recipients.
     * Only addresses with a mailbox here receive it.
     *
     * @param  array<int, string>  $recipients
     * @param  array{ip?: string|null, helo?: string|null, sender?: string|null}  $envelope  from the mail server, to check SPF, DKIM and DMARC here
     * @return Collection<int, MailMessage>
     */
    public function receive(string $raw, array $recipients, array $envelope = []): Collection
    {
        $parsed = (new MailMimeParser)->parse($raw, false);
        $fields = $this->fields($parsed);
        $from = ['name' => $fields['from_name'], 'email' => $fields['from_email']];
        $autoSubmitted = strtolower((string) $parsed->getHeaderValue('Auto-Submitted'));
        $automatic = $autoSubmitted !== '' && $autoSubmitted !== 'no';
        $auth = Authentication::results($parsed)
            ?? (! empty($envelope['ip']) && filter_var($envelope['ip'], FILTER_VALIDATE_IP)
                ? app(Verifier::class)->check($raw, substr((string) strrchr($from['email'], '@'), 1), $envelope['ip'], (string) ($envelope['helo'] ?? ''), (string) ($envelope['sender'] ?? ''))
                : []);
        $verdict = (string) ($parsed->getHeaderValue('X-Spam-Status') ?? $parsed->getHeaderValue('X-Spam-Flag') ?? $parsed->getHeaderValue('X-Spam') ?? '');
        if (config('megawerk.mail.trust_spam_header') && preg_match('/^\s*yes/i', $verdict)) {
            $auth['server_spam'] = true;
        }
        // Mailing lists say how to leave them (RFC 2369), and whether one click does it (RFC 8058).
        $unsubscribe = trim((string) $parsed->getHeaderValue('List-Unsubscribe'));
        if ($unsubscribe !== '') {
            preg_match_all('/<([^>]+)>/', $unsubscribe, $links);
            $auth['unsubscribe'] = [
                'mailto' => collect($links[1])->first(fn ($link) => str_starts_with(strtolower($link), 'mailto:')),
                'url' => collect($links[1])->first(fn ($link) => str_starts_with(strtolower($link), 'https://')),
                'one_click' => stripos((string) $parsed->getHeaderValue('List-Unsubscribe-Post'), 'List-Unsubscribe=One-Click') !== false,
            ];
        }
        // For inbox categories: a discussion list people post to, and bulk mail.
        if (trim((string) $parsed->getHeaderValue('List-Post')) !== '' && ! preg_match('/^\s*NO\b/i', (string) $parsed->getHeaderValue('List-Post'))) {
            $auth['list_post'] = true;
        }
        if (preg_match('/^\s*(bulk|list|junk)\b/i', (string) $parsed->getHeaderValue('Precedence'))) {
            $auth['bulk'] = true;
        }
        // Mailboxes this message was forwarded by already: it mustn't go round again.
        $loop = collect($parsed->getAllHeadersByName('X-Loop'))->map(fn ($header) => strtolower(trim($header->getRawValue())))->filter()->values()->all();
        if ($loop) {
            $auth['forwarded_by'] = $loop;
        }

        $mailboxes = Mailboxes::byAddress($recipients)->values()->concat(Groups::mailboxes($recipients)->flatten(1))->unique('id')->values();
        $rawPath = 'mail/received/'.Str::ulid().'.eml';

        return $mailboxes->map(function (Mailbox $mailbox) use ($raw, $rawPath, $parsed, $fields, $from, $automatic, $auth) {
            $message = new MailMessage;
            $message->forceFill(['mailbox_id' => $mailbox->id])->fill([
                ...$fields,
                'thread_id' => $this->threadFor($mailbox, $fields['in_reply_to']) ?? (string) Str::ulid(),
                'bcc' => [],
                'labels' => [MailMessage::INBOX],
                'read' => false,
                'auth' => [...$auth, 'external' => true],
            ])->save();
            RawMessages::store($message, $raw, $rawPath);
            $this->attachParts($message, $parsed);

            $this->arrived($mailbox, $message, $automatic);
            // Invitations, answers and cancellations from other calendars update this person's calendar.
            if (! $message->hasLabel(MailMessage::SPAM)) {
                foreach ($parsed->getAllPartsByMimeType('text/calendar') as $part) {
                    app(Invitations::class)->received($mailbox, (string) $part->getContent(), Authentication::verifiesSender($auth, $from['email']) ? strtolower($from['email']) : null);
                }
            }

            return $message;
        });
    }

    /**
     * A message from its MIME source, filed straight into a mailbox with the given labels: what a mail app
     * does when it saves a draft or a copy of something it sent, or copies mail in (IMAP APPEND).
     */
    public function import(Mailbox $mailbox, string $raw, array $labels, bool $read, ?CarbonInterface $date = null): MailMessage
    {
        $parsed = (new MailMimeParser)->parse($raw, false);
        $fields = $this->fields($parsed);
        $message = new MailMessage;
        $message->forceFill(['mailbox_id' => $mailbox->id])->fill([
            ...$fields,
            'thread_id' => $this->threadFor($mailbox, $fields['in_reply_to']) ?? (string) Str::ulid(),
            'labels' => array_values(array_unique($labels)),
            'read' => $read,
            'sent_at' => $date ?? $fields['sent_at'],
        ])->save();
        RawMessages::store($message, $raw);
        $this->attachParts($message, $parsed);

        return $message;
    }

    /** A message's fields from its MIME source, its HTML cleaned. */
    private function fields(IMessage $parsed): array
    {
        $address = fn ($header) => collect($header?->getAddresses() ?? [])->map(fn ($part) => ['name' => $part->getName() ?: null, 'email' => strtolower($part->getEmail())])->values()->all();
        $from = $address($parsed->getHeader(HeaderConsts::FROM))[0] ?? ['name' => null, 'email' => 'unknown@invalid'];
        $clean = HtmlCleaner::clean($parsed->getHtmlContent() ?? nl2br(e((string) $parsed->getTextContent())));
        $messageId = trim((string) $parsed->getHeaderValue(HeaderConsts::MESSAGE_ID)) ?: Str::ulid().'@received';

        return [
            'message_id' => str_starts_with($messageId, '<') ? $messageId : "<{$messageId}>",
            'in_reply_to' => $parsed->getHeaderValue(HeaderConsts::IN_REPLY_TO) ?: null,
            'from_name' => $from['name'],
            'from_email' => $from['email'],
            'to' => $address($parsed->getHeader(HeaderConsts::TO)),
            'cc' => $address($parsed->getHeader(HeaderConsts::CC)),
            'bcc' => $address($parsed->getHeader(HeaderConsts::BCC)),
            'subject' => mb_substr((string) $parsed->getHeaderValue(HeaderConsts::SUBJECT), 0, 255),
            'snippet' => mb_substr(HtmlCleaner::text($clean), 0, 200),
            'html' => $clean,
            'text' => $parsed->getTextContent() ?? HtmlCleaner::text($clean),
            'sent_at' => $parsed->getHeader(HeaderConsts::DATE)?->getDateTime() ?? now(),
        ];
    }

    /** Store a MIME message's attachments with it; images its body shows (cid:…) are inline, not listed. */
    public function attachParts(MailMessage $message, IMessage $parsed): void
    {
        // A calendar part without a file name (Outlook sends invitations so) is kept as invite.ics, for the invitation card.
        $parts = collect($parsed->getAllAttachmentParts());
        foreach ($parsed->getAllPartsByMimeType('text/calendar') as $calendar) {
            if (! $parts->contains(fn ($part) => $part === $calendar)) {
                $parts->push($calendar);
            }
        }
        foreach ($parts as $part) {
            $path = 'mail/'.$message->mailbox_id.'/'.Str::ulid();
            $content = $part->getContent() ?? '';
            Storage::disk(config('drive.disk'))->put($path, $content);
            $contentId = trim((string) $part->getContentId(), '<> ') ?: null;
            $message->attachments()->create([
                'name' => mb_substr($part->getFilename() ?: ($part->getContentType() === 'text/calendar' ? 'invite.ics' : 'attachment'), 0, 255),
                'mime_type' => $part->getContentType(),
                'size' => strlen($content),
                'disk' => config('drive.disk'),
                'path' => $path,
                'content_id' => $contentId,
                'inline' => $contentId !== null && str_contains((string) $message->html, 'cid:'.$contentId),
            ]);
        }
    }

    /**
     * A new message in a mailbox: blocked senders go to Spam, muted conversations stay out of the inbox,
     * importance is guessed, a snoozed conversation wakes up, filters sort it, the vacation responder answers.
     */
    private function arrived(Mailbox $mailbox, MailMessage $message, bool $automatic): void
    {
        $settings = MailSetting::find($mailbox->id);
        $labels = $message->labels;
        $reason = in_array(strtolower($message->from_email), $settings?->blocked ?? [], true) ? 'blocked' : $this->spamReason($mailbox, $message);
        if ($reason) {
            $labels = [...array_diff($labels, [MailMessage::INBOX]), MailMessage::SPAM];
            $message->auth = [...($message->auth ?? []), 'spam_reason' => $reason];
        }
        if ($automatic) {
            $message->auth = [...($message->auth ?? []), 'automatic' => true];
        }
        $muted = $mailbox->messages()->where('thread_id', $message->thread_id)->whereKeyNot($message->id)->labelled(MailMessage::MUTED)->exists();
        if ($muted) {
            $labels = [...array_diff($labels, [MailMessage::INBOX]), MailMessage::MUTED];
        }
        if (! $reason && Importance::guess($mailbox, $message, $automatic)) {
            $labels[] = MailMessage::IMPORTANT;
        }
        if (! empty($message->auth['external']) && ($category = Categories::classify($mailbox, $message, $automatic))) {
            $labels[] = $category;
        }
        $message->labels = array_values(array_unique($labels));
        $message->save();

        if (! $muted) {
            Snooze::wake($mailbox->id, $message->thread_id);
        }
        $filtered = Filters::apply($message);
        if (! $automatic && ! $message->hasLabel(MailMessage::TRASH) && ! $message->hasLabel(MailMessage::SPAM)) {
            $this->answerIfAway($mailbox, $message);
            $this->answerWithTemplates($mailbox, $message, $filtered['templates']);
            $this->forward($mailbox, $message, $filtered['forward'], $settings);
        }
    }

    /**
     * Forwarding: by filters, and every incoming message when automatic forwarding is on. Only to addresses
     * the mailbox has confirmed, never back to a mailbox it came through, and never spam.
     *
     * @param  array<int, string>  $byFilters
     */
    private function forward(Mailbox $mailbox, MailMessage $message, array $byFilters, ?MailSetting $settings): void
    {
        $automatic = $settings?->forward_to;
        $confirmed = MailForwardingAddress::where('mailbox_id', $mailbox->id)->whereNotNull('verified_at')->pluck('address')->all();
        $targets = array_values(array_intersect(array_unique([...$byFilters, ...($automatic ? [$automatic] : [])]), $confirmed));
        $chain = $message->auth['forwarded_by'] ?? [];
        if (! $targets || in_array($mailbox->address, $chain, true)) {
            return;
        }
        $message->load('attachments');
        foreach ($targets as $target) {
            $hosted = Mailboxes::byAddress([$target])->first();
            if ($hosted && in_array($hosted->address, $chain, true)) {
                continue;
            }
            // The organization may keep mail from being forwarded outside it.
            if ((! $hosted || $hosted->organization_id !== $mailbox->organization_id) && ! Security::get($mailbox->organization, 'external_forwarding')) {
                continue;
            }
            if ($hosted) {
                // Within MegaWerk the original arrives as it is, remembering where it has been.
                $copy = clone $message;
                $copy->auth = [...($message->auth ?? []), 'forwarded_by' => [...$chain, $mailbox->address]];
                $this->deliverCopy($copy, $hosted);
            } else {
                Mail::send(new ForwardedMail($message, $mailbox, $target));
            }
        }

        // What happens to this mailbox's own copy, for automatic forwarding.
        if ($automatic && in_array($automatic, $targets, true)) {
            match ($settings->forward_keep) {
                'read' => $message->read = true,
                'archive' => $message->labels = array_values(array_diff($message->labels, [MailMessage::INBOX])),
                'trash' => $message->labels = [...array_diff($message->labels, [MailMessage::INBOX]), MailMessage::TRASH],
                default => null,
            };
            if ($message->isDirty()) {
                $message->save();
            }
        }
    }

    /** The thread a reply belongs to in a mailbox, if it has the message being answered. */
    private function threadFor(Mailbox $mailbox, ?string $inReplyTo): ?string
    {
        return $inReplyTo ? $mailbox->messages()->where('message_id', $inReplyTo)->value('thread_id') : null;
    }

    /**
     * Hand mail to the mailer. A permanent refusal (a 5xx answer) is returned rather than thrown: the message counts
     * as sent and the sender hears why, instead of it being tried forever. Anything else is thrown, to try again.
     */
    private function post(OutboundMail $mail): ?TransportExceptionInterface
    {
        try {
            Mail::send($mail);

            return null;
        } catch (TransportExceptionInterface $error) {
            if ($error->getCode() < 500 || $error->getCode() > 599) {
                throw $error;
            }
            report($error);

            return $error;
        }
    }

    /** The mail server's own answer, and what to do when it's the sender's domain that isn't set up for sending. */
    private function whyUndelivered(MailMessage $sent, TransportExceptionInterface $error): string
    {
        $answer = preg_match('/with message "(.+)"\.?$/s', $error->getMessage(), $match) ? trim($match[1]) : trim($error->getMessage());
        $domain = Str::after($sent->from_email, '@');
        $notSetUp = TransactionalEmail::enabled() && MailDomain::where('domain', $domain)->whereNotNull('verification_token')
            ->where(fn ($query) => $query->whereNull('tem_status')->orWhere('tem_status', '!=', 'checked'))->exists();

        return match (true) {
            $notSetUp => "because sending mail from {$domain} isn’t set up yet. An administrator can finish it under Admin console → Mail domains. The mail server said: {$answer}",
            $error->getCode() >= 500 => "because the mail server refused it: {$answer}",
            default => "because the mail server couldn’t take it, after trying for several hours: {$answer}",
        };
    }

    /** A delivery failure notice, in the sender's own inbox: why the message didn't reach these addresses. */
    private function bounce(Mailbox $from, MailMessage $sent, string $subject, array $addresses, string $why): void
    {
        $notice = new MailMessage;
        $notice->forceFill(['mailbox_id' => $from->id])->fill([
            'thread_id' => $sent->thread_id,
            'message_id' => '<'.Str::ulid().'@'.Str::after($from->address, '@').'>',
            'in_reply_to' => $sent->message_id,
            'from_name' => 'Mail Delivery Subsystem',
            'from_email' => 'mailer-daemon@'.Str::after($from->address, '@'),
            'to' => [['name' => $from->owner->name, 'email' => $from->address]],
            'cc' => [],
            'bcc' => [],
            'subject' => $subject,
            'snippet' => mb_substr('Your message wasn’t delivered to '.implode(', ', $addresses).' '.$why, 0, 200),
            'html' => '<p>Your message wasn’t delivered to <b>'.e(implode(', ', $addresses)).'</b> '.e($why).'</p>',
            'text' => 'Your message wasn’t delivered to '.implode(', ', $addresses).' '.$why,
            'labels' => [MailMessage::INBOX],
            'read' => false,
            'sent_at' => now(),
        ])->save();
    }

    /**
     * Filters that send a template: a reply to the sender, at most once a day per sender and template, never to
     * the mailbox itself or to addresses that don't take replies. Sent as automatic, so other responders stay quiet.
     *
     * @param  list<string>  $templateIds
     */
    private function answerWithTemplates(Mailbox $mailbox, MailMessage $received, array $templateIds): void
    {
        $sender = strtolower($received->from_email);
        if (! $templateIds || $sender === $mailbox->address || preg_match('/(no-?reply|mailer-daemon)/', $sender)) {
            return;
        }
        foreach (MailTemplate::where('mailbox_id', $mailbox->id)->whereIn('id', $templateIds)->get() as $template) {
            if (! Cache::add("mail.template-reply.{$mailbox->id}.{$template->id}.".sha1($sender), true, now()->addDay())) {
                continue;
            }
            $this->send($mailbox, [
                'to' => [['name' => $received->from_name, 'email' => $sender]],
                'subject' => $template->subject !== '' ? $template->subject : 'Re: '.$received->subject,
                'html' => $template->html,
                'in_reply_to' => $received->message_id,
            ], automatic: true);
        }
    }

    /** The vacation responder: one reply per sender while it's on. */
    private function answerIfAway(Mailbox $mailbox, MailMessage $received): void
    {
        $settings = MailSetting::find($mailbox->id);
        $sender = strtolower($received->from_email);
        if (! $settings?->onVacation() || $sender === $mailbox->address || preg_match('/(no-?reply|mailer-daemon)/', $sender)) {
            return;
        }
        $vacation = $settings->vacation;
        // "Only people in my organization".
        if (! empty($vacation['contacts_only']) && ! Mailboxes::isColleague($mailbox, $sender)) {
            return;
        }
        $replied = $settings->vacation_replied ?? [];
        if (in_array($sender, $replied, true)) {
            return;
        }
        $settings->update(['vacation_replied' => [...$replied, $sender]]);

        $this->send($mailbox, [
            'to' => [['name' => $received->from_name, 'email' => $sender]],
            'subject' => ($vacation['subject'] ?? '') ?: 'Re: '.$received->subject,
            'html' => nl2br(e((string) ($vacation['message'] ?? ''))),
            'in_reply_to' => $received->message_id,
        ], automatic: true);
    }
}
