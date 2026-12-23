<?php

namespace App\Http\Controllers\Drive;

use App\Enums\DriveItemType;
use App\Enums\DriveRole;
use App\Http\Controllers\Controller;
use App\Models\DriveActivity;
use App\Models\DriveItem;
use App\Models\DriveItemShare;
use App\Models\User;
use App\Support\DriveAccess;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

class DriveController extends Controller
{
    public function __construct(private DriveAccess $access) {}

    public function index(Request $request): Response
    {
        return $this->render($request, 'my-drive', $this->owned($request)->whereNull('parent_id')->foldersFirst());
    }

    public function folder(Request $request, DriveItem $folder): Response|RedirectResponse
    {
        Gate::authorize('view', $folder);
        abort_unless($folder->isFolder(), 404);

        if ($folder->isTrashed()) {
            return redirect()->route($folder->user_id === $request->user()->id ? 'drive.trash' : 'drive.shared');
        }

        $user = $request->user();
        // Only show the part of the path this person can open; the folders above stay private.
        $path = $folder->ancestors()->push($folder)->filter(fn (DriveItem $crumb) => $this->access->roleFor($user, $crumb) !== null)->values();

        return $this->render($request, 'folder', DriveItem::visible()->where('parent_id', $folder->id)->foldersFirst(), [
            'folder' => [...$folder->only('id', 'name'), 'role' => $this->access->roleFor($user, $folder)],
            'breadcrumbs' => $path->map->only('id', 'name'),
            'breadcrumbRoot' => $path->first()->user_id === $user->id ? 'my-drive' : 'shared',
        ], inherited: $this->access->roleFor($user, $folder));
    }

    public function shared(Request $request): Response
    {
        $user = $request->user();

        $items = DriveItem::visible()
            ->whereIn('id', DriveItemShare::where('user_id', $user->id)->select('drive_item_id'))
            ->where('user_id', '!=', $user->id)
            ->latest('updated_at');

        return $this->render($request, 'shared', $items);
    }

    public function recent(Request $request): Response
    {
        return $this->render($request, 'recent', $this->owned($request)->where('type', '!=', DriveItemType::Folder)->latest('updated_at')->limit(100));
    }

    public function starred(Request $request): Response
    {
        // Your stars, on your own things and on things shared with you.
        $user = $request->user();
        $items = DriveItem::visible()->whereHas('starredBy', fn ($stars) => $stars->whereKey($user->id))->foldersFirst()->get()
            ->filter(fn (DriveItem $item) => $this->access->roleFor($user, $item) !== null)->pluck('id');

        return $this->render($request, 'starred', DriveItem::whereIn('id', $items)->foldersFirst());
    }

    public function trash(Request $request): Response
    {
        return $this->render($request, 'trash', DriveItem::inTrash()->where('user_id', $request->user()->id)->latest('trashed_at'));
    }

