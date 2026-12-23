<?php

namespace App\Support\Mcp;

use App\Enums\DriveItemType;
use App\Models\DriveItem;

/** How the MCP tools describe a Drive item: the same fields in search results and when reading one. */
class Items
{
    public const TYPES = ['document', 'spreadsheet', 'presentation', 'file', 'folder'];

    /** @return array{id: string, title: string, type: string, mime_type: ?string, modified_at: string, owner: array{name: string, email: string}, url: string} */
    public static function summary(DriveItem $item): array
    {
        return [
            'id' => $item->id,
            'title' => $item->name,
            'type' => $item->type->value,
            'mime_type' => $item->mime_type ?? $item->type->mimeType(),
            'modified_at' => $item->updated_at->toIso8601String(),
            'owner' => ['name' => (string) $item->owner?->name, 'email' => (string) $item->owner?->email],
            'url' => self::url($item),
        ];
    }

    public static function url(DriveItem $item): string
    {
        return match ($item->type) {
            DriveItemType::Folder => route('drive.folder', $item),
            DriveItemType::Document => route('docs.show', $item),
            DriveItemType::Spreadsheet => route('sheets.show', $item),
            DriveItemType::Presentation => route('slides.show', $item),
            default => route('drive.items.download', ['item' => $item, 'inline' => 1]),
        };
    }

    /** A few words either side of the first match, as Search shows them. */
    public static function snippet(string $text, string $query): ?string
    {
        $at = mb_stripos($text, $query);
        if ($at === false) {
            return null;
        }
        $start = max(0, $at - 80);
        $length = mb_strlen($query) + 160;

        return ($start > 0 ? '…' : '').trim(mb_substr($text, $start, $length)).($start + $length < mb_strlen($text) ? '…' : '');
    }
}
