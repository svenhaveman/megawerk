<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Controller;
use App\Models\Document;
use App\Models\DriveItem;
use App\Support\Drive\Preview;
use App\Support\Drive\Thumbnail;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * What the cards in Drive and on the Docs, Sheets and Slides home pages show. Only for people who may
 * open the item. The address carries the item's last change (?v=), so the browser keeps each one and
 * asks again only after a change; private, so no shared cache does.
 */
class PreviewController extends Controller
{
    private const CACHE = 'private, max-age=2592000, immutable';

    /** A small picture of an image or of a PDF's first page. */
    public function thumbnail(DriveItem $item): StreamedResponse|Response
    {
        Gate::authorize('view', $item);
        abort_if($item->isFolder() || $item->pending, 404);

        $path = Thumbnail::for($item);
        if (! $path) {
            return response('', 404, ['Cache-Control' => 'private, max-age=86400']);
        }

        return Storage::disk($item->disk)->response($path, null, [
            'Content-Type' => 'image/webp',
            'Cache-Control' => self::CACHE,
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    /** The start of a document, the first slide or the top-left of the first sheet, for the browser to draw. */
    public function preview(DriveItem $item): Response
    {
        Gate::authorize('view', $item);
        abort_unless($item->type->isEditable(), 404);

        // As stored, without decoding the JSON only to encode it again.
        $preview = Document::whereKey($item->id)->toBase()->value('preview');

        if ($preview === null) {
            // Made before previews were: cut one from the content now, once.
            $document = $item->document;
            abort_unless($document, 404);
            $preview = json_encode(Preview::of($document->content ?? []));
            Document::whereKey($item->id)->toBase()->update(['preview' => $preview]);
        }

        return response($preview, 200, ['Content-Type' => 'application/json', 'Cache-Control' => self::CACHE]);
    }
}
