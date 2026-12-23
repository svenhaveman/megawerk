<?php

namespace App\Mcp\Tools;

use App\Enums\DriveItemType;
use App\Models\DriveItem;
use App\Support\Audit;
use App\Support\DriveAccess;
use App\Support\Mcp\Context;
use App\Support\Mcp\DocumentText;
use App\Support\Mcp\Items;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Number;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Attributes\Title;
use Laravel\Mcp\Server\Tool;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsIdempotent;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;
use Throwable;

#[Name('get_document')]
#[Title('Read a document')]
#[Description(<<<'TEXT'
    Reads one item from the user's MegaWerk by its id (from search_documents): a document as Markdown, a
    spreadsheet as one table per sheet (or CSV with format "csv"; formulas show their values), a presentation as the
    text of each slide with its speaker notes, a folder as the list of what's in it, and another Drive file as its
    text when it's a text file (otherwise only its details). Long content comes in parts of up to `max_characters`:
    when `next_offset` is set, call again with offset set to it to read on.
    TEXT)]
#[IsReadOnly]
#[IsDestructive(false)]
#[IsIdempotent]
#[IsOpenWorld(false)]
class GetDocument extends Tool
{
    /** Drive files read as text: up to this size, and of these types. */
    private const TEXT_BYTES = 2 * 1024 * 1024;

    private const TEXT_TYPES = ['application/json', 'application/xml', 'application/x-yaml', 'application/yaml', 'application/javascript', 'application/sql'];

    private const FOLDER_ITEMS = 200;

    public function schema(JsonSchema $schema): array
    {
        return [
            'id' => $schema->string()->required()->description('The item\'s id, from search_documents.'),
            'format' => $schema->string()->enum(['markdown', 'csv'])->default('markdown')
                ->description('For spreadsheets: Markdown tables (default) or CSV. Other items are always Markdown or plain text.'),
            'sheet' => $schema->string()->max(200)->description('For spreadsheets: only the sheet with this name.'),
            'offset' => $schema->integer()->min(0)->default(0)->description('Where to start, in characters: next_offset from the previous part.'),
            'max_characters' => $schema->integer()->min(1000)->max(100000)->default(40000)->description('The most characters of content to return in one part.'),
        ];
    }

    public function outputSchema(JsonSchema $schema): array
    {
        return [
            'id' => $schema->string()->required(),
            'title' => $schema->string()->required(),
            'type' => $schema->string()->enum(Items::TYPES)->required(),
            'mime_type' => $schema->string()->nullable(),
            'modified_at' => $schema->string()->format('date-time')->required(),
            'owner' => $schema->object(['name' => $schema->string()->required(), 'email' => $schema->string()->required()])->required(),
            'url' => $schema->string()->required(),
            'your_role' => $schema->string()->enum(['viewer', 'commenter', 'editor', 'owner'])->required(),
            'size' => $schema->integer()->nullable()->description('Bytes, for Drive files.'),
            'sheets' => $schema->array()->items($schema->string())->description('For spreadsheets: the sheet names.'),
            'format' => $schema->string()->enum(['markdown', 'csv', 'text', 'none'])->required()->description('What content is in; none when a file can\'t be read as text.'),
            'content' => $schema->string()->required()->description('This part of the content.'),
            'offset' => $schema->integer()->required(),
            'total_characters' => $schema->integer()->required(),
            'next_offset' => $schema->integer()->nullable()->required()->description('Pass as offset to read on; null at the end.'),
        ];
    }

