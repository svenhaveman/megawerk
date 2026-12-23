<?php

namespace App\Http\Controllers\Search;

use App\Enums\DriveItemType;
use App\Http\Controllers\Controller;
use App\Models\CalendarEvent;
use App\Models\Contact;
use App\Models\DriveItem;
use App\Models\DriveItemShare;
use App\Models\MailMessage;
use App\Models\Task;
use App\Models\TaskList;
use App\Models\User;
use App\Support\Calendar\Calendars;
use App\Support\Mail\Mailboxes;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/** One search box for everything: files and what's in documents, mail, events, contacts and tasks. */
class SearchController extends Controller
{
    private const PER_APP = 8;

    public function __invoke(Request $request): Response
    {
        $query = trim(mb_substr((string) $request->query('q', ''), 0, 200));
        $user = $request->user();
        $results = [];
        if (mb_strlen($query) >= 2 && $user->currentOrganization) {
            $like = '%'.mb_strtolower(str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $query)).'%';
            $results = [
                'drive' => $this->drive($user, $like, $query),
                'mail' => $this->mail($user, $like),
                'calendar' => $this->calendar($user, $like),
                'contacts' => $this->contacts($user, $like),
                'tasks' => $this->tasks($user, $like),
            ];
        }

        return Inertia::render('search', ['query' => $query, 'results' => $results]);
    }

    /** Files and folders by name, and documents, spreadsheets and presentations by what's in them. */
    private function drive(User $user, string $like, string $query): array
    {
        return DriveItem::visible()->where('attachment', false)
            ->where(fn (Builder $mine) => $mine->where('user_id', $user->id)
                ->orWhereIn('id', DriveItemShare::where('user_id', $user->id)->select('drive_item_id')))
            ->where(fn (Builder $match) => $match->whereRaw("lower(name) like ? escape '!'", [$like])
                ->orWhereHas('document', fn (Builder $document) => $document->whereRaw("lower(search_text) like ? escape '!'", [$like])))
            ->with('document:drive_item_id,search_text')->latest('updated_at')->limit(self::PER_APP)->get()
            ->map(fn (DriveItem $item) => [
                'id' => $item->id,
                'title' => $item->name,
                'type' => $item->type,
                'mime_type' => $item->mime_type,
                'excerpt' => $item->document ? self::excerpt((string) $item->document->search_text, $query) : null,
                'url' => match ($item->type) {
                    DriveItemType::Folder => route('drive.folder', $item),
                    DriveItemType::Document => route('docs.show', $item),
                    DriveItemType::Spreadsheet => route('sheets.show', $item),
                    DriveItemType::Presentation => route('slides.show', $item),
                    default => route('drive.items.download', ['item' => $item, 'inline' => 1]),
                },
                'when' => $item->updated_at,
            ])->all();
    }

    /** Conversations, newest first, one row each (not in the trash or spam). */
    private function mail(User $user, string $like): array
    {
        $mailbox = Mailboxes::for($user);
        if (! $mailbox) {
            return [];
        }
        $messages = $mailbox->messages()
            ->whereJsonDoesntContain('labels', MailMessage::TRASH)->whereJsonDoesntContain('labels', MailMessage::SPAM)
            ->where(fn (Builder $match) => $match->whereRaw("lower(subject) like ? escape '!'", [$like])
                ->orWhereRaw("lower(coalesce(text, '')) like ? escape '!'", [$like])
                ->orWhereRaw("lower(from_email) like ? escape '!'", [$like])
                ->orWhereRaw("lower(coalesce(from_name, '')) like ? escape '!'", [$like]))
            ->latest('sent_at')->limit(self::PER_APP * 4)->get(['id', 'thread_id', 'subject', 'snippet', 'from_name', 'from_email', 'sent_at']);

        return $messages->unique('thread_id')->take(self::PER_APP)->map(fn (MailMessage $message) => [
            'id' => $message->id,
            'title' => $message->subject !== '' ? $message->subject : '(no subject)',
            'subtitle' => $message->from_name ?: $message->from_email,
            'excerpt' => $message->snippet,
            'url' => route('mail.threads.show', $message->thread_id),
            'when' => $message->sent_at,
        ])->values()->all();
    }

    /** Events in calendars you can see the details of, and ones you're invited to. */
    private function calendar(User $user, string $like): array
    {
        $calendars = Calendars::visibleTo($user)->filter(fn ($calendar) => $calendar->getAttribute('role') !== 'free_busy');
        $readable = $calendars->filter(fn ($calendar) => in_array($calendar->getAttribute('role'), ['owner', 'writer'], true))->pluck('id');

        return CalendarEvent::where('status', '!=', 'cancelled')
            ->where(fn (Builder $mine) => $mine->whereIn('calendar_id', $calendars->pluck('id'))
                ->orWhereHas('attendees', fn (Builder $guest) => $guest->where('user_id', $user->id)))
            // Private events stay "Busy" for people who can't change the calendar.
            ->where(fn (Builder $visible) => $visible->where('visibility', '!=', 'private')->orWhereIn('calendar_id', $readable)
                ->orWhereHas('attendees', fn (Builder $guest) => $guest->where('user_id', $user->id)))
            ->where(fn (Builder $match) => $match->whereRaw("lower(title) like ? escape '!'", [$like])
                ->orWhereRaw("lower(coalesce(location, '')) like ? escape '!'", [$like])
                ->orWhereRaw("lower(coalesce(description, '')) like ? escape '!'", [$like]))
            ->latest('starts_at')->limit(self::PER_APP)->get()
            ->map(fn (CalendarEvent $event) => [
                'id' => $event->id,
                'title' => $event->title ?: '(No title)',
                'subtitle' => $event->location,
                'all_day' => $event->all_day,
                'recurring' => $event->rrule !== null,
                'url' => route('calendar.index', ['date' => $event->starts_at->setTimezone($event->timezone ?: 'UTC')->toDateString()]),
                'when' => $event->starts_at,
            ])->all();
    }

    private function contacts(User $user, string $like): array
    {
        return Contact::ownedBy($user)->whereNull('trashed_at')
            ->where(fn (Builder $match) => $match->whereRaw("lower(coalesce(given_name, '') || ' ' || coalesce(family_name, '')) like ? escape '!'", [$like])
                ->orWhereRaw("lower(coalesce(company, '')) like ? escape '!'", [$like])
                ->orWhereRaw("lower(coalesce(cast(emails as text), '')) like ? escape '!'", [$like])
                ->orWhereRaw("lower(coalesce(cast(phones as text), '')) like ? escape '!'", [$like]))
            ->orderByDesc('starred')->orderBy('given_name')->limit(self::PER_APP)->get()
            ->map(fn (Contact $contact) => [
                'id' => $contact->id,
                'title' => $contact->displayName(),
                'subtitle' => collect([$contact->emails[0]['value'] ?? null, $contact->company])->filter()->implode(' · '),
                'url' => route('contacts.index', ['contact' => $contact->id]),
            ])->all();
    }

    private function tasks(User $user, string $like): array
    {
        return Task::whereIn('task_list_id', TaskList::ownedBy($user)->select('id'))
            ->where(fn (Builder $match) => $match->whereRaw("lower(coalesce(title, '')) like ? escape '!'", [$like])
                ->orWhereRaw("lower(coalesce(notes, '')) like ? escape '!'", [$like]))
            ->orderByRaw('case when completed_at is null then 0 else 1 end')->latest('updated_at')->limit(self::PER_APP)->with('list:id,name')->get()
            ->map(fn (Task $task) => [
                'id' => $task->id,
                'title' => $task->title ?: '(No title)',
                'subtitle' => $task->list->name,
                'done' => $task->completed_at !== null,
                'due' => $task->due_date?->format('Y-m-d'),
                'url' => route('tasks.index', ['list' => $task->task_list_id]),
            ])->all();
    }

    /** A few words either side of the first match. */
    private static function excerpt(string $text, string $query): ?string
    {
        $at = mb_stripos($text, $query);
        if ($at === false) {
            return null;
        }
        $start = max(0, $at - 60);

        return ($start > 0 ? '…' : '').trim(mb_substr($text, $start, mb_strlen($query) + 120)).($start + mb_strlen($query) + 120 < mb_strlen($text) ? '…' : '');
    }
}
