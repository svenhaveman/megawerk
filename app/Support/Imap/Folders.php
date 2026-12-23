<?php

namespace App\Support\Imap;

use App\Models\Mailbox;
use App\Models\MailLabel;
use App\Models\MailMessage;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Labels as IMAP folders, for mail apps: Inbox, the
 * system folders (with their special-use flags), and a folder per label.
 * A message in several labels is in several folders. Putting a message in
 * a folder adds its label; taking it out (expunging) removes it.
 */
class Folders
{
    /** name => [special-use flag, kind] */
    public const SYSTEM = [
        'INBOX' => [null, 'inbox'],
        'Starred' => ['\\Flagged', 'starred'],
        'Important' => ['\\Important', 'important'],
        'Sent' => ['\\Sent', 'sent'],
        'Drafts' => ['\\Drafts', 'drafts'],
        'All Mail' => ['\\All', 'all'],
        'Spam' => ['\\Junk', 'spam'],
        'Trash' => ['\\Trash', 'trash'],
    ];

    public function __construct(private Mailbox $mailbox) {}

    /** @return array<string, array{flag: string|null, kind: string, label: string|null}> every folder, by name */
    public function all(): array
    {
        $folders = [];
        foreach (self::SYSTEM as $name => [$flag, $kind]) {
            $folders[$name] = ['flag' => $flag, 'kind' => $kind, 'label' => null];
        }
        foreach ($this->mailbox->labels()->orderBy('name')->get() as $label) {
            $name = isset($folders[$label->name]) || strcasecmp($label->name, 'INBOX') === 0 ? $label->name.' (label)' : $label->name;
            $folders[$name] = ['flag' => null, 'kind' => 'label', 'label' => $label->id];
        }

        return $folders;
    }

    /** @return array{flag: string|null, kind: string, label: string|null}|null */
    public function find(string $name): ?array
    {
        $all = $this->all();
        if (strcasecmp($name, 'INBOX') === 0) {
            return $all['INBOX'];
        }

        return $all[$name] ?? null;
    }

    public static function canonical(string $name): string
    {
        return strcasecmp($name, 'INBOX') === 0 ? 'INBOX' : $name;
    }

    /** @return Builder<MailMessage> the messages in a folder */
    public function messages(array $folder): Builder
    {
        $query = MailMessage::where('mailbox_id', $this->mailbox->id)->whereJsonDoesntContain('labels', MailMessage::SCHEDULED);
        $visible = fn ($query) => $query->whereJsonDoesntContain('labels', MailMessage::TRASH)->whereJsonDoesntContain('labels', MailMessage::SPAM);

        return match ($folder['kind']) {
            'inbox' => $query->whereJsonContains('labels', MailMessage::INBOX),
            'starred' => $visible($query->where('starred', true)),
            'important' => $visible($query->whereJsonContains('labels', MailMessage::IMPORTANT)),
            'sent' => $query->whereJsonContains('labels', MailMessage::SENT)->whereJsonDoesntContain('labels', MailMessage::TRASH),
            'drafts' => $query->whereJsonContains('labels', MailMessage::DRAFT),
            'all' => $visible($query),
            'spam' => $query->whereJsonContains('labels', MailMessage::SPAM),
            'trash' => $query->whereJsonContains('labels', MailMessage::TRASH),
            'label' => $visible($query->whereJsonContains('labels', $folder['label'])),
        };
    }

