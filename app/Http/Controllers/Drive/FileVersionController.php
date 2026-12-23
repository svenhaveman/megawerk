<?php

namespace App\Http\Controllers\Drive;

use App\Actions\ReserveUpload;
use App\Enums\DriveItemType;
use App\Http\Controllers\Controller;
use App\Models\DriveActivity;
use App\Models\DriveFileVersion;
use App\Models\DriveItem;
use App\Rules\DriveItemName;
use App\Support\Storage\Quotas;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Manage versions: upload a new version of a file (it keeps its name, place,
 * sharing and links), see and download earlier ones, make one current again, or delete it.
 */
class FileVersionController extends Controller
{
    public function index(DriveItem $item): JsonResponse
    {
        $this->authorizeFile('view', $item);

        return response()->json([
            'current' => [
                ...$item->only('name', 'mime_type', 'size'),
                'uploaded_at' => $item->updated_at,
                'uploader' => $item->uploaded_by ? $item->uploader?->name : $item->owner->name,
            ],
            'versions' => $item->fileVersions()->with('uploader:id,name')->get()->map(fn (DriveFileVersion $version) => [
                ...$version->only('id', 'name', 'mime_type', 'size', 'uploaded_at'),
                'uploader' => $version->uploader?->name,
            ]),
            'can_edit' => Gate::allows('update', $item),
        ]);
    }

    /** Reserves the upload of a new version; its bytes go straight to storage, as with any upload. */
    public function store(Request $request, DriveItem $item, ReserveUpload $reserve): JsonResponse
    {
        $this->authorizeFile('update', $item);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255', new DriveItemName],
            'size' => ['required', 'integer', 'min:0', 'max:'.config('drive.max_upload_size')],
            'mime_type' => ['nullable', 'string', 'max:255'],
        ]);
        // A hidden carrier for the bytes until they're complete; the owner's storage pays for versions.
        [$upload, $url] = $reserve($item->owner, [...$data, 'parent_id' => $item->id, 'attachment' => true]);

        return response()->json(['id' => $upload->id, 'upload_url' => $url]);
    }

    /** The new bytes arrived: they become the file, and what it had becomes an earlier version. */
    public function complete(Request $request, DriveItem $item, DriveItem $upload): JsonResponse
    {
        $this->authorizeFile('update', $item);
        abort_unless($upload->pending && $upload->parent_id === $item->id && $upload->attachment, 404);
        $disk = Storage::disk($upload->disk);
        if (! $disk->exists($upload->path)) {
            throw ValidationException::withMessages(['file' => 'The upload did not reach storage.']);
        }
        $size = $disk->size($upload->path);
        $owner = $item->owner;
        if ($refusal = Quotas::uploadRefusal($owner, (int) $size)) {
            $upload->purge();

            throw ValidationException::withMessages(['size' => $refusal]);
        }

        DB::transaction(function () use ($request, $item, $upload, $size) {
            $item->fileVersions()->create([
                'user_id' => $item->uploaded_by ?? $item->user_id,
                'name' => $item->name,
                'mime_type' => $item->mime_type,
                'size' => $item->size,
                'disk' => $item->disk,
                'path' => $item->path,
                'uploaded_at' => $item->updated_at ?? now(),
            ]);
            $item->update(['disk' => $upload->disk, 'path' => $upload->path, 'size' => $size, 'mime_type' => $upload->mime_type, 'uploaded_by' => $request->user()->id]);
            // The carrier's bytes now belong to the file.
            $upload->delete();
            DriveActivity::record($item, 'new_version', ['name' => $upload->name]);
        });

        return response()->json(['size' => $size]);
    }

    public function download(DriveItem $item, DriveFileVersion $version): StreamedResponse|RedirectResponse
    {
        $this->authorizeFile('view', $item);
        abort_unless($version->drive_item_id === $item->id, 404);
        $disposition = HeaderUtils::makeDisposition('attachment', $version->name, str_replace(['%', '/', '\\', '"'], '', Str::ascii($version->name)) ?: 'download');

        if (config("filesystems.disks.{$version->disk}.driver") === 's3') {
            return redirect(Storage::disk($version->disk)->temporaryUrl($version->path, now()->addMinutes(5), [
                'ResponseContentType' => 'application/octet-stream',
                'ResponseContentDisposition' => $disposition,
            ]));
        }

        return Storage::disk($version->disk)->response($version->path, $version->name, [
            'Content-Type' => 'application/octet-stream',
            'Content-Security-Policy' => 'sandbox',
            'X-Content-Type-Options' => 'nosniff',
        ], 'attachment');
    }

    /** An earlier version becomes the file again; what the file had becomes a version in turn. */
    public function restore(Request $request, DriveItem $item, DriveFileVersion $version): JsonResponse
    {
        $this->authorizeFile('update', $item);
        abort_unless($version->drive_item_id === $item->id, 404);

        DB::transaction(function () use ($item, $version) {
            $current = $item->only('name', 'mime_type', 'size', 'disk', 'path');
            $currentAt = $item->updated_at ?? now();
            $currentBy = $item->uploaded_by ?? $item->user_id;
            $item->update([...$version->only('mime_type', 'size', 'disk', 'path'), 'uploaded_by' => $version->user_id]);
            $version->update([...$current, 'user_id' => $currentBy, 'uploaded_at' => $currentAt]);
            DriveActivity::record($item, 'version_restored', ['name' => $version->name]);
        });

        return response()->json(['ok' => true]);
    }

    public function destroy(DriveItem $item, DriveFileVersion $version): JsonResponse
    {
        $this->authorizeFile('update', $item);
        abort_unless($version->drive_item_id === $item->id, 404);
        Storage::disk($version->disk)->delete($version->path);
        $version->delete();

        return response()->json(['ok' => true]);
    }

    private function authorizeFile(string $ability, DriveItem $item): void
    {
        Gate::authorize($ability, $item);
        abort_unless($item->type === DriveItemType::File && ! $item->pending && ! $item->isTrashed(), 404);
    }
}
