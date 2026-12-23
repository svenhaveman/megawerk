<?php

namespace App\Http\Controllers\Drive;

use App\Enums\DriveItemType;
use App\Enums\DriveRole;
use App\Http\Controllers\Controller;
use App\Mail\AccessRequestedMail;
use App\Mail\ItemSharedMail;
use App\Models\DriveAccessRequest;
use App\Models\DriveActivity;
use App\Models\DriveItem;
use App\Notifications\Notice;
use App\Support\DriveAccess;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/** Asking for access to something you can't open, and the owner granting or declining it. */
class AccessRequestController extends Controller
{
    public function __construct(private DriveAccess $access) {}

    public function store(Request $request, DriveItem $item): RedirectResponse
    {
        $user = $request->user();
        $data = $request->validate(['role' => ['required', Rule::in(DriveRole::SHAREABLE)], 'message' => ['nullable', 'string', 'max:1000']]);
        abort_if($this->access->roleFor($user, $item) !== null, 409, 'You can open this already.');
        // Sharing is within the organization, so only colleagues can ask.
        abort_unless(self::colleagues($user, $item), 403);

        $pending = DriveAccessRequest::firstOrNew(['drive_item_id' => $item->id, 'user_id' => $user->id, 'status' => 'pending']);
        $isNew = ! $pending->exists;
        $pending->fill($data)->save();
        if ($isNew) {
            $url = route('drive.access-requests.show', $pending);
            Mail::to($item->owner)->send(new AccessRequestedMail($pending->load('item', 'requester'), $url));
            $item->owner->notify(new Notice('access_request', "{$user->name} is asking for access to “{$item->name}”", $url, Notice::appFor($item), $data['message'] ?? null, $user->name));
        }

        return back()->with('notice', 'Request sent. You’ll get an email when it’s shared with you.');
    }

    public function show(DriveAccessRequest $accessRequest): Response
    {
        $item = $accessRequest->item;
        Gate::authorize('share', $item);

        return Inertia::render('drive/access-request', [
            'request' => [
                ...$accessRequest->only('id', 'role', 'message', 'status', 'created_at'),
                'requester' => $accessRequest->requester->only('name', 'email'),
                'item' => [...$item->only('id', 'name', 'type', 'mime_type'), 'url' => self::url($item)],
                'current' => $accessRequest->requester ? $this->access->roleFor($accessRequest->requester, $item)?->value : null,
            ],
        ]);
    }

    public function respond(Request $request, DriveAccessRequest $accessRequest): RedirectResponse
    {
        $item = $accessRequest->item;
        Gate::authorize('share', $item);
        $data = $request->validate(['action' => ['required', Rule::in(['share', 'decline'])], 'role' => ['required_if:action,share', Rule::in(DriveRole::SHAREABLE)]]);
        abort_unless($accessRequest->status === 'pending', 409, 'This request was answered already.');
        $person = $accessRequest->requester;

        if ($data['action'] === 'share') {
            $item->shares()->updateOrCreate(['user_id' => $person->id], ['role' => $data['role'], 'shared_by' => $request->user()->id]);
            DriveActivity::record($item, 'shared', ['name' => $person->name, 'role' => $data['role']]);
            Mail::to($person)->send(new ItemSharedMail($item, $request->user(), DriveRole::from($data['role']), self::url($item)));
            $person->notify(new Notice('shared', "{$request->user()->name} shared “{$item->name}” with you", self::url($item), Notice::appFor($item), actor: $request->user()->name));
        }
        $accessRequest->update(['status' => $data['action'] === 'share' ? 'granted' : 'declined', 'decided_by' => $request->user()->id]);

        return back()->with('notice', $data['action'] === 'share' ? "Shared with {$person->name}." : 'Request declined.');
    }

    /** Whether the person shares an organization with the item's owner. */
    public static function colleagues($user, DriveItem $item): bool
    {
        return $user->organizations()->whereIn('organizations.id', $item->owner->organizations()->select('organizations.id'))->exists();
    }

    private static function url(DriveItem $item): string
    {
        return match ($item->type) {
            DriveItemType::Folder => route('drive.folder', $item),
            DriveItemType::File => route('drive.items.download', $item),
            default => route($item->type->showRoute(), $item),
        };
    }
}
