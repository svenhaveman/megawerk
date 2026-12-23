<?php

namespace App\Support\Meet;

use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Throwable;

/**
 * Talking to the LiveKit media server: join tokens for browsers, its room API for hosts' actions,
 * and checking that webhooks really come from it. Both sides share the API key and secret.
 */
class LiveKit
{
    /** A join token works this long; once in, the media server renews it. Someone removed can't come back with an old one. */
    private const JOIN_MINUTES = 10;

    /** How long after that it still proves who someone is, to move between breakout rooms. */
    private const HOLDER_HOURS = 6;

    public static function configured(): bool
    {
        return (bool) (config('megawerk.meet.url') && config('megawerk.meet.key') && config('megawerk.meet.secret'));
    }

    /** Where browsers connect. */
    public static function url(): string
    {
        return (string) config('megawerk.meet.url');
    }

    /**
     * A join token: who someone is in the room, what they may do, valid for a few hours.
     *
     * @param  array<string, mixed>  $metadata
     */
    public static function token(string $room, string $identity, string $name, array $metadata = []): string
    {
        return self::sign([
            'sub' => $identity,
            'name' => $name,
            'metadata' => json_encode($metadata),
            'video' => [
                'room' => $room,
                'roomJoin' => true,
                'canPublish' => true,
                'canSubscribe' => true,
                'canPublishData' => true,
                // No canUpdateOwnMetadata: who's a host lives in the metadata, so only MegaWerk may change it
                // (raised hands go through MegaWerk too).
            ],
        ], self::JOIN_MINUTES * 60);
    }

    /**
     * Call the room service (Twirp over HTTP): list, mute and remove participants, end the room.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public static function rooms(string $method, array $payload): array
    {
        $room = (string) ($payload['room'] ?? '');

        return self::call('livekit.RoomService', $method, $payload, ['room' => $room, 'roomAdmin' => true, 'roomCreate' => true, 'roomList' => true]);
    }

    /**
     * Call Egress (recording): start a recording of a room, stop it.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public static function egress(string $method, array $payload): array
    {
        return self::call('livekit.Egress', $method, $payload, ['room' => (string) ($payload['room_name'] ?? ''), 'roomRecord' => true]);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @param  array<string, mixed>  $grant
     * @return array<string, mixed>
     */
    private static function call(string $service, string $method, array $payload, array $grant): array
    {
        $token = self::sign(['video' => $grant], 60);
        $response = Http::withToken($token)->acceptJson()->timeout(10)
            ->post(rtrim(self::apiUrl(), '/')."/twirp/{$service}/{$method}", (object) $payload);
        if ($response->status() === 404 && in_array($method, ['ListParticipants', 'DeleteRoom', 'StopEgress'], true)) {
            return []; // No room yet: nobody's in it.
        }
        if (! $response->successful()) {
            throw new RuntimeException("The meeting server refused {$method} ({$response->status()}).");
        }

        return (array) $response->json();
    }

    /** The room, identity and name a join token of ours was issued for, or null if it isn't one. It still says who someone in a long meeting is after it can't be used to join any more. */
    public static function holder(?string $token): ?array
    {
        if (! self::configured() || ! $token) {
            return null;
        }
        try {
            JWT::$leeway = self::HOLDER_HOURS * 3600;
            $claims = JWT::decode($token, new Key((string) config('megawerk.meet.secret'), 'HS256'));
        } catch (Throwable) {
            return null;
        } finally {
            JWT::$leeway = 0;
        }

        return ($claims->iss ?? null) === config('megawerk.meet.key') && isset($claims->sub, $claims->video->room)
            ? ['room' => (string) $claims->video->room, 'identity' => (string) $claims->sub, 'name' => (string) ($claims->name ?? $claims->sub)]
            : null;
    }

    /** A webhook's body, when its signature (a JWT carrying the body's SHA-256) is the server's; null otherwise. */
    public static function webhook(string $body, ?string $authorization): ?array
    {
        if (! self::configured() || ! $authorization) {
            return null;
        }
        try {
            $claims = JWT::decode(preg_replace('/^Bearer\s+/i', '', $authorization), new Key((string) config('megawerk.meet.secret'), 'HS256'));
        } catch (Throwable) {
            return null;
        }
        if (($claims->iss ?? null) !== config('megawerk.meet.key') || ! hash_equals((string) ($claims->sha256 ?? ''), base64_encode(hash('sha256', $body, true)))) {
            return null;
        }

        return json_decode($body, true) ?: null;
    }

    private static function apiUrl(): string
    {
        return (string) (config('megawerk.meet.api_url') ?: preg_replace(['#^ws://#', '#^wss://#'], ['http://', 'https://'], self::url()));
    }

    private static function sign(array $claims, int $seconds): string
    {
        $now = time();

        return JWT::encode([...$claims, 'iss' => config('megawerk.meet.key'), 'nbf' => $now - 5, 'exp' => $now + $seconds], (string) config('megawerk.meet.secret'), 'HS256');
    }
}
