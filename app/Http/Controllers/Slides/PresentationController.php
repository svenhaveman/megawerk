<?php

namespace App\Http\Controllers\Slides;

use App\Actions\CreateDocument;
use App\Actions\ReserveUpload;
use App\Enums\DriveItemType;
use App\Http\Controllers\Controller;
use App\Models\DocumentVersion;
use App\Models\DriveItem;
use App\Models\DriveItemShare;
use App\Models\User;
use App\Rules\DriveFolder;
use App\Rules\DriveItemName;
use App\Support\DriveAccess;
use App\Support\Slides\PptxImporter;
use App\Support\Storage\Quotas;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;
use Inertia\Response;
use Throwable;

/** Slides: presentations in Drive, edited together in real time like Docs and Sheets. */
class PresentationController extends Controller
{
    private const MAX_CONTENT_BYTES = 20 * 1024 * 1024;

    private const MAX_IMPORT_BYTES = 100 * 1024 * 1024;

    /** A new presentation: one title slide in the Paper theme (as the editor's "Title slide" layout). */
    public static function blank(): array
    {
        $placeholder = fn (string $id, string $role, int $y, int $h, int $z, int $size, string $valign) => [
            'id' => $id, 'kind' => 'text', 'role' => $role, 'x' => 80, 'y' => $y, 'w' => 800, 'h' => $h, 'rot' => 0, 'z' => $z,
            'text' => ['size' => $size, 'align' => 'center', 'valign' => $valign], 'doc' => null,
        ];

        return [
            'type' => 'presentation',
            'theme' => 'paper',
            'slides' => [[
                'id' => 'slide1',
                'layout' => 'title',
                'background' => null,
                'hidden' => false,
                'transition' => 'none',
                'notes' => null,
                'elements' => [
                    $placeholder('el1', 'title', 160, 130, 1, 44, 'bottom'),
                    $placeholder('el2', 'subtitle', 300, 70, 2, 22, 'top'),
                ],
            ]],
        ];
    }

