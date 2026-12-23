<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

/** A person's mailbox in one organization: its address, messages, labels and settings. */
class Mailbox extends Model
{
    use HasUlids;

    protected $fillable = ['organization_id', 'user_id', 'address'];

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public function aliases(): HasMany
    {
        return $this->hasMany(MailAlias::class);
    }

    public function messages(): HasMany
    {
        return $this->hasMany(MailMessage::class);
    }

    public function labels(): HasMany
    {
        return $this->hasMany(MailLabel::class);
    }

    public function forwardingAddresses(): HasMany
    {
        return $this->hasMany(MailForwardingAddress::class);
    }

    public function filters(): HasMany
    {
        return $this->hasMany(MailFilter::class);
    }

    public function settings(): HasOne
    {
        return $this->hasOne(MailSetting::class);
    }
}
