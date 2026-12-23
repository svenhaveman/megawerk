<?php

namespace App\Http\Controllers\Docs;

use App\Enums\DriveItemType;
use App\Http\Controllers\Controller;
use App\Mail\CommentMail;
use App\Models\Comment;
use App\Models\DriveItem;
use App\Models\DriveItemShare;
use App\Models\User;
use App\Notifications\Notice;
use App\Support\Sheets\SpreadsheetFile;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\Rule;

/**
 * Comment threads on a document or spreadsheet. Anyone who can comment can read, write,
 * reply to, resolve and reopen threads; only authors edit their own comments,
 * and the document owner may delete any. Every write returns all threads.
 */
class CommentController extends Controller
{
    public function index(Request $request, DriveItem $item): JsonResponse
    {
        $this->authorizeDocument($item);

        return $this->threads($request, $item);
    }

    public function store(Request $request, DriveItem $item): JsonResponse
    {
        $this->authorizeDocument($item);

        $data = $request->validate([...$this->bodyRules($item), ...$this->anchorRules($item)]);

        $comment = $item->comments()->create([
            'user_id' => $request->user()->id,
            'body' => $data['body'],
            'anchor' => $data['anchor'],
        ]);

        $this->notify($comment, $item, $data['mentions'] ?? [], collect([$item->owner]));

        return $this->threads($request, $item, 201);
    }

    public function reply(Request $request, DriveItem $item, Comment $comment): JsonResponse
    {
        $thread = $this->thread($item, $comment);
        $data = $request->validate($this->bodyRules($item));

        $reply = $item->comments()->create([
            'user_id' => $request->user()->id,
            'parent_id' => $thread->id,
            'body' => $data['body'],
        ]);
        // Replying to a resolved thread reopens it.
        $thread->update(['resolved_at' => null, 'resolved_by' => null]);

        $participants = User::whereIn('id', $thread->replies()->pluck('user_id')->push($thread->user_id))->get();
        $this->notify($reply, $item, $data['mentions'] ?? [], $participants);

        return $this->threads($request, $item, 201);
    }

    public function update(Request $request, DriveItem $item, Comment $comment): JsonResponse
    {
        $this->authorizeDocument($item);
        abort_unless($comment->drive_item_id === $item->id, 404);
        abort_unless($comment->user_id === $request->user()->id, 403, 'You can only edit your own comments.');

        $comment->update([...$request->validate(['body' => $this->bodyRules($item)['body']]), 'edited_at' => now()]);

        return $this->threads($request, $item);
    }

    public function destroy(Request $request, DriveItem $item, Comment $comment): JsonResponse
    {
        $this->authorizeDocument($item);
        abort_unless($comment->drive_item_id === $item->id, 404);
        abort_unless(in_array($request->user()->id, [$comment->user_id, $item->user_id], true), 403);

        // Deleting the first comment deletes the thread and its replies.
        $comment->delete();

        return $this->threads($request, $item);
    }

    public function resolve(Request $request, DriveItem $item, Comment $comment): JsonResponse
    {
        $this->thread($item, $comment)->update(['resolved_at' => now(), 'resolved_by' => $request->user()->id]);

        return $this->threads($request, $item);
    }

    public function reopen(Request $request, DriveItem $item, Comment $comment): JsonResponse
    {
        $this->thread($item, $comment)->update(['resolved_at' => null, 'resolved_by' => null]);

        return $this->threads($request, $item);
    }

    /**
     * Who can be @mentioned: everyone who can open the document.
     *
     * @return Collection<int, User>
     */
    private function mentionable(DriveItem $item): Collection
    {
        $chain = $item->ancestors()->push($item);

        $people = User::whereIn('id', DriveItemShare::whereIn('drive_item_id', $chain->pluck('id'))->select('user_id'))
            ->orWhereIn('id', $chain->pluck('user_id'))
            ->get(['id', 'name', 'email']);

        if ($chain->whereNotNull('link_role')->isNotEmpty() && $item->owner->currentOrganization) {
            $people = $people->merge($item->owner->currentOrganization->members()->limit(500)->get(['users.id', 'name', 'email']));
        }

        return $people->unique('id')->sortBy('name')->values();
    }