    public function index(Request $request): Response
    {
        $user = $request->user();
        $query = trim((string) $request->query('q'));

        $presentations = DriveItem::visible()
            ->where('type', DriveItemType::Presentation)
            ->where(fn ($mine) => $mine->where('user_id', $user->id)->orWhereIn('id', DriveItemShare::where('user_id', $user->id)->select('drive_item_id')))
            ->when($query !== '', fn ($items) => $items->whereRaw("lower(name) like lower(?) escape '!'", ['%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $query).'%']))
            ->with('owner:id,name')->withStarFor($user)->latest('updated_at')->limit(100)->get()
            ->map(fn (DriveItem $presentation) => [
                ...$presentation->only('id', 'name', 'starred', 'updated_at'),
                'owner_name' => $presentation->user_id === $user->id ? null : $presentation->owner->name,
            ]);

        return Inertia::render('slides/index', ['presentations' => $presentations, 'query' => $query]);
    }

    public function store(Request $request, CreateDocument $create): RedirectResponse
    {
        $data = $request->validate([
            'name' => ['nullable', 'string', 'max:255', new DriveItemName],
            'parent_id' => ['nullable', 'string', new DriveFolder($request->user())],
        ]);
        $item = $create($request->user(), $data['name'] ?? 'Untitled presentation', $data['parent_id'] ?? null, self::blank(), DriveItemType::Presentation);

        return to_route('slides.show', $item);
    }

    public function show(Request $request, DriveItem $item, DriveAccess $access): Response|RedirectResponse
    {
        $this->authorizePresentation('view', $item);
        if ($item->isTrashed()) {
            return to_route($item->user_id === $request->user()->id ? 'drive.trash' : 'slides.index');
        }

        return Inertia::render('slides/show', [
            'presentation' => [
                'id' => $item->id,
                'name' => $item->name,
                'starred' => $item->isStarredBy($request->user()),
                'content' => $item->document->content ?? self::blank(),
                'version' => $item->document->version,
                'role' => $access->roleFor($request->user(), $item),
                'owner_name' => $item->owner->name,
            ],
            'collabUrl' => config('collab.url'),
        ]);
    }

    /** Opens a PowerPoint file from Drive as a presentation next to it (once; later opens go to that presentation). */
    public function import(Request $request, DriveItem $item, CreateDocument $create, PptxImporter $importer): RedirectResponse
    {
        Gate::authorize('view', $item);
        abort_unless($item->type === DriveItemType::File && ! $item->pending && ! $item->isTrashed() && self::canImport($item->name), 404);

        $user = $request->user();
        $converted = DriveItem::visible()->where('source_id', $item->id)->where('type', DriveItemType::Presentation)->latest('id')->get()
            ->first(fn (DriveItem $presentation) => $user->can('view', $presentation));
        if ($converted) {
            return to_route('slides.show', $converted);
        }
        if ($item->size > self::MAX_IMPORT_BYTES) {
            return back()->with('notice', "“{$item->name}” is too large to open in Slides. Download it instead.");
        }

        $parentId = $item->parent_id && $user->can('update', $item->parent) ? $item->parent_id : null;
        $presentation = $create($user, pathinfo($item->name, PATHINFO_FILENAME) ?: 'Imported presentation', $parentId, self::blank(), DriveItemType::Presentation);
        $local = tempnam(sys_get_temp_dir(), 'pptx');

        try {
            file_put_contents($local, Storage::disk($item->disk)->readStream($item->path));
            $result = $importer->import($local, fn (string $name, string $bytes, string $mime) => $this->keepImage($user, $presentation, $name, $bytes, $mime));
        } catch (Throwable $exception) {
            report($exception);
            $presentation->delete();

            return back()->with('notice', "“{$item->name}” could not be read as a presentation.");
        } finally {
            @unlink($local);
        }

        $presentation->document->update(['content' => $result['content'], 'ydoc' => null, 'version' => $presentation->document->version + 1]);
        $presentation->update(['source_id' => $item->id, 'size' => strlen(json_encode($result['content']))]);
        DocumentVersion::record($presentation, $result['content'], $user->id);
        $redirect = to_route('slides.show', $presentation);

        return $result['skipped']
            ? $redirect->with('notice', $result['skipped'] === 1 ? 'One object (a table, chart or unsupported picture) couldn’t be brought over.' : "{$result['skipped']} objects (tables, charts or unsupported pictures) couldn’t be brought over.")
            : $redirect;
    }

    public static function canImport(string $name): bool
    {
        return (bool) preg_match('/\.pptx$/i', $name);
    }

    /** A picture from an imported file, kept in Drive next to the presentation like images added in the editor. */
    private function keepImage(User $user, DriveItem $presentation, string $name, string $bytes, string $mime): ?string
    {
        if (Quotas::refusal($user, strlen($bytes)) !== null) {
            return null;
        }
        $image = new DriveItem(['name' => mb_substr($name, 0, 255), 'size' => strlen($bytes), 'mime_type' => $mime, 'parent_id' => $presentation->id, 'attachment' => true, 'type' => DriveItemType::File, 'disk' => config('drive.disk'), 'pending' => false]);
        $image->id = $image->newUniqueId();
        $image->path = "users/{$user->id}/{$image->id}";
        Storage::disk($image->disk)->put($image->path, $bytes);
        $user->driveItems()->save($image);

        return route('drive.items.download', ['item' => $image, 'inline' => 1], absolute: false);
    }

    /** File → Make a copy: next to the original when that folder can be added to. */
    public function copy(Request $request, DriveItem $item, CreateDocument $create): RedirectResponse
    {
        $this->authorizePresentation('view', $item);
        $parent = $item->parent;
        $keepFolder = $parent && ! $parent->isTrashed() && Gate::allows('update', $parent);
        $copy = $create($request->user(), "Copy of {$item->name}", $keepFolder ? $parent->id : null, $item->document->content, DriveItemType::Presentation);

        return to_route('slides.show', $copy);
    }

    /** Saves over plain HTTP when no collaboration server is configured. */
    public function update(Request $request, DriveItem $item): JsonResponse
    {
        $this->authorizePresentation('update', $item);
        abort_if($item->isTrashed(), 409, 'Restore the presentation from the trash first.');
        abort_if(strlen($request->getContent()) > self::MAX_CONTENT_BYTES, 413, 'This presentation is too large to save.');
        $request->validate([...DriveItemType::Presentation->contentRules(), 'version' => ['required', 'integer']]);
        $content = $request->input('content');

        return DB::transaction(function () use ($request, $item, $content) {
            $document = $item->document()->lockForUpdate()->first();
            if ($document->version !== $request->integer('version')) {
                return response()->json(['message' => 'This presentation changed somewhere else.', 'version' => $document->version], 409);
            }
            $document->update(['content' => $content, 'ydoc' => null, 'version' => $document->version + 1]);
            $item->update(['size' => strlen(json_encode($content))]);
            DocumentVersion::record($item, $content, $request->user()->id);

            return response()->json(['version' => $document->version]);
        });
    }

    /** An image for a slide: stored in Drive next to the presentation (hidden from Drive's lists), uploaded straight to storage. */
    public function storeImage(Request $request, DriveItem $item, ReserveUpload $reserve): JsonResponse
    {
        $this->authorizePresentation('update', $item);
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

    private function authorizePresentation(string $ability, DriveItem $item): void
    {
        Gate::authorize($ability, $item);
        abort_unless($item->type === DriveItemType::Presentation, 404);
    }
}
