<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class MailSetting extends Model
{
    protected $primaryKey = 'mailbox_id';

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = ['mailbox_id', 'signature', 'vacation', 'vacation_replied', 'undo_seconds', 'blocked', 'ask_images', 'forward_to', 'forward_keep', 'signature_new', 'signature_reply', 'inbox_type', 'reading_pane', 'density', 'address_signatures', 'page_size', 'nudges', 'nudges_dismissed', 'categories', 'conversation_view'];

    protected function casts(): array
    {
        return ['vacation' => 'array', 'vacation_replied' => 'array', 'blocked' => 'array', 'ask_images' => 'boolean', 'address_signatures' => 'array', 'nudges' => 'boolean', 'nudges_dismissed' => 'array', 'categories' => 'array', 'conversation_view' => 'boolean'];
    }

    /** Whether the vacation responder answers right now. */
    public function onVacation(): bool
    {
        $vacation = $this->vacation ?? [];
        if (empty($vacation['enabled'])) {
            return false;
        }
        $today = now()->toDateString();

        return (empty($vacation['starts_at']) || $vacation['starts_at'] <= $today)
            && (empty($vacation['ends_at']) || $vacation['ends_at'] >= $today);
    }
}
