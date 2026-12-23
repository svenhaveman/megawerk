<?php

namespace App\Mcp\Tools;

use App\Models\DriveItem;
use App\Support\Audit;
use App\Support\DriveAccess;
use App\Support\Mcp\Context;
use App\Support\Mcp\Items;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\Eloquent\Builder;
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

#[Name('search_documents')]
#[Title('Search documents')]
#[Description(<<<'TEXT'
    Searches the user's MegaWerk documents (Docs), spreadsheets (Sheets), presentations (Slides) and Drive files and
    folders, by words in the title or the content. Only finds what the user owns or what was shared with them.
    Returns up to `limit` results, newest change first, each with an id, title, type, a snippet around the match,
    when it was last changed and who owns it. Use get_document with a result's id to read it. When `next_cursor`
    is set there are more results: call again with the same query and that cursor.
    TEXT)]
#[IsReadOnly]
#[IsDestructive(false)]
#[IsIdempotent]
#[IsOpenWorld(false)]
class SearchDocuments extends Tool
{
    /** At most this many items are looked at per call, so a search for something rare stays quick; the cursor goes on. */
    private const SCAN = 500;

    public function schema(JsonSchema $schema): array
    {
        return [
            'query' => $schema->string()->min(2)->max(200)->required()
                ->description('Words to look for in titles and content, for example "quarterly budget". Case doesn\'t matter.'),
            'type' => $schema->string()->enum(Items::TYPES)
                ->description('Only this kind: document (Docs), spreadsheet (Sheets), presentation (Slides), file (other Drive files) or folder.'),
            'limit' => $schema->integer()->min(1)->max(25)->default(10)->description('How many results at most (1–25).'),
            'cursor' => $schema->string()->description('next_cursor from an earlier call with the same query, for the next results.'),
        ];
    }

    public function outputSchema(JsonSchema $schema): array
    {
        return [
            'results' => $schema->array()->required()->items($schema->object([
                'id' => $schema->string()->required()->description('Pass to get_document.'),
                'title' => $schema->string()->required(),
                'type' => $schema->string()->enum(Items::TYPES)->required(),
                'mime_type' => $schema->string()->nullable(),
                'snippet' => $schema->string()->nullable()->description('Text around the first match in the content, if the match was there.'),
                'modified_at' => $schema->string()->format('date-time')->required(),
                'owner' => $schema->object(['name' => $schema->string()->required(), 'email' => $schema->string()->required()])->required(),
                'url' => $schema->string()->required()->description('Where the user opens it in MegaWerk.'),
            ])),
            'next_cursor' => $schema->string()->nullable()->required()->description('Pass as cursor for more results; null when there are no more.'),
        ];
    }

    public function handle(Request $request, Context $context, DriveAccess $access): Response|ResponseFactory
    {
        $input = $request->validate([
            'query' => ['required', 'string', 'min:2', 'max:200'],
            'type' => ['nullable', 'string', 'in:'.implode(',', Items::TYPES)],
            'limit' => ['nullable', 'integer', 'min:1', 'max:25'],
            'cursor' => ['nullable', 'string', 'max:300'],
        ], [
            'query.min' => 'The query needs at least 2 characters.',
        ]);
        $query = trim($input['query']);
        $limit = (int) ($input['limit'] ?? 10);
        $fingerprint = substr(hash('sha256', mb_strtolower($query).'|'.($input['type'] ?? '')), 0, 16);
        $after = isset($input['cursor']) ? self::decodeCursor($input['cursor'], $fingerprint) : null;
        if (isset($input['cursor']) && $after === null) {
            return Response::error('That cursor doesn\'t belong to this search (or was changed). Search again without a cursor.');
        }

        $like = '%'.mb_strtolower(str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $query)).'%';
        $candidates = DriveItem::visible()
            ->where('organization_id', $context->organization->id)
            ->when($input['type'] ?? null, fn (Builder $items, string $type) => $items->where('type', $type))
            ->where(fn (Builder $match) => $match->whereRaw("lower(name) like ? escape '!'", [$like])
                ->orWhereHas('document', fn (Builder $document) => $document->whereRaw("lower(search_text) like ? escape '!'", [$like])))
            ->when($after, fn (Builder $items) => $items->where(fn (Builder $older) => $older->where('updated_at', '<', $after['u'])
                ->orWhere(fn (Builder $same) => $same->where('updated_at', $after['u'])->where('id', '<', $after['i']))))
            ->orderByDesc('updated_at')->orderByDesc('id')
            ->with('owner:id,name,email');

        $results = [];
        $last = null;
        $more = false;
        foreach ($candidates->limit(self::SCAN)->get() as $scanned => $item) {
            if (count($results) === $limit) {
                $more = true;
                break;
            }
            $last = $item;
            // The same rule as opening it in MegaWerk, without link access: search finds what's yours or shared with you.
            if ($access->roleFor($context->user, $item, links: false) !== null) {
                $text = $item->type->isEditable() ? $item->document()->value('search_text') : null;
                $results[] = [...Items::summary($item), 'snippet' => $text ? Items::snippet($text, $query) : null];
            }
            $more = $scanned + 1 === self::SCAN;
        }
        Audit::record($context->organization, 'mcp.documents_searched', ['app' => $context->app(), 'results' => count($results)], $context->user);

        return Response::structured([
            'results' => $results,
            'next_cursor' => $more && $last ? self::encodeCursor($last, $fingerprint) : null,
        ]);
    }

    private static function encodeCursor(DriveItem $item, string $fingerprint): string
    {
        return rtrim(strtr(base64_encode(json_encode(['u' => $item->updated_at->format('Y-m-d H:i:s'), 'i' => $item->id, 'f' => $fingerprint])), '+/', '-_'), '=');
    }

    /** @return array{u: string, i: string}|null */
    private static function decodeCursor(string $cursor, string $fingerprint): ?array
    {
        $data = json_decode((string) base64_decode(strtr($cursor, '-_', '+/'), true), true);

        return is_array($data) && ($data['f'] ?? null) === $fingerprint && is_string($data['u'] ?? null) && is_string($data['i'] ?? null)
            && preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $data['u']) && preg_match('/^[0-9A-Za-z]{26}$/', $data['i'])
            ? ['u' => $data['u'], 'i' => $data['i']] : null;
    }
}
