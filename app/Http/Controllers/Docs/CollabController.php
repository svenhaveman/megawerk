<?php

namespace App\Http\Controllers\Docs;

use App\Enums\DriveItemType;
use App\Http\Controllers\Controller;
use App\Models\DocumentVersion;
use App\Models\DriveItem;
use App\Support\CollabToken;
use App\Support\Drive\Preview;
use App\Support\DriveAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

class CollabController extends Controller
{
    /** Called by the editor before it connects to the collaboration server. */
    public function token(Request $request, DriveItem $item, DriveAccess $access): JsonResponse
    {
        Gate::authorize('view', $item);
        abort_unless($item->type->isEditable() && config('collab.url'), 404);
        abort_if($item->isTrashed(), 409, 'This is in the trash.');

        return response()->json(['token' => CollabToken::issue($request->user(), $item, $access->roleFor($request->user(), $item))]);
    }

    /** Called by the collaboration server when it loads a document into memory. */
    public function load(Request $request, DriveItem $item): JsonResponse
    {
        $this->authorizeServer($request, $item);

        $document = $item->document;

        return response()->json([
            'type' => $item->type,
            'state' => $document->ydoc,
            'content' => $document->content,
            // A spreadsheet's thumbnail without its formulas worked out: the server sends one once it has loaded it.
            'preview_stale' => $item->type === DriveItemType::Spreadsheet && ! ($document->preview['computed'] ?? false),
        ]);
    }

    /** Called by the collaboration server, debounced, while people edit. */
    public function store(Request $request, DriveItem $item): Response
    {
        $this->authorizeServer($request, $item);

        $request->validate([
            ...$item->type->contentRules(),
            'state' => ['required', 'string'],
            'user_id' => ['nullable', 'integer', 'exists:users,id'],
        ]);
        $content = $request->input('content');

        $preview = $item->type === DriveItemType::Spreadsheet ? Preview::fromSpreadsheetEditor($request->input('preview')) : null;
        $item->document->update(['ydoc' => $request->input('state'), 'content' => $content, 'version' => $item->document->version + 1, ...($preview ? ['preview' => $preview] : [])]);
        $item->update(['size' => strlen(json_encode($content))]);
        DocumentVersion::record($item, $content, $request->integer('user_id') ?: null);

        return response()->noContent();
    }

    /** Called by the collaboration server with a spreadsheet's thumbnail, once it has loaded one whose formulas weren't worked out. */
    public function preview(Request $request, DriveItem $item): Response
    {
        $this->authorizeServer($request, $item);
        abort_unless($item->type === DriveItemType::Spreadsheet, 404);

        $preview = Preview::fromSpreadsheetEditor($request->input('preview'));
        abort_unless($preview, 422);
        $item->document->update(['preview' => $preview]);

        return response()->noContent();
    }

    private function authorizeServer(Request $request, DriveItem $item): void
    {
        $secret = config('collab.secret');

        abort_unless($secret && hash_equals($secret, (string) $request->bearerToken()), 403);
        abort_unless($item->type->isEditable(), 404);
    }
}
