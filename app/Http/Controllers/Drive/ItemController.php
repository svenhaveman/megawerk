<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Controller;
use App\Models\DriveItem;
use App\Rules\DriveFolder;
use App\Rules\DriveItemName;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ItemController extends Controller
{
    /** Types a browser may render inline; everything else is forced to download. */
    private const INLINE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain', 'video/mp4', 'video/webm', 'audio/mpeg', 'audio/ogg', 'audio/wav'];

    public function update(Request $request, DriveItem $item): RedirectResponse
    {
        // Starring is each person's own: anyone who can open it may.
        if ($request->has('starred') && ! $request->hasAny(['name', 'parent_id'])) {
            Gate::authorize('view', $item);
            $item->star($request->user(), $request->boolean('starred'));

            return back();
        }

        Gate::authorize('update', $item);
        abort_if($item->isTrashed(), 409, 'Restore the item from the trash first.');

        // Editors may rename; moving is the owner's.
        if ($request->has('parent_id')) {
            Gate::authorize('manage', $item);
        }

        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:255', new DriveItemName],
            'parent_id' => ['sometimes', 'nullable', 'string', new DriveFolder($request->user())],
        ]);

        if (isset($data['parent_id']) && $item->isFolder()) {
            $target = DriveItem::find($data['parent_id']);

            if ($target->is($item) || $item->isAncestorOf($target)) {
                throw ValidationException::withMessages(['parent_id' => 'A folder cannot be moved into itself.']);
            }
        }

        $item->update($data);

        return back();
    }

    public function destroy(DriveItem $item): RedirectResponse
    {
        Gate::authorize('delete', $item);

        $item->trash();

        return back();
    }

    public function restore(DriveItem $item): RedirectResponse
    {
        Gate::authorize('delete', $item);

        $item->restore();

        return back();
    }

    public function forceDestroy(DriveItem $item): RedirectResponse
    {
        Gate::authorize('delete', $item);

        $item->purge();

        return back();
    }

    public function emptyTrash(Request $request): RedirectResponse
    {
        $request->user()->driveItems()->inTrash()->get()->each->purge();

        return back();
    }

    public function download(Request $request, DriveItem $item): RedirectResponse|StreamedResponse
    {
        Gate::authorize('view', $item);
        abort_if($item->isFolder() || $item->pending, 404);

        $disposition = $request->boolean('inline') && in_array($item->mime_type, self::INLINE_TYPES, true) ? 'inline' : 'attachment';
        $disk = Storage::disk($item->disk);

        if (config("filesystems.disks.{$item->disk}.driver") === 's3') {
            // Let the bucket serve the bytes so downloads never pass through the app.
            return redirect($disk->temporaryUrl($item->path, now()->addMinutes(5), [
                'ResponseContentType' => $disposition === 'inline' ? $item->mime_type : 'application/octet-stream',
                'ResponseContentDisposition' => $this->contentDisposition($disposition, $item->name),
            ]));
        }

        return $disk->response($item->path, $item->name, [
            'Content-Type' => $disposition === 'inline' ? $item->mime_type : 'application/octet-stream',
            'Content-Security-Policy' => 'sandbox',
            'X-Content-Type-Options' => 'nosniff',
        ], $disposition);
    }

    private function contentDisposition(string $disposition, string $name): string
    {
        $fallback = str_replace(['%', '/', '\\', '"'], '', Str::ascii($name)) ?: 'download';

        return HeaderUtils::makeDisposition($disposition, $name, $fallback);
    }
}
