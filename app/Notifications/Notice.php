<?php

namespace App\Notifications;

use App\Enums\DriveItemType;
use App\Models\DriveItem;
use Illuminate\Notifications\Notification;

/**
 * Something for the bell in the top bar: shared with you, a comment or mention, an invitation, a booking.
 * Emails about the same things go out on their own, as before.
 */
class Notice extends Notification
{
    public function __construct(
        public string $kind,
        public string $title,
        public string $url,
        public string $app,
        public ?string $body = null,
        public ?string $actor = null,
    ) {}

    /** The app a Drive item opens in, for the icon next to it. */
    public static function appFor(DriveItem $item): string
    {
        return match ($item->type) {
            DriveItemType::Document => 'docs',
            DriveItemType::Spreadsheet => 'sheets',
            DriveItemType::Presentation => 'slides',
            default => 'drive',
        };
    }

    private static function path(string $url): string
    {
        $parts = parse_url($url);
        if (! isset($parts['host'])) {
            return $url;
        }

        return ($parts['path'] ?? '/').(isset($parts['query']) ? '?'.$parts['query'] : '').(isset($parts['fragment']) ? '#'.$parts['fragment'] : '');
    }

    public function via(object $notifiable): array
    {
        return ['database'];
    }

    public function toArray(object $notifiable): array
    {
        return [
            'kind' => $this->kind,
            'title' => $this->title,
            'body' => $this->body !== null ? mb_strimwidth($this->body, 0, 200, '…') : null,
            // Kept as a path: the link opens wherever the person reads it (another host name, a custom domain).
            'url' => self::path($this->url),
            'app' => $this->app,
            'actor' => $this->actor,
        ];
    }
}