    public function handle(Request $request, Context $context, DriveAccess $access): Response|ResponseFactory
    {
        $input = $request->validate([
            'id' => ['required', 'string', 'max:64'],
            'format' => ['nullable', 'in:markdown,csv'],
            'sheet' => ['nullable', 'string', 'max:200'],
            'offset' => ['nullable', 'integer', 'min:0'],
            'max_characters' => ['nullable', 'integer', 'min:1000', 'max:100000'],
        ]);

        // Not there, elsewhere, or not yours to open: the same answer, so ids reveal nothing.
        $item = preg_match('/^[0-9A-Za-z]{26}$/', $input['id'])
            ? DriveItem::visible()->where('organization_id', $context->organization->id)->with('owner:id,name,email')->find($input['id'])
            : null;
        $role = $item ? $access->roleFor($context->user, $item) : null;
        if (! $role) {
            return Response::error('There\'s no item with that id that you can open. Use search_documents to find the id.');
        }

        [$text, $format, $extra] = $this->content($item, $context, $access, $input);
        $offset = (int) ($input['offset'] ?? 0);
        $max = (int) ($input['max_characters'] ?? 40000);
        $total = mb_strlen($text);
        if ($offset > 0 && $offset >= $total) {
            return Response::error("The offset is past the end: the content is {$total} characters long.");
        }
        $part = mb_substr($text, $offset, $max);
        $next = $offset + $max < $total ? $offset + $max : null;

        Audit::record($context->organization, 'mcp.document_read', ['app' => $context->app(), 'item' => $item->id, 'name' => $item->name], $context->user);

        $data = [
            ...Items::summary($item),
            'your_role' => $role->value,
            'size' => $item->type === DriveItemType::File ? $item->size : null,
            ...$extra,
            'format' => $format,
            'content' => $part,
            'offset' => $offset,
            'total_characters' => $total,
            'next_offset' => $next,
        ];
        $header = "# {$item->name}\n\n".ucfirst($item->type->value)." · owner {$data['owner']['name']} · last changed {$data['modified_at']} · {$data['url']}\n\n---\n\n";
        $footer = $next !== null ? "\n\n---\n[Characters {$offset}–{$next} of {$total}. Call get_document with offset {$next} to read on.]" : '';

        return Response::make(Response::text($header.$part.$footer))->withStructuredContent($data);
    }

    /** @return array{0: string, 1: string, 2: array<string, mixed>} the text, its format, and fields to add */
    private function content(DriveItem $item, Context $context, DriveAccess $access, array $input): array
    {
        $content = $item->type->isEditable() ? ($item->document?->content ?? []) : [];

        return match ($item->type) {
            DriveItemType::Document => [DocumentText::document($content), 'markdown', []],
            DriveItemType::Spreadsheet => [
                DocumentText::spreadsheet($content, $input['format'] ?? 'markdown', $input['sheet'] ?? null),
                $input['format'] ?? 'markdown',
                ['sheets' => DocumentText::sheetNames($content)],
            ],
            DriveItemType::Presentation => [DocumentText::presentation($content), 'markdown', []],
            DriveItemType::Folder => [$this->folder($item, $context, $access), 'markdown', []],
            DriveItemType::File => $this->file($item),
        };
    }

    /** What's in a folder that the person can open, folders first. */
    private function folder(DriveItem $folder, Context $context, DriveAccess $access): string
    {
        $children = $folder->children()->visible()->where('organization_id', $context->organization->id)->foldersFirst()->with('owner:id,name,email')->limit(self::FOLDER_ITEMS + 1)->get();
        $lines = $children->take(self::FOLDER_ITEMS)
            ->filter(fn (DriveItem $child) => $access->roleFor($context->user, $child) !== null)
            ->map(fn (DriveItem $child) => "- {$child->name} ({$child->type->value}, id {$child->id}, changed {$child->updated_at->toDateString()})");

        return ($lines->isEmpty() ? "(empty folder)\n" : $lines->implode("\n")."\n")
            .($children->count() > self::FOLDER_ITEMS ? "\n(Only the first ".self::FOLDER_ITEMS.' items are listed. Use search_documents to find others.)' : '');
    }

    /** @return array{0: string, 1: string, 2: array<string, mixed>} */
    private function file(DriveItem $item): array
    {
        $mime = strtolower((string) $item->mime_type);
        $textual = str_starts_with($mime, 'text/') || in_array($mime, self::TEXT_TYPES, true);
        if ($textual && $item->path && $item->size <= self::TEXT_BYTES) {
            try {
                $text = (string) Storage::disk($item->disk)->get($item->path);
                if (mb_check_encoding($text, 'UTF-8')) {
                    return [$text, 'text', []];
                }
            } catch (Throwable) {
                // Described instead, below.
            }
        }

        return [
            "This file can't be read as text here ({$item->mime_type}, ".Number::fileSize((int) $item->size)."). The user can open it in MegaWerk.\n",
            'none',
            [],
        ];
    }
}
