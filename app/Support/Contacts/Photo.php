<?php

namespace App\Support\Contacts;

/** Contact photos: small images kept as data: URIs, checked to really be pictures. */
class Photo
{
    public const MAX_BYTES = 512 * 1024;

    private const TYPES = [IMAGETYPE_JPEG => 'image/jpeg', IMAGETYPE_PNG => 'image/png', IMAGETYPE_WEBP => 'image/webp', IMAGETYPE_GIF => 'image/gif'];

    /** A data: URI for these bytes, or null when they aren't a JPEG, PNG, WebP or GIF picture of a sensible size. */
    public static function fromBytes(string $bytes): ?string
    {
        if ($bytes === '' || strlen($bytes) > self::MAX_BYTES) {
            return null;
        }
        $info = @getimagesizefromstring($bytes);
        if (! $info || ! isset(self::TYPES[$info[2]]) || $info[0] < 1 || $info[1] < 1 || $info[0] > 4096 || $info[1] > 4096) {
            return null;
        }

        return 'data:'.self::TYPES[$info[2]].';base64,'.base64_encode($bytes);
    }

    /** A data: URI as sent by the browser, checked the same way. */
    public static function fromDataUri(string $uri): ?string
    {
        if (! preg_match('#^data:image/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$#', $uri, $match)) {
            return null;
        }
        $bytes = base64_decode($match[2], true);

        return $bytes === false ? null : self::fromBytes($bytes);
    }

    /** @return array{0: string, 1: string}|null [type, bytes] */
    public static function decode(?string $photo): ?array
    {
        if (! $photo || ! preg_match('#^data:(image/[a-z]+);base64,(.+)$#s', $photo, $match)) {
            return null;
        }

        return [$match[1], (string) base64_decode($match[2])];
    }
}
