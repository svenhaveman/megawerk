<?php

namespace App\Models;

use App\Support\Mail\RawMessages;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\Storage;

/** One copy of an email in one person's mailbox. */
class MailMessage extends Model
{
    use HasUlids;

    public const INBOX = 'INBOX';

    public const SENT = 'SENT';

    public const DRAFT = 'DRAFT';

    public const TRASH = 'TRASH';

    public const SPAM = 'SPAM';

    /** Held to send later (the undo window, or a scheduled send). */
    public const SCHEDULED = 'SCHEDULED';

    public const SNOOZED = 'SNOOZED';

    public const IMPORTANT = 'IMPORTANT';

    /** A muted conversation: new messages skip the inbox. */
    public const MUTED = 'MUTED';

    public const SYSTEM_LABELS = [self::INBOX, self::SENT, self::DRAFT, self::TRASH, self::SPAM, self::SCHEDULED, self::SNOOZED, self::IMPORTANT, self::MUTED,
        'CATEGORY_SOCIAL', 'CATEGORY_PROMOTIONS', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS'];

    protected $fillable = [
        'thread_id', 'message_id', 'in_reply_to', 'from_name', 'from_email', 'to', 'cc', 'bcc',
        'subject', 'snippet', 'html', 'text', 'labels', 'read', 'starred', 'sent_at',
        'scheduled_at', 'snoozed_until', 'woke_at', 'auth',
    ];

    protected function casts(): array
    {
        return [
            'to' => 'array',
            'cc' => 'array',
            'bcc' => 'array',
            'labels' => 'array',
            'read' => 'boolean',
            'starred' => 'boolean',
            'sent_at' => 'datetime',
            'scheduled_at' => 'datetime',
            'snoozed_until' => 'datetime',
            'woke_at' => 'datetime',
            'auth' => 'array',
        ];
    }

    public function mailbox(): BelongsTo
    {
        return $this->belongsTo(Mailbox::class);
    }

    public function attachments(): HasMany
    {
        return $this->hasMany(MailAttachment::class);
    }

    public function hasLabel(string $label): bool
    {
        return in_array($label, $this->labels ?? [], true);
    }

    /**
     * Conversations by id, or single messages by theirs (with conversation view off, a message stands for itself).
     *
     * @param  Builder<self>  $query
     * @param  array<int, string>  $ids
     */
    public function scopeInThreads(Builder $query, array $ids): void
    {
        $query->where(fn (Builder $either) => $either->whereIn('thread_id', $ids)->orWhereIn('id', $ids));
    }

    /** @param Builder<self> $query */
    public function scopeLabelled(Builder $query, string $label): void
    {
        $query->whereJsonContains('labels', $label);
    }

    /** Delete this copy for good, and stored attachments no other copy still uses. */
    public function purge(): void
    {
        foreach ($this->attachments as $attachment) {
            $shared = MailAttachment::where('path', $attachment->path)->whereKeyNot($attachment->id)->exists();
            if (! $shared) {
                Storage::disk($attachment->disk)->delete($attachment->path);
            }
        }
        if ($this->raw_path) {
            RawMessages::deleteUnlessShared($this->raw_path, $this->id);
        }
        $this->delete();
    }
}
