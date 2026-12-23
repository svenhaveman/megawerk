<?php

namespace App\Http\Controllers\Drive;

use App\Models\DriveAccessRequest;
use App\Models\DriveItem;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * "You need access": shown instead of a bare 403 when someone signed in opens a link to a file, folder,
 * document, spreadsheet or presentation they can't open. It never names the item.
 */
class RequestAccessPage
{
    private const ROUTES = ['docs.show', 'sheets.show', 'slides.show', 'drive.folder', 'drive.items.download'];

    public static function for(Request $request): ?Response
    {
        $item = $request->route()?->parameter('item') ?? $request->route()?->parameter('folder');
        if (! $request->isMethod('GET') || $request->expectsJson() || ! $request->user() || ! $item instanceof DriveItem || ! in_array($request->route()->getName(), self::ROUTES, true)) {
            return null;
        }
        $pending = DriveAccessRequest::where('drive_item_id', $item->id)->where('user_id', $request->user()->id)->where('status', 'pending')->exists();

        return inertia('drive/request-access', [
            'itemId' => $item->id,
            'canRequest' => AccessRequestController::colleagues($request->user(), $item),
            'pending' => $pending,
        ])->toResponse($request)->setStatusCode(403);
    }
}
