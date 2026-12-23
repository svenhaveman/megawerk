<?php

namespace App\Http\Controllers\Docs;

use App\Actions\CreateDocument;
use App\Actions\ReserveUpload;
use App\Enums\DriveItemType;
use App\Http\Controllers\Controller;
use App\Models\DocumentVersion;
use App\Models\DriveItem;
use App\Models\DriveItemShare;
use App\Rules\DriveFolder;
use App\Rules\DriveItemName;
use App\Support\DriveAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

class DocumentController extends Controller
{
    /** Largest document body accepted, in bytes of JSON. */
    private const MAX_CONTENT_BYTES = 10 * 1024 * 1024;

    /** Starter documents in resources/templates/docs, keyed by file name. */
    private const TEMPLATES = [
        'meeting-notes' => 'Meeting notes',
        'project-proposal' => 'Project proposal',
    ];

    public function index(Request $request): Response
    {
        $query = trim((string) $request->query('q'));

        $user = $request->user();

        $documents = DriveItem::visible()
            ->where('type', DriveItemType::Document)
            ->where(fn ($mine) => $mine
                ->where('user_id', $user->id)
                ->orWhereIn('id', DriveItemShare::where('user_id', $user->id)->select('drive_item_id')))
            ->when($query !== '', fn ($documents) => $documents->whereRaw(
                "lower(name) like lower(?) escape '!'",
                ['%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $query).'%'],
            ))
            ->latest('updated_at')
            ->limit(100)
            ->with('owner:id,name')
            ->withStarFor($user)->get(['id', 'user_id', 'name', 'updated_at'])
            ->map(fn (DriveItem $document) => [
                ...$document->only('id', 'name', 'starred', 'updated_at'),
                'owner_name' => $document->user_id === $user->id ? null : $document->owner->name,
            ]);

        return Inertia::render('docs/index', [
            'documents' => $documents,
            'query' => $query,
            'templates' => collect(self::TEMPLATES)->map(fn (string $name, string $key) => compact('key', 'name'))->values(),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'name' => ['nullable', 'string', 'max:255', new DriveItemName],
            'parent_id' => ['nullable', 'string', new DriveFolder($request->user())],
            'template' => ['nullable', Rule::in(array_keys(self::TEMPLATES))],
        ]);

        $template = $data['template'] ?? null;
        $content = $template ? json_decode(file_get_contents(resource_path("templates/docs/{$template}.json")), true) : null;
        $name = $data['name'] ?? ($template ? self::TEMPLATES[$template] : 'Untitled document');

        $item = (new CreateDocument)($request->user(), $name, $data['parent_id'] ?? null, $content);

        return to_route('docs.show', $item);
    }

    public function show(Request $request, DriveItem $item, DriveAccess $access): Response|RedirectResponse
    {
        $this->authorizeDocument('view', $item);

        if ($item->isTrashed()) {
            return to_route($item->user_id === $request->user()->id ? 'drive.trash' : 'docs.index');
        }

        $document = $item->document;

        return Inertia::render('docs/show', [
            'document' => [
                'id' => $item->id,
                'name' => $item->name,
                'starred' => $item->isStarredBy($request->user()),
                'parent_id' => $item->parent_id,
                'content' => $document->content,
                'version' => $document->version,
                'updated_at' => $item->updated_at,
                'role' => $access->roleFor($request->user(), $item),
                'owner_name' => $item->owner->name,
            ],
            'collabUrl' => config('collab.url'),
        ]);
    }

    public function update(Request $request, DriveItem $item): JsonResponse
    {
        $this->authorizeDocument('update', $item);
        abort_if($item->isTrashed(), 409, 'Restore the document from the trash first.');
        abort_if(strlen($request->getContent()) > self::MAX_CONTENT_BYTES, 413, 'This document is too large to save.');

        $request->validate([
            'content' => ['required', 'array'],
            'content.type' => ['required', 'in:doc'],
            'version' => ['required', 'integer'],
        ]);
        // validated() would keep only content.type and drop the body, so read the whole tree.
        $data = $request->only('content', 'version');

        return DB::transaction(function () use ($request, $item, $data) {
            $document = $item->document()->lockForUpdate()->first();

            // Saved meanwhile from another tab or device: refuse rather than overwrite.
            if ($document->version !== (int) $data['version']) {
                return response()->json(['message' => 'This document changed somewhere else.', 'version' => $document->version], 409);
            }

            // Saved without the collaboration server: its Yjs state is now stale and is rebuilt from this content.
            $document->update(['content' => $data['content'], 'ydoc' => null, 'version' => $document->version + 1]);
            $item->update(['size' => strlen(json_encode($data['content']))]);
            DocumentVersion::record($item, $data['content'], $request->user()->id);

            return response()->json(['version' => $document->version, 'saved_at' => $item->updated_at]);
        });
    }

    public function copy(Request $request, DriveItem $item): RedirectResponse
    {
        $this->authorizeDocument('view', $item);

        $parent = $item->parent;
        $keepFolder = $parent && ! $parent->isTrashed() && Gate::allows('update', $parent);
        $copy = (new CreateDocument)($request->user(), "Copy of {$item->name}", $keepFolder ? $parent->id : null, $item->document->content);

        return to_route('docs.show', $copy);
    }

    /**
     * Open a Word file from Drive in Docs: a new document next to it (once; later opens go to that one).
     * The browser converts the file (mammoth) and saves the content, with its images uploaded into the document.
     */
    public function import(Request $request, DriveItem $item, CreateDocument $create): JsonResponse
    {
        Gate::authorize('view', $item);
        abort_unless($item->type === DriveItemType::File && ! $item->pending && ! $item->isTrashed() && preg_match('/\.docx$/i', $item->name), 404);
        $user = $request->user();
        $converted = DriveItem::visible()->where('source_id', $item->id)->where('type', DriveItemType::Document)->latest('id')->get()
            ->first(fn (DriveItem $document) => $user->can('view', $document));
        if ($converted) {
            return response()->json(['existing' => true, 'url' => route('docs.show', $converted)]);
        }
        $parentId = $item->parent_id && $user->can('update', $item->parent) ? $item->parent_id : null;
        $document = $create($user, pathinfo($item->name, PATHINFO_FILENAME) ?: 'Imported document', $parentId);
        $document->update(['source_id' => $item->id]);

        return response()->json([
            'existing' => false,
            'id' => $document->id,
            'version' => $document->document->version,
            'url' => route('docs.show', $document),
            'file' => route('drive.items.download', $item),
        ], 201);
    }

    /** Reserve an upload for an image placed inside the document. */
    public function storeImage(Request $request, DriveItem $item, ReserveUpload $reserve): JsonResponse
    {
        $this->authorizeDocument('update', $item);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:255', new DriveItemName],
            'size' => ['required', 'integer', 'min:1', 'max:'.(20 * 1024 * 1024)],
            'mime_type' => ['required', 'in:image/png,image/jpeg,image/gif,image/webp'],
        ]);

        [$image, $url] = $reserve($request->user(), [...$data, 'parent_id' => $item->id, 'attachment' => true]);

        return response()->json([
            'id' => $image->id,
            'upload_url' => $url,
            'src' => route('drive.items.download', ['item' => $image, 'inline' => 1], absolute: false),
        ]);
    }

    private function authorizeDocument(string $ability, DriveItem $item): void
    {
        Gate::authorize($ability, $item);
        abort_unless($item->type === DriveItemType::Document, 404);
    }
}