    /**
     * Bring a folder's UIDs up to date: messages that left it lose theirs, new ones get the next ones, in
     * the order they arrived. Returns the folder's state and its UIDs in order (sequence numbers are positions).
     *
     * @return array{uidvalidity: int, uidnext: int, uids: array<int, int>, messages: array<int, string>}
     */
    public function sync(string $name, array $folder): array
    {
        return DB::transaction(function () use ($name, $folder) {
            $state = DB::table('mail_imap_folders')->where('mailbox_id', $this->mailbox->id)->where('name', $name)->lockForUpdate()->first();
            if (! $state) {
                DB::table('mail_imap_folders')->insert(['mailbox_id' => $this->mailbox->id, 'name' => $name, 'uidvalidity' => (int) (microtime(true) * 10) % 4_000_000_000, 'uidnext' => 1]);
                $state = DB::table('mail_imap_folders')->where('mailbox_id', $this->mailbox->id)->where('name', $name)->lockForUpdate()->first();
            }
            $inFolder = $this->messages($folder)->orderBy('sent_at')->orderBy('id')->pluck('id')->all();
            $rows = DB::table('mail_imap_uids')->where('mailbox_id', $this->mailbox->id)->where('folder', $name);
            $known = (clone $rows)->pluck('uid', 'mail_message_id')->all();

            $gone = array_diff(array_keys($known), $inFolder);
            if ($gone) {
                (clone $rows)->whereIn('mail_message_id', $gone)->delete();
            }
            $next = (int) $state->uidnext;
            $new = [];
            foreach ($inFolder as $id) {
                if (! isset($known[$id])) {
                    $new[] = ['mailbox_id' => $this->mailbox->id, 'folder' => $name, 'uid' => $next++, 'mail_message_id' => $id, 'deleted' => false, 'answered' => false];
                }
            }
            foreach (array_chunk($new, 500) as $chunk) {
                DB::table('mail_imap_uids')->insert($chunk);
            }
            if ($next !== (int) $state->uidnext) {
                DB::table('mail_imap_folders')->where('mailbox_id', $this->mailbox->id)->where('name', $name)->update(['uidnext' => $next]);
            }
            $ordered = (clone $rows)->orderBy('uid')->get(['uid', 'mail_message_id']);

            return [
                'uidvalidity' => (int) $state->uidvalidity,
                'uidnext' => $next,
                'uids' => $ordered->pluck('uid')->map(fn ($uid) => (int) $uid)->all(),
                'messages' => $ordered->pluck('mail_message_id')->all(),
            ];
        });
    }

    /** Put messages in a folder: what COPY, MOVE and APPEND do. */
    public function add(array $folder, iterable $messages): void
    {
        foreach ($messages as $message) {
            $labels = $message->labels;
            match ($folder['kind']) {
                'inbox' => $labels = [...array_diff($labels, [MailMessage::TRASH, MailMessage::SPAM]), MailMessage::INBOX],
                'starred' => $message->starred = true,
                'important' => $labels[] = MailMessage::IMPORTANT,
                'label' => $labels = [...array_diff($labels, [MailMessage::TRASH, MailMessage::SPAM]), $folder['label']],
                'trash' => $labels = [...array_diff($labels, [MailMessage::INBOX, MailMessage::SPAM]), MailMessage::TRASH],
                'spam' => $labels = [...array_diff($labels, [MailMessage::INBOX, MailMessage::TRASH]), MailMessage::SPAM],
                // Out of Trash or Spam and back among the rest (archived).
                'all' => $labels = array_diff($labels, [MailMessage::TRASH, MailMessage::SPAM]),
                default => null,
            };
            $message->labels = array_values(array_unique($labels));
            $message->save();
        }
    }

    /** Take messages out of a folder: what EXPUNGE does. Out of Trash, Spam or Drafts means gone for good; out of All Mail, into Trash. */
    public function remove(array $folder, iterable $messages): void
    {
        foreach ($messages as $message) {
            $labels = $message->labels;
            switch ($folder['kind']) {
                case 'trash':
                case 'spam':
                case 'drafts':
                    $message->load('attachments')->purge();

                    continue 2;
                case 'all':
                    $labels = [...array_diff($labels, [MailMessage::INBOX]), MailMessage::TRASH];
                    break;
                case 'starred':
                    $message->starred = false;
                    break;
                default:
                    $remove = ['inbox' => MailMessage::INBOX, 'important' => MailMessage::IMPORTANT, 'sent' => MailMessage::SENT, 'label' => $folder['label']][$folder['kind']] ?? null;
                    $labels = array_diff($labels, [$remove]);
            }
            $message->labels = array_values($labels);
            $message->save();
        }
    }

    public function createLabel(string $name): MailLabel
    {
        return $this->mailbox->labels()->firstOrCreate(['name' => mb_substr($name, 0, 100)]);
    }
}
