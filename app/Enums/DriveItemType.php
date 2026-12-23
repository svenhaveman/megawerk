<?php

namespace App\Enums;

enum DriveItemType: string
{
    case Folder = 'folder';
    case File = 'file';
    case Document = 'document';
    case Spreadsheet = 'spreadsheet';
    case Presentation = 'presentation';

    /** Edited in MegaWerk itself, with content stored in the documents table. */
    public function isEditable(): bool
    {
        return $this === self::Document || $this === self::Spreadsheet || $this === self::Presentation;
    }

    /** The route that opens an editable item: docs.show, sheets.show or slides.show. */
    public function showRoute(): ?string
    {
        return match ($this) {
            self::Document => 'docs.show',
            self::Spreadsheet => 'sheets.show',
            self::Presentation => 'slides.show',
            default => null,
        };
    }

    public function mimeType(): ?string
    {
        return match ($this) {
            self::Document => 'application/vnd.megawerk.document',
            self::Spreadsheet => 'application/vnd.megawerk.spreadsheet',
            self::Presentation => 'application/vnd.megawerk.presentation',
            default => null,
        };
    }

    /**
     * Validation for the JSON content of an editable item.
     *
     * @return array<string, array<int, string>>
     */
    public function contentRules(): array
    {
        return match ($this) {
            self::Spreadsheet => [
                'content' => ['required', 'array'],
                'content.type' => ['required', 'in:spreadsheet'],
                'content.sheets' => ['required', 'array', 'min:1', 'max:200'],
            ],
            self::Presentation => [
                'content' => ['required', 'array'],
                'content.type' => ['required', 'in:presentation'],
                'content.slides' => ['required', 'array', 'min:1', 'max:1000'],
            ],
            default => [
                'content' => ['required', 'array'],
                'content.type' => ['required', 'in:doc'],
            ],
        };
    }
}
