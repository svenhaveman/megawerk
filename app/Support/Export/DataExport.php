<?php

namespace App\Support\Export;

use App\Enums\DriveItemType;
use App\Models\Calendar;
use App\Models\CalendarEvent;
use App\Models\Contact;
use App\Models\DriveItem;
use App\Models\MailMessage;
use App\Models\Organization;
use App\Models\TaskList;
use App\Models\User;
use App\Support\Calendar\ICalendar;
use App\Support\Contacts\VCard;
use App\Support\Docs\HtmlExport;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\RawMessages;
use App\Support\Sheets\SpreadsheetFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use ZipArchive;

/**
 * Everything one person has in an organization, in open formats: their Drive (documents as web pages,
 * spreadsheets as Excel, presentations as JSON, files as they are), their mail as an mbox file, their
 * calendars as .ics, contacts as vCard and tasks as JSON.
 */
class DataExport
{
    /** @var list<string> */
    private array $temporary = [];

    /** @var list<string> */
    private array $left = [];

    /** Builds the zip and returns its path; the caller sends and deletes it. */
    /** @param bool $unsorted also the Drive items from before organizations were recorded (see DriveItem) */
    public function build(User $user, Organization $organization, bool $unsorted = true): string
    {
        $path = tempnam(sys_get_temp_dir(), 'export');
        $zip = new ZipArchive;
        $zip->open($path, ZipArchive::OVERWRITE);
        try {
            $this->drive($zip, $user, $organization, $unsorted, null, 'Drive/');
            $this->mail($zip, $user, $organization);
            $this->calendars($zip, $user, $organization);
            $this->contacts($zip, $user, $organization);
            $this->tasks($zip, $user, $organization);
            $zip->addFromString('README.txt', "MegaWerk data for {$user->name} <{$user->email}> in {$organization->name}, ".now()->toDateTimeString()." UTC.\n\n"
                ."Drive: your files and folders. Documents are web pages, spreadsheets Excel files, presentations JSON.\n"
                ."Mail/mail.mbox: all your mail, for Thunderbird, Apple Mail and other mail apps.\n"
                ."Calendar: one .ics file per calendar.\nContacts/contacts.vcf: your address book.\nTasks/tasks.json: your task lists.\n"
                .($this->left ? "\nLeft out:\n".implode("\n", $this->left)."\n" : ''));
            $zip->close();
        } finally {
            array_map('unlink', array_filter($this->temporary, 'is_file'));
        }

        return $path;
    }

    private function drive(ZipArchive $zip, User $user, Organization $organization, bool $unsorted, ?string $parent, string $folder): void
    {
        $taken = [];
        $items = DriveItem::where('user_id', $user->id)
            ->where(fn ($here) => $here->where('organization_id', $organization->id)->when($unsorted, fn ($here) => $here->orWhereNull('organization_id')))
            ->where('parent_id', $parent)->where('pending', false)->where('attachment', false)->whereNull('trashed_at')->orderBy('name')->get();
        foreach ($items as $item) {
            $name = str_replace(['/', '\\'], '-', $item->name);
            $extension = match ($item->type) {
                DriveItemType::Document => '.html',
                DriveItemType::Spreadsheet => '.xlsx',
                DriveItemType::Presentation => '.json',
                default => '',
            };
            $base = $name.$extension;
            for ($n = 2; isset($taken[mb_strtolower($base)]); $n++) {
                $base = "{$name} ({$n}){$extension}";
            }
            $taken[mb_strtolower($base)] = true;
            match ($item->type) {
                DriveItemType::Folder => $this->drive($zip, $user, $organization, $unsorted, $item->id, $folder.$base.'/'),
                DriveItemType::Document => $zip->addFromString($folder.$base, HtmlExport::page($item->name, $item->document?->content ?? [])),
                DriveItemType::Spreadsheet => $this->spreadsheet($zip, $item, $folder.$base),
                DriveItemType::Presentation => $zip->addFromString($folder.$base, json_encode($item->document?->content ?? [], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE)),
                default => $this->file($zip, $item, $folder.$base),
            };
        }
    }

    private function file(ZipArchive $zip, DriveItem $item, string $name): void
    {
        $stream = Storage::disk($item->disk)->readStream($item->path);
        if (! $stream) {
            $this->left[] = $name.' (missing from storage)';

            return;
        }
        $local = tempnam(sys_get_temp_dir(), 'exportfile');
        $this->temporary[] = $local;
        file_put_contents($local, $stream);
        $zip->addFile($local, $name);
    }

    private function spreadsheet(ZipArchive $zip, DriveItem $item, string $name): void
    {
        $local = tempnam(sys_get_temp_dir(), 'exportsheet');
        $this->temporary[] = $local;
        SpreadsheetFile::export($item->document?->content ?? ['sheets' => []], $local);
        $zip->addFile($local, $name);
    }

    /** All mail, drafts and sent included, in one mbox file (the format mail apps import). */
    private function mail(ZipArchive $zip, User $user, Organization $organization): void
    {
        $mailbox = Mailboxes::in($organization, $user);
        $local = tempnam(sys_get_temp_dir(), 'exportmbox');
        $this->temporary[] = $local;
        $out = fopen($local, 'w');
        $mailbox->messages()->orderBy('sent_at')->chunk(200, function ($messages) use ($out) {
            foreach ($messages as $message) {
                /** @var MailMessage $message */
                $raw = str_replace("\r\n", "\n", RawMessages::get($message));
                // mboxrd: lines starting "From " (after any ">") get one more ">".
                $raw = preg_replace('/^(>*From )/m', '>$1', $raw);
                fwrite($out, 'From '.($message->from_email ?: 'MAILER-DAEMON').' '.($message->sent_at ?? $message->created_at)->utc()->format('D M j H:i:s Y')."\n".rtrim($raw, "\n")."\n\n");
            }
        });
        fclose($out);
        $zip->addFile($local, 'Mail/mail.mbox');
    }

    private function calendars(ZipArchive $zip, User $user, Organization $organization): void
    {
        foreach (Calendar::where('organization_id', $organization->id)->where('user_id', $user->id)->get() as $calendar) {
            $events = CalendarEvent::where('calendar_id', $calendar->id)->whereNull('series_id')->with('attendees', 'overrides.attendees')->get();
            $zip->addFromString('Calendar/'.(Str::slug($calendar->name) ?: 'calendar').'-'.Str::lower(substr($calendar->id, -6)).'.ics', ICalendar::export($events, $calendar->name));
        }
    }

    private function contacts(ZipArchive $zip, User $user, Organization $organization): void
    {
        $cards = Contact::where('organization_id', $organization->id)->where('user_id', $user->id)->whereNull('trashed_at')->with('labels')->get()
            ->map(fn (Contact $contact) => VCard::build($contact))->implode('');
        if ($cards !== '') {
            $zip->addFromString('Contacts/contacts.vcf', $cards);
        }
    }

    private function tasks(ZipArchive $zip, User $user, Organization $organization): void
    {
        $lists = TaskList::where('organization_id', $organization->id)->where('user_id', $user->id)->with('tasks')->get()
            ->map(fn (TaskList $list) => ['name' => $list->name, 'tasks' => $list->tasks->map->only('id', 'parent_id', 'title', 'notes', 'due_date', 'due_time', 'starred', 'completed_at', 'repeat')->values()]);
        if ($lists->isNotEmpty()) {
            $zip->addFromString('Tasks/tasks.json', json_encode($lists, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        }
    }
}
