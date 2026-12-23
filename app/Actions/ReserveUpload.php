<?php

namespace App\Actions;

use App\Enums\DriveItemType;
use App\Models\DriveItem;
use App\Models\User;
use App\Support\Storage\Quotas;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Validation\ValidationException;

/**
 * Reserve a pending file and return where the browser should PUT its bytes:
 * a pre-signed bucket URL, or a signed app route on local disks.
 */
class ReserveUpload
{
    /**
     * @param  array{name: string, size: int, mime_type?: ?string, parent_id?: ?string, attachment?: bool}  $attributes
     * @return array{0: DriveItem, 1: string}
     */
    public function __invoke(User $user, array $attributes): array
    {
        if ($refusal = Quotas::refusal($user, (int) $attributes['size'])) {
            throw ValidationException::withMessages(['size' => $refusal]);
        }

        $item = new DriveItem([
            ...$attributes,
            'mime_type' => ($attributes['mime_type'] ?? null) ?: 'application/octet-stream',
            'type' => DriveItemType::File,
            'disk' => config('drive.disk'),
            'pending' => true,
        ]);
        $item->id = $item->newUniqueId();
        // Objects are keyed by id, so renames and moves never touch storage.
        $item->path = "users/{$user->id}/{$item->id}";
        $user->driveItems()->save($item);

        return [$item, $this->uploadUrl($item)];
    }

    private function uploadUrl(DriveItem $item): string
    {
        $expires = now()->addMinutes(config('drive.upload_url_ttl'));

        if (config("filesystems.disks.{$item->disk}.driver") === 's3') {
            return Storage::disk($item->disk)->temporaryUploadUrl($item->path, $expires)['url'];
        }

        return URL::temporarySignedRoute('drive.uploads.content', $expires, ['item' => $item]);
    }
}