    public function search(Request $request): Response
    {
        $query = trim((string) $request->query('q'));
        $user = $request->user();

        $items = DriveItem::visible()
            ->where(fn (Builder $mine) => $mine
                ->where('user_id', $user->id)
                ->orWhereIn('id', DriveItemShare::where('user_id', $user->id)->select('drive_item_id')))
            ->whereRaw("lower(name) like lower(?) escape '!'", ['%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $query).'%'])
            ->foldersFirst()
            ->limit(200);

        return $this->render($request, 'search', $items, ['query' => $query]);
    }

    /** The details panel: what it is, where it is, who owns and changed it, who has access. */
    public function details(Request $request, DriveItem $item): JsonResponse
    {
        Gate::authorize('view', $item);
        $user = $request->user();
        $path = $item->ancestors()->filter(fn (DriveItem $crumb) => $this->access->roleFor($user, $crumb) !== null)->values();
        $inside = $item->isFolder() ? DriveItem::visible()->whereIn('id', $item->descendantIds()) : null;

        return response()->json([
            ...$item->only('id', 'name', 'type', 'mime_type', 'size', 'link_role', 'created_at', 'updated_at'),
            'starred' => $item->isStarredBy($user),
            'owner' => $item->owner->only('name', 'email'),
            'location' => $path->isEmpty() ? ($item->user_id === $user->id ? 'My Drive' : 'Shared with me') : $path->pluck('name')->implode(' / '),
            'location_id' => $path->last()?->id,
            'uploaded_by' => $item->type === DriveItemType::File ? ($item->uploader?->name ?? $item->owner->name) : null,
            'people' => $item->shares()->count(),
            'versions' => $item->type === DriveItemType::File ? $item->fileVersions()->count() : 0,
            'contents' => $inside ? ['items' => (clone $inside)->count(), 'size' => (int) (clone $inside)->sum('size')] : null,
            'role' => $this->access->roleFor($user, $item),
        ]);
    }

    /**
     * The activity panel: what happened to an item (and, for a folder, to everything in it),
     * or with nothing chosen, to everything you own or that was shared with you.
     */
    public function activity(Request $request): JsonResponse
    {
        $data = $request->validate(['item' => ['nullable', 'string'], 'before' => ['nullable', 'string']]);
        $user = $request->user();
        $activities = DriveActivity::query();
        if ($data['item'] ?? null) {
            $item = DriveItem::findOrFail($data['item']);
            Gate::authorize('view', $item);
            $activities->whereIn('drive_item_id', $item->isFolder() ? $item->descendantIds()->push($item->id) : [$item->id]);
        } else {
            $activities->whereIn('drive_item_id', DriveItem::where('user_id', $user->id)->where('attachment', false)->select('id')
                ->union(DriveItemShare::where('user_id', $user->id)->select('drive_item_id')));
        }
        if ($data['before'] ?? null) {
            $activities->where('id', '<', $data['before']);
        }
        $page = $activities->with(['actor:id,name', 'item:id,name,type,mime_type'])->latest('id')->limit(51)->get();

        return response()->json([
            'activities' => $page->take(50)->map(fn (DriveActivity $activity) => [
                ...$activity->only('id', 'action', 'details', 'created_at'),
                'actor' => $activity->actor ? ($activity->user_id === $user->id ? 'You' : $activity->actor->name) : null,
                'item' => $activity->item->only('id', 'name', 'type', 'mime_type'),
            ]),
            'more' => $page->count() > 50,
        ]);
    }

    /** @return Builder<DriveItem> */
    private function owned(Request $request): Builder
    {
        return DriveItem::visible()->where('user_id', $request->user()->id);
    }

    /** @param Builder<DriveItem> $items */
    private function render(Request $request, string $view, Builder $items, array $props = [], ?DriveRole $inherited = null): Response
    {
        $user = $request->user();

        return Inertia::render('drive/index', [
            'view' => $view,
            'folder' => null,
            'breadcrumbs' => [],
            'breadcrumbRoot' => 'my-drive',
            'query' => '',
            ...$props,
            'items' => $this->present($user, $items->with('owner:id,name')->withStarFor($user)->get(), $inherited),
            'usage' => ['used' => $user->storageUsed(), 'quota' => $user->storageQuota()],
            'maxUploadSize' => config('drive.max_upload_size'),
            // Only loaded when the "Move to" dialog asks for it.
            'folders' => Inertia::optional(fn () => $user->driveItems()->visible()
                ->where('type', DriveItemType::Folder)
                ->orderBy('name')
                ->get(['id', 'name', 'parent_id'])),
        ]);
    }

    /**
     * Add each item's owner and the viewer's role, so the UI offers only what's allowed.
     *
     * @param  Collection<int, DriveItem>  $items
     */
    private function present(User $user, Collection $items, ?DriveRole $inherited): array
    {
        $direct = DriveItemShare::where('user_id', $user->id)
            ->whereIn('drive_item_id', $items->pluck('id'))
            ->toBase()
            ->pluck('role', 'drive_item_id');

        return $items->map(function (DriveItem $item) use ($user, $direct, $inherited) {
            $role = match (true) {
                $item->user_id === $user->id, $inherited === DriveRole::Owner => DriveRole::Owner,
                $item->link_role !== null => $this->access->roleFor($user, $item),
                default => DriveRole::highest($inherited, isset($direct[$item->id]) ? DriveRole::from($direct[$item->id]) : null),
            };

            return [
                ...$item->withoutRelations()->toArray(),
                'role' => $role,
                'owner_name' => $item->user_id === $user->id ? null : $item->owner->name,
            ];
        })->all();
    }
}
