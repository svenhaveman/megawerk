<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/** Someone in a person's address book. */
class Contact extends Model
{
    use HasUlids;

    public const FIELDS = ['prefix', 'given_name', 'middle_name', 'family_name', 'suffix', 'nickname', 'company', 'job_title', 'department', 'birthday', 'notes', 'emails', 'phones', 'addresses', 'websites', 'starred'];

    protected $fillable = [...self::FIELDS, 'photo', 'organization_id', 'user_id', 'uid', 'dav_uri', 'trashed_at'];

    protected $hidden = ['photo'];

    protected function casts(): array
    {
        return [
            'emails' => 'array',
            'phones' => 'array',
            'addresses' => 'array',
            'websites' => 'array',
            'starred' => 'boolean',
            'trashed_at' => 'datetime',
        ];
    }

    public function labels(): BelongsToMany
    {
        return $this->belongsToMany(ContactLabel::class);
    }

    /** @param Builder<self> $query */
    public function scopeOwnedBy(Builder $query, User $user): void
    {
        $query->where('organization_id', $user->current_organization_id)->where('user_id', $user->id);
    }

    public function displayName(): string
    {
        $name = trim(implode(' ', array_filter([$this->prefix, $this->given_name, $this->middle_name, $this->family_name, $this->suffix])));

        return $name !== '' ? $name : ($this->company ?: ($this->emails[0]['value'] ?? ($this->phones[0]['value'] ?? '')));
    }

    /** @return list<string> */
    public function emailAddresses(): array
    {
        return array_values(array_filter(array_map(fn ($email) => strtolower(trim((string) ($email['value'] ?? ''))), $this->emails ?? [])));
    }
}
