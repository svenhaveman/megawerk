<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Controller;
use App\Models\DriveItem;
use App\Rules\DriveFolder;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** Actions on several selected items at once, each checked as if done one by one. */
class BatchController extends Controller
{
    public function __invoke(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'action' => ['required', Rule::in(['trash', 'restore', 'purge', 'star', 'unstar', 'move'])],
            'ids' => ['required', 'array', 'min:1', 'max:500'],
            'ids.*' => ['required', 'string'],
            'parent_id' => [Rule::requiredIf($request->input('action') === 'move'), 'nullable', 'string', new DriveFolder($request->user())],
        ]);

        $items = DriveItem::whereIn('id', $data['ids'])->get();
        abort_if($items->count() !== count(array_unique($data['ids'])), 404);
        $ability = match ($data['action']) {
            'trash', 'restore', 'purge' => 'delete',
            // Stars are your own.
            'star', 'unstar' => 'view',
            default => 'manage',
        };
        $items->each(fn (DriveItem $item) => Gate::authorize($ability, $item));

        if ($data['action'] === 'move' && $data['parent_id']) {
            $target = DriveItem::findOrFail($data['parent_id']);
            if ($items->contains(fn (DriveItem $item) => $item->is($target) || ($item->isFolder() && $item->isAncestorOf($target)))) {
                throw ValidationException::withMessages(['parent_id' => 'A folder cannot be moved into itself.']);
            }
        }

        foreach ($items as $item) {
            match ($data['action']) {
                'trash' => $item->isTrashed() ? null : $item->trash(),
                'restore' => $item->restore(),
                'purge' => $item->isTrashed() ? $item->purge() : null,
                'star' => $item->star($request->user()),
                'unstar' => $item->star($request->user(), false),
                'move' => $item->isTrashed() ? null : $item->update(['parent_id' => $data['parent_id']]),
            };
        }

        return back();
    }
}
