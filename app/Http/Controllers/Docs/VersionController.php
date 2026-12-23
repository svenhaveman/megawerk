<?php

namespace App\Http\Controllers\Docs;

use App\Actions\CreateDocument;
use App\Http\Controllers\Controller;
use App\Models\DocumentVersion;
use App\Models\DriveItem;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/** Version history of a document or spreadsheet, for people who can edit it. */
class VersionController extends Controller
{
    public function index(DriveItem $item): JsonResponse
    {
        $this->authorizeDocument($item);

        return $this->versions($item);
    }

    public function show(DriveItem $item, DocumentVersion $version): JsonResponse
    {
        $this->authorizeVersion($item, $version);

        $previous = $item->versions()
            ->where(fn ($older) => $older->where('created_at', '<', $version->created_at)
                ->orWhere(fn ($same) => $same->where('created_at', $version->created_at)->where('id', '<', $version->id)))
            ->latest('created_at')->latest('id')
            ->first();

        return response()->json(['content' => $version->content, 'previous' => $previous?->content]);
    }

    /** Save the live document as a closed version: "Name current version", or a checkpoint before restoring. */
    public function store(Request $request, DriveItem $item): JsonResponse
    {
        $this->authorizeDocument($item);

        $request->validate([...$item->type->contentRules(), 'name' => ['nullable', 'string', 'max:200']]);

        DocumentVersion::record($item, $request->input('content'), $request->user()->id, close: true, name: $request->input('name'));

        return $this->versions($item, 201);
    }

    public function update(Request $request, DriveItem $item, DocumentVersion $version): JsonResponse
    {
        $this->authorizeVersion($item, $version);

        $name = $request->validate(['name' => ['nullable', 'string', 'max:200']])['name'] ?? null;
        // Naming a version also stops later edits from being folded into it.
        $version->update(['name' => $name, 'closed_at' => $version->closed_at ?? now()]);

        return $this->versions($item);
    }

    public function copy(Request $request, DriveItem $item, DocumentVersion $version, CreateDocument $create): JsonResponse
    {
        $this->authorizeVersion($item, $version);

        $label = $version->name ?? $version->updated_at->format('j M Y, H:i');
        $copy = $create($request->user(), "Copy of {$item->name} ({$label})", null, $version->content, $item->type);

        return response()->json(['url' => route($item->type->showRoute(), $copy)], 201);
    }

    private function versions(DriveItem $item, int $status = 200): JsonResponse
    {
        $versions = $item->versions()->latest('created_at')->latest('id')->get(['id', 'name', 'editors', 'created_at', 'updated_at']);
        $people = User::whereIn('id', $versions->pluck('editors')->flatten()->unique())->pluck('name', 'id');

        return response()->json([
            'versions' => $versions->map(fn (DocumentVersion $version, int $index) => [
                'id' => $version->id,
                'name' => $version->name,
                'saved_at' => $version->updated_at,
                'current' => $index === 0,
                'editors' => collect($version->editors)
                    ->filter(fn (int $id) => $people->has($id))
                    ->map(fn (int $id) => ['id' => $id, 'name' => $people[$id]])
                    ->values(),
            ]),
        ], $status);
    }

    private function authorizeVersion(DriveItem $item, DocumentVersion $version): void
    {
        $this->authorizeDocument($item);
        abort_unless($version->drive_item_id === $item->id, 404);
    }

    private function authorizeDocument(DriveItem $item): void
    {
        Gate::authorize('update', $item);
        abort_unless($item->type->isEditable(), 404);
    }
}
