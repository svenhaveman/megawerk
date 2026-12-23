<?php

namespace App\Actions;

use App\Enums\DriveItemType;
use App\Models\DriveItem;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/** Creates a document or spreadsheet: a Drive item plus its stored content. */
class CreateDocument
{
    public function __invoke(User $owner, string $name, ?string $parentId = null, ?array $content = null, DriveItemType $type = DriveItemType::Document): DriveItem
    {
        return DB::transaction(function () use ($owner, $name, $parentId, $content, $type) {
            $item = $owner->driveItems()->create([
                'type' => $type,
                'name' => $name,
                'mime_type' => $type->mimeType(),
                'parent_id' => $parentId,
            ]);
            $item->document()->create(['content' => $content]);

            return $item;
        });
    }
}