    /**
     * Docs anchor a thread to the text it quotes, Sheets to a cell.
     *
     * @return array<string, array<int, mixed>>
     */
    private function anchorRules(DriveItem $item): array
    {
        if ($item->type === DriveItemType::Presentation) {
            // Slides anchor a thread to a slide, and maybe an element on it.
            return [
                'anchor' => ['required', 'array:slide,element'],
                'anchor.slide' => ['required', 'string', 'max:64'],
                'anchor.element' => ['nullable', 'string', 'max:64'],
            ];
        }

        return $item->type === DriveItemType::Spreadsheet
            ? [
                'anchor' => ['required', 'array:sheet,row,col'],
                'anchor.sheet' => ['required', 'string', 'max:64'],
                'anchor.row' => ['required', 'integer', 'min:0', 'max:'.(SpreadsheetFile::ROWS - 1)],
                'anchor.col' => ['required', 'integer', 'min:0', 'max:'.(SpreadsheetFile::COLS - 1)],
            ]
            : [
                'anchor' => ['required', 'array:exact,prefix,suffix'],
                'anchor.exact' => ['required', 'string', 'max:2000'],
                'anchor.prefix' => ['nullable', 'string', 'max:200'],
                'anchor.suffix' => ['nullable', 'string', 'max:200'],
            ];
    }

    private function bodyRules(DriveItem $item): array
    {
        return [
            'body' => ['required', 'string', 'max:10000'],
            'mentions' => ['array', 'max:20'],
            'mentions.*' => ['integer', Rule::in($this->mentionable($item)->pluck('id'))],
        ];
    }

    /**
     * Email the people this comment concerns, never its author.
     *
     * @param  array<int>  $mentions
     * @param  Collection<int, User>  $watchers
     */
    private function notify(Comment $comment, DriveItem $item, array $mentions, Collection $watchers): void
    {
        $url = route($item->type->showRoute(), $item).'#comment-'.($comment->parent_id ?? $comment->id);
        $mentioned = User::whereIn('id', $mentions)->get();

        $mentioned->merge($watchers)
            ->unique('id')
            ->reject(fn (User $person) => $person->id === $comment->user_id)
            ->each(function (User $person) use ($comment, $item, $url, $mentioned) {
                $mentions = $mentioned->contains('id', $person->id);
                Mail::to($person)->send(new CommentMail($comment, $item, $url, $mentions));
                $author = $comment->author->name;
                $person->notify(new Notice(
                    $mentions ? 'mention' : 'comment',
                    $mentions ? "{$author} mentioned you in “{$item->name}”" : ($comment->parent_id ? "{$author} replied in “{$item->name}”" : "{$author} commented on “{$item->name}”"),
                    $url,
                    Notice::appFor($item),
                    $comment->body,
                    $author,
                ));
            });
    }

    private function thread(DriveItem $item, Comment $comment): Comment
    {
        $this->authorizeDocument($item);
        abort_unless($comment->drive_item_id === $item->id && $comment->isThread(), 404);

        return $comment;
    }

    private function threads(Request $request, DriveItem $item, int $status = 200): JsonResponse
    {
        $me = $request->user()->id;
        $present = fn (Comment $comment) => [
            'id' => $comment->id,
            'body' => $comment->body,
            'author' => $comment->author->only('id', 'name'),
            'mine' => $comment->user_id === $me,
            'created_at' => $comment->created_at,
            'edited' => $comment->edited_at !== null,
        ];

        $threads = $item->comments()->whereNull('parent_id')
            ->with(['author:id,name', 'replies.author:id,name'])
            ->oldest()
            ->get()
            ->map(fn (Comment $thread) => [
                ...$present($thread),
                'anchor' => $thread->anchor,
                'resolved' => $thread->resolved_at !== null,
                'replies' => $thread->replies->map($present),
            ]);

        return response()->json([
            'threads' => $threads,
            'mentionable' => $this->mentionable($item)->reject(fn (User $person) => $person->id === $me)->map->only('id', 'name', 'email')->values(),
            'canDeleteAny' => $item->user_id === $me,
        ], $status);
    }

    private function authorizeDocument(DriveItem $item): void
    {
        Gate::authorize('comment', $item);
        abort_unless($item->type->isEditable(), 404);
    }
}
