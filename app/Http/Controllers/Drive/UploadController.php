<?php

namespace App\Http\Controllers\Drive;

use App\Actions\ReserveUpload;
use App\Enums\DriveItemType;
use App\Http\Controllers\Controller;
use App\Models\DriveItem;
use App\Rules\DriveFolder;
use App\Rules\DriveItemName;
use App\Support\Storage\Quotas;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

/**
 * Uploads go straight from the browser to object storage through a pre-signed
 * URL, so the app servers never carry file bytes:
 *
 *   1. store()    reserves a pending item and returns where to PUT the bytes (ReserveUpload)
 *   2. browser    PUTs the file to that URL
 *   3. complete() checks the object landed and makes the item visible
 */
class UploadController extends Controller
{
    public function store(Request $request, ReserveUpload $reserve): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255', new DriveItemName],
            'size' => ['required', 'integer', 'min:0', 'max:'.config('drive.max_upload_size')],
            'mime_type' => ['nullable', 'string', 'max:255'],
            'parent_id' => ['nullable', 'string', new DriveFolder($request->user())],
        ]);

        [$item, $url] = $reserve($request->user(), $data);

        return response()->json(['id' => $item->id, 'upload_url' => $url]);
    }

    /** Stand-in for the bucket's pre-signed PUT when running on a local disk. */
    public function content(Request $request, DriveItem $item): Response
    {
        abort_unless($item->pending, 409);
        // No more than was asked for: that's what the quota was checked against.
        abort_if((int) $request->header('Content-Length') > $item->size, 413);

        Storage::disk($item->disk)->writeStream($item->path, $request->getContent(true));

        return response()->noContent();
    }

    public function complete(Request $request, DriveItem $item): JsonResponse
    {
        Gate::authorize('update', $item);
        abort_unless($item->pending, 409);
        // The bytes of a file's new version are finished by FileVersionController, on the file owner's storage.
        abort_if($item->attachment && $item->parent?->type === DriveItemType::File, 404);

        $disk = Storage::disk($item->disk);

        if (! $disk->exists($item->path)) {
            throw ValidationException::withMessages(['file' => 'The upload did not reach storage.']);
        }

        $size = $disk->size($item->path);
        $user = $request->user();

        // The declared size is only a hint; enforce the limits on what actually arrived.
        if ($refusal = Quotas::uploadRefusal($user, (int) $size)) {
            $item->purge();

            throw ValidationException::withMessages(['size' => $refusal]);
        }

        $item->update(['pending' => false, 'size' => $size, 'uploaded_by' => $user->id]);

        return response()->json(['id' => $item->id]);
    }
}
