<?php

namespace App\Support\Mail;

use App\Models\MailMessage;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * A message's exact source, as mail apps fetch it. It must not change between fetches (IMAP clients read a
 * message's structure once and its parts later), so it's kept: the original for mail from elsewhere, and
 * rendered once for everything else. A draft's is dropped whenever the draft changes.
 */
class RawMessages
{
    public static function get(MailMessage $message): string
    {
        $disk = Storage::disk(config('drive.disk'));
        if ($message->raw_path && $disk->exists($message->raw_path)) {
            return (string) $disk->get($message->raw_path);
        }
        $raw = Eml::render($message);
        self::store($message, $raw);

        return $raw;
    }

    public static function store(MailMessage $message, string $raw, ?string $path = null): void
    {
        // Mail apps expect CRLF line ends; mail servers piping messages along often use LF.
        $raw = (string) preg_replace("/\r?\n/", "\r\n", $raw);
        $path ??= 'mail/'.$message->mailbox_id.'/raw/'.Str::ulid().'.eml';
        if (! Storage::disk(config('drive.disk'))->exists($path)) {
            Storage::disk(config('drive.disk'))->put($path, $raw);
        }
        $message->forceFill(['raw_path' => $path, 'raw_size' => strlen($raw)])->saveQuietly();
    }

    /**
     * Its source no longer matches (a draft was edited, or became the message sent). Mail apps cache a
     * message by its UID, so it also gets new UIDs: to them, the old one went and a new one came.
     */
    public static function forget(MailMessage $message): void
    {
        DB::table('mail_imap_uids')->where('mail_message_id', $message->id)->delete();
        if ($message->raw_path) {
            self::deleteUnlessShared($message->raw_path, $message->id);
            $message->forceFill(['raw_path' => null, 'raw_size' => null])->saveQuietly();
        }
    }

    public static function deleteUnlessShared(string $path, string $except): void
    {
        if (! MailMessage::where('raw_path', $path)->whereKeyNot($except)->exists()) {
            Storage::disk(config('drive.disk'))->delete($path);
        }
    }
}
