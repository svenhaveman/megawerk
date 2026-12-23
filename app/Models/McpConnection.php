<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Laravel\Passport\Client;
use Laravel\Passport\Passport;

/**
 * An AI assistant someone connected (MCP): the app, and the organization whose documents it may read for them.
 * One per person and app; its tokens are Passport's (oauth_access_tokens for the same user and client).
 */
class McpConnection extends Model
{
    protected $fillable = ['user_id', 'organization_id', 'oauth_client_id', 'last_used_at'];

    protected function casts(): array
    {
        return ['last_used_at' => 'datetime'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class, 'oauth_client_id');
    }

    /** Signs the app out: its tokens stop working at once, and it has to ask again. */
    public function disconnect(): void
    {
        $tokens = Passport::token()->where('user_id', $this->user_id)->where('client_id', $this->oauth_client_id);
        Passport::refreshToken()->whereIn('access_token_id', (clone $tokens)->select('id'))->update(['revoked' => true]);
        $tokens->update(['revoked' => true]);
        Passport::authCode()->where('user_id', $this->user_id)->where('client_id', $this->oauth_client_id)->update(['revoked' => true]);
        $this->delete();
    }
}
