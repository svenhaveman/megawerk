<?php

namespace App\Support\Mail;

use App\Models\Contact;
use App\Models\Mailbox;
use App\Models\MailContact;
use App\Models\MailMessage;

/**
 * Inbox categories: Social (networks), Forums (discussion lists), Updates (receipts, notices,
 * automatic mail) and Promotions (bulk mail and newsletters). Everything else, and anyone you know, is Primary.
 * Each category is a label on the message, so turning the tabs on later sorts what's already there.
 */
class Categories
{
    public const SOCIAL = 'CATEGORY_SOCIAL';

    public const PROMOTIONS = 'CATEGORY_PROMOTIONS';

    public const UPDATES = 'CATEGORY_UPDATES';

    public const FORUMS = 'CATEGORY_FORUMS';

    public const LABELS = ['social' => self::SOCIAL, 'promotions' => self::PROMOTIONS, 'updates' => self::UPDATES, 'forums' => self::FORUMS];

    private const SOCIAL_DOMAINS = [
        'facebookmail.com', 'facebook.com', 'linkedin.com', 'twitter.com', 'x.com', 'instagram.com', 'pinterest.com', 'tiktok.com',
        'reddit.com', 'redditmail.com', 'meetup.com', 'strava.com', 'youtube.com', 'discord.com', 'nextdoor.com', 'quora.com',
        'tumblr.com', 'snapchat.com', 'mastodon.social', 'bsky.app', 'threads.net', 'xing.com', 'goodreads.com',
    ];

    private const UPDATE_WORDS = '/\b(receipt|invoice|order|shipped|shipping|delivery|delivered|confirm(ation|ed)?|booking|reservation|ticket|statement|payment|password|security|sign[- ]?in|verification|verify|account|subscription renew|appointment|reminder)\b/i';

    /** The category for a message that just arrived, or null for Primary. */
    public static function classify(Mailbox $mailbox, MailMessage $message, bool $automatic): ?string
    {
        $sender = strtolower($message->from_email);
        $domain = substr((string) strrchr($sender, '@'), 1);
        if (self::known($mailbox, $sender)) {
            return null;
        }
        foreach (self::SOCIAL_DOMAINS as $social) {
            if ($domain === $social || str_ends_with($domain, '.'.$social)) {
                return self::SOCIAL;
            }
        }
        $auth = $message->auth ?? [];
        if (! empty($auth['list_post'])) {
            return self::FORUMS;
        }
        $noReply = (bool) preg_match('/(no-?reply|do-?not-?reply|notifications?|alerts?|mailer-daemon)@/i', $sender);
        if ($automatic || $noReply || preg_match(self::UPDATE_WORDS, (string) $message->subject)) {
            return self::UPDATES;
        }
        if (! empty($auth['unsubscribe']) || ! empty($auth['bulk'])) {
            return self::PROMOTIONS;
        }

        return null;
    }

    /** Colleagues, contacts and people you write to stay in Primary. */
    private static function known(Mailbox $mailbox, string $sender): bool
    {
        return Mailboxes::isColleague($mailbox, $sender)
            || MailContact::where('mailbox_id', $mailbox->id)->where('email', $sender)->exists()
            || ($mailbox->owner && Contact::ownedBy($mailbox->owner)->whereNull('trashed_at')->whereRaw('lower(cast(emails as text)) like ?', ['%"'.str_replace(['%', '_'], ['\\%', '\\_'], $sender).'"%'])->exists());
    }
}
