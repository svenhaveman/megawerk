<?php

namespace Database\Seeders;

use App\Actions\CreateDocument;
use App\Enums\DriveItemType;
use App\Enums\OrganizationRole;
use App\Http\Controllers\Slides\PresentationController;
use App\Models\CalendarResource;
use App\Models\Contact;
use App\Models\ContactLabel;
use App\Models\DriveItem;
use App\Models\Group;
use App\Models\MailLabel;
use App\Models\Meeting;
use App\Models\MeetingAttendance;
use App\Models\Organization;
use App\Models\TaskList;
use App\Models\User;
use App\Notifications\Notice;
use App\Support\Calendar\Calendars;
use App\Support\Calendar\EventWriter;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\Postman;
use App\Support\Meet\Meetings;
use App\Support\Sheets\SpreadsheetFile;
use Carbon\CarbonImmutable;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;

/**
 * A made-up organization with something in every app, for the help pages' screenshots (scripts/help-screenshots.mjs).
 * Run it only against its own database: see that script. Everyone signs in with "password".
 */
class DocsDemoSeeder extends Seeder
{
    private Organization $studio;

    /** @var array<string, User> */
    private array $people = [];

    public function run(): void
    {
        $this->studio = Organization::factory()->create(['name' => 'Brightwater Studio']);
        $this->studio->mailDomains()->create(['domain' => 'brightwater.example', 'verified_at' => now(), 'verification_token' => 'demo']);
        $this->studio->domains()->create(['host' => 'workspace.brightwater.example', 'verification_token' => 'demo-'.str_repeat('a', 24)]);
        foreach ([
            'emma' => ['Emma Visser', OrganizationRole::Owner],
            'lucas' => ['Lucas de Vries', OrganizationRole::Admin],
            'sofia' => ['Sofia Rossi', OrganizationRole::Member],
            'noah' => ['Noah Bakker', OrganizationRole::Member],
            'mila' => ['Mila Jansen', OrganizationRole::Member],
        ] as $key => [$name, $role]) {
            $user = User::factory()->create(['name' => $name, 'email' => "{$key}@brightwater.example", 'password' => Hash::make('password')]);
            $this->studio->addMember($user, $role);
            $user->forceFill(['current_organization_id' => $this->studio->id])->save();
            $this->people[$key] = $user->fresh();
        }

        $this->drive();
        $this->mail();
        $this->calendar();
        $this->contacts();
        $this->tasks();
        $this->meet();

        // A few things for Emma's bell.
        $emma = $this->people['emma'];
        $emma->notify(new Notice('shared', 'Lucas de Vries shared “Harbor Café concepts” with you', route('drive.index'), 'drive', actor: 'Lucas de Vries'));
        $emma->notify(new Notice('comment', 'Sofia Rossi commented on “Spring campaign brief”', route('docs.index'), 'docs', body: 'Can we make the headline shorter?', actor: 'Sofia Rossi'));
        $emma->notify(new Notice('invitation', 'Noah Bakker invited you to “Budget check-in”', route('calendar.index'), 'calendar', actor: 'Noah Bakker'));

        $group = Group::create(['organization_id' => $this->studio->id, 'name' => 'Design team', 'description' => 'Everyone who designs for clients']);
        $group->members()->attach([$this->people['emma']->id, $this->people['sofia']->id, $this->people['mila']->id]);
    }

    private function drive(): void
    {
        $emma = $this->people['emma'];
        $create = new CreateDocument;
        $folder = fn (string $name, ?string $parent = null) => $emma->driveItems()->create(['type' => DriveItemType::Folder, 'name' => $name, 'parent_id' => $parent]);
        $clients = $folder('Clients');
        $marketing = $folder('Marketing');
        $folder('Finance');
        $folder('Harbor Café', $clients->id);

        $template = fn (string $file) => json_decode(file_get_contents(resource_path("templates/docs/{$file}.json")), true);
        $brief = $create($emma, 'Spring campaign brief', $marketing->id, $this->brief());
        $create($emma, 'Weekly team meeting', null, $template('meeting-notes'));
        $brief->shares()->create(['user_id' => $this->people['lucas']->id, 'role' => 'editor', 'shared_by' => $emma->id]);
        $brief->shares()->create(['user_id' => $this->people['sofia']->id, 'role' => 'commenter', 'shared_by' => $emma->id]);

        // A spreadsheet with numbers and formulas, through the same import as an uploaded .xlsx.
        $book = new Spreadsheet;
        $sheet = $book->getActiveSheet()->setTitle('Budget');
        $sheet->fromArray([
            ['Item', 'Q1', 'Q2', 'Q3', 'Q4', 'Total'],
            ['Design tools', 1200, 1200, 1350, 1350, '=SUM(B2:E2)'],
            ['Printing', 800, 2400, 600, 1900, '=SUM(B3:E3)'],
            ['Events', 0, 3500, 0, 4200, '=SUM(B4:E4)'],
            ['Travel', 650, 900, 1100, 700, '=SUM(B5:E5)'],
            ['Total', '=SUM(B2:B5)', '=SUM(C2:C5)', '=SUM(D2:D5)', '=SUM(E2:E5)', '=SUM(F2:F5)'],
        ]);
        $path = tempnam(sys_get_temp_dir(), 'demo').'.xlsx';
        (new Xlsx($book))->save($path);
        $create($emma, 'Budget 2026', null, SpreadsheetFile::import($path)['content'], DriveItemType::Spreadsheet);
        @unlink($path);

        $create($emma, 'Brand refresh', $marketing->id, $this->presentation(), DriveItemType::Presentation);

        // A picture in Drive, painted here.
        $image = imagecreatetruecolor(1200, 800);
        for ($y = 0; $y < 800; $y++) {
            imageline($image, 0, $y, 1200, $y, imagecolorallocate($image, 40 + (int) ($y / 8), 110 + (int) ($y / 10), 170));
        }
        ob_start();
        imagepng($image);
        $png = (string) ob_get_clean();
        $file = new DriveItem(['name' => 'Moodboard.png', 'size' => strlen($png), 'mime_type' => 'image/png', 'parent_id' => $marketing->id, 'type' => DriveItemType::File, 'disk' => config('drive.disk'), 'pending' => false, 'uploaded_by' => $emma->id]);
        $file->id = $file->newUniqueId();
        $file->path = "users/{$emma->id}/{$file->id}";
        Storage::disk($file->disk)->put($file->path, $png);
        $emma->driveItems()->save($file);
        $file->star($emma, true);
    }

    private function presentation(): array
    {
        $content = PresentationController::blank();
        $text = fn (string $words) => ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => $words]]]]];
        $content['slides'][0]['elements'][0]['doc'] = $text('Brand refresh');
        $content['slides'][0]['elements'][1]['doc'] = $text('Brightwater Studio · Spring 2026');
        foreach (['Where we are', 'What we heard from clients', 'The new look'] as $index => $title) {
            $slide = $content['slides'][0];
            $slide['id'] = 'slide'.($index + 2);
            $slide['elements'][0]['doc'] = $text($title);
            $slide['elements'][1]['doc'] = $text('Notes for this part of the story');
            $content['slides'][] = $slide;
        }

        return $content;
    }

    private function mail(): void
    {
        $postman = app(Postman::class);
        $box = fn (string $key) => Mailboxes::for($this->people[$key]);
        $address = fn (string $key) => $box($key)->address;

        $postman->send($box('lucas'), ['to' => [['email' => $address('emma')]], 'subject' => 'Harbor Café: first concepts', 'html' => '<p>Hi Emma,</p><p>The first three concepts for Harbor Café are in the shared folder. I like the second one best. Can we go through them on Thursday?</p><p>Lucas</p>']);
        $postman->send($box('sofia'), ['to' => [['email' => $address('emma')]], 'cc' => [['email' => $address('noah')]], 'subject' => 'Printer quote for the spring campaign', 'html' => '<p>Emma, the printer came back with €2,400 for the posters and flyers, delivery in two weeks. Shall I confirm?</p><p>Sofia</p>']);
        $postman->send($box('emma'), ['to' => [['email' => $address('mila')]], 'subject' => 'Welcome to the team!', 'html' => '<p>Hi Mila, welcome aboard! Your laptop is ready and your first project is the Harbor Café menu.</p><p>Emma</p>']);
        $postman->send($box('noah'), ['to' => [['email' => $address('emma')]], 'subject' => 'Invoice March', 'html' => '<p>Here is the overview for March. Everything is paid except the event venue.</p>']);
        $to = $address('emma');
        foreach ([
            ['Harbor Café <hello@harborcafe.example>', 'Menu feedback', "Hi Emma,\r\n\r\nWe love the new menu design. Two small changes: a bigger logo, and the prices on the right.\r\n\r\nKind regards,\r\nJulia", ''],
            ['Design Weekly <news@designweekly.example>', 'This week: 12 typefaces for spring', 'The best new typefaces of the season, and an interview with a type designer.', "List-Unsubscribe: <https://designweekly.example/unsubscribe>\r\n"],
        ] as [$from, $subject, $body, $headers]) {
            $postman->receive("From: {$from}\r\nTo: {$to}\r\nSubject: {$subject}\r\n{$headers}Date: ".now()->subHours(3)->toRfc2822String()."\r\n\r\n{$body}", [$to]);
        }
        MailLabel::forceCreate(['mailbox_id' => $box('emma')->id, 'name' => 'Clients', 'color' => '#2a78d6']);
        MailLabel::forceCreate(['mailbox_id' => $box('emma')->id, 'name' => 'Clients/Harbor Café', 'color' => '#1baf7a']);
    }

    private function calendar(): void
    {
        $writer = app(EventWriter::class);
        $emma = $this->people['emma'];
        $calendar = Calendars::primary($emma);
        $room = CalendarResource::create(['organization_id' => $this->studio->id, 'name' => 'Harbor room', 'kind' => 'room', 'capacity' => 8, 'building' => 'Studio', 'floor' => '1', 'features' => ['Screen', 'Whiteboard']]);
        $monday = CarbonImmutable::now('Europe/Amsterdam')->startOfWeek();
        $at = fn (int $day, string $time) => $monday->addDays($day)->setTimeFromTimeString($time)->utc()->toIso8601ZuluString();
        $guests = fn (array $keys) => array_map(fn ($key) => ['email' => Mailboxes::for($this->people[$key])->address], $keys);
        $events = [
            ['title' => 'Team stand-up', 'start' => $at(0, '09:30'), 'end' => $at(0, '09:45'), 'rrule' => 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'guests' => $guests(['lucas', 'sofia', 'noah', 'mila']), 'meet' => true],
            ['title' => 'Harbor Café concepts', 'start' => $at(3, '14:00'), 'end' => $at(3, '15:00'), 'guests' => $guests(['lucas']), 'meet' => true],
            ['title' => 'Lunch with the printer', 'start' => $at(2, '12:30'), 'end' => $at(2, '13:30'), 'location' => 'Café Noord'],
            ['title' => 'Design review', 'start' => $at(1, '11:00'), 'end' => $at(1, '12:00'), 'guests' => $guests(['sofia', 'mila']), 'rooms' => [$room->id]],
            ['title' => 'Focus: brand refresh', 'start' => $at(4, '09:00'), 'end' => $at(4, '12:00'), 'kind' => 'focus_time', 'busy' => true],
        ];
        foreach ($events as $data) {
            if (! empty($data['meet'])) {
                $data['meeting_code'] = Meetings::create($emma, $data['title'])->code;
            }
            $event = $writer->create($calendar, $emma, ['timezone' => 'Europe/Amsterdam', ...$data]);
            if (! empty($data['rooms'])) {
                $event->resources()->attach($data['rooms'], ['response' => 'accepted']);
            }
        }
    }

    private function contacts(): void
    {
        $emma = $this->people['emma'];
        $clients = ContactLabel::create(['organization_id' => $this->studio->id, 'user_id' => $emma->id, 'name' => 'Clients']);
        foreach ([
            ['Julia', 'Meyer', 'Harbor Café', 'Owner', 'julia@harborcafe.example', '+31 20 555 0101', true],
            ['Tom', 'Hendriks', 'Print & Co', 'Account manager', 'tom@printco.example', '+31 20 555 0145', false],
            ['Aisha', 'Khan', 'Northlight Events', 'Producer', 'aisha@northlight.example', '+31 10 555 0190', true],
            ['Pieter', 'de Boer', 'Atelier Boer', 'Photographer', 'pieter@atelierboer.example', '+31 6 5550 1234', false],
            ['Lena', 'Schmidt', 'Typewerk', 'Type designer', 'lena@typewerk.example', '+49 30 5550 7788', false],
        ] as [$given, $family, $company, $title, $email, $phone, $client]) {
            $contact = Contact::create([
                'organization_id' => $this->studio->id, 'user_id' => $emma->id, 'given_name' => $given, 'family_name' => $family,
                'company' => $company, 'job_title' => $title, 'emails' => [['value' => $email, 'type' => 'work']], 'phones' => [['value' => $phone, 'type' => 'work']],
                'starred' => $client,
            ]);
            if ($client) {
                $contact->labels()->attach($clients->id);
            }
        }
    }

    private function tasks(): void
    {
        $emma = $this->people['emma'];
        $list = TaskList::create(['organization_id' => $this->studio->id, 'user_id' => $emma->id, 'name' => 'My tasks', 'position' => 1]);
        $today = now('Europe/Amsterdam');
        foreach ([
            ['Send the Harbor Café concepts', $today->toDateString(), '16:00', true],
            ['Confirm the printer quote', $today->addDay()->toDateString(), null, false],
            ['Book the photographer', $today->addDays(3)->toDateString(), null, false],
            ['Update the brand guide', null, null, false],
        ] as $position => [$title, $due, $time, $starred]) {
            $list->tasks()->create(['title' => $title, 'due_date' => $due, 'due_time' => $time, 'starred' => $starred, 'position' => $position]);
        }
        $list->tasks()->create(['title' => 'Order business cards', 'completed_at' => now(), 'position' => 9]);
        TaskList::create(['organization_id' => $this->studio->id, 'user_id' => $emma->id, 'name' => 'Harbor Café', 'position' => 2]);
    }

    private function meet(): void
    {
        $emma = $this->people['emma'];
        $meeting = Meetings::create($emma, 'Client kick-off');
        $meeting->forceFill(['last_used_at' => now()->subDay()])->save();
        $start = now()->subDay()->setTime(10, 0);
        foreach (['emma' => 45, 'lucas' => 45, 'sofia' => 30] as $key => $minutes) {
            MeetingAttendance::create(['meeting_id' => $meeting->id, 'identity' => 'user-'.$this->people[$key]->id, 'user_id' => $this->people[$key]->id, 'name' => $this->people[$key]->name, 'joined_at' => $start, 'left_at' => $start->copy()->addMinutes($minutes)]);
        }
        MeetingAttendance::create(['meeting_id' => $meeting->id, 'identity' => 'guest-demo', 'name' => 'Julia Meyer', 'joined_at' => $start->copy()->addMinutes(5), 'left_at' => $start->copy()->addMinutes(40)]);
        Meeting::where('organization_id', $this->studio->id)->whereNull('last_used_at')->update(['last_used_at' => now()->subDays(2)]);
    }

    /** The spring campaign brief, written out as it would be for the client (also on the homepage's screenshots). */
    private function brief(): array
    {
        $text = fn (string $text, array $marks = []) => ['type' => 'text', 'text' => $text, ...($marks ? ['marks' => array_map(fn ($mark) => ['type' => $mark], $marks)] : [])];
        $paragraph = fn (array ...$texts) => ['type' => 'paragraph', 'content' => $texts];
        $heading = fn (int $level, string $title) => ['type' => 'heading', 'attrs' => ['level' => $level], 'content' => [$text($title)]];
        $bullets = fn (string ...$items) => ['type' => 'bulletList', 'content' => array_map(fn ($item) => ['type' => 'listItem', 'content' => [$paragraph($text($item))]], $items)];
        $cell = fn (string $type, string $value) => ['type' => $type, 'content' => [$paragraph($text($value))]];
        $row = fn (string $type, string ...$values) => ['type' => 'tableRow', 'content' => array_map(fn ($value) => $cell($type, $value), $values)];

        return ['type' => 'doc', 'content' => [
            $heading(1, 'Spring campaign brief'),
            $paragraph($text('Harbor Café · prepared by Emma Visser, Brightwater Studio', ['italic'])),
            $heading(2, 'Summary'),
            $paragraph($text('Harbor Café opens its second location on the waterfront in April. The spring campaign introduces the new café to the neighbourhood and brings regulars from the first location along, with a playful identity built on '), $text('harbour lines and coffee rings', ['bold']), $text('.')),
            $heading(2, 'Goals'),
            $bullets('2,000 visitors in the first month on the waterfront', 'Grow the newsletter from 1,200 to 3,000 subscribers', 'One visual identity that both locations share'),
            $heading(2, 'Scope'),
            $paragraph($text('Posters and window graphics, a new menu, social media templates and the launch weekend. Packaging stays as it is this season.')),
            $heading(2, 'Timeline'),
            ['type' => 'table', 'content' => [
                $row('tableHeader', 'Milestone', 'Date'),
                $row('tableCell', 'Concept presentation', '12 March 2027'),
                $row('tableCell', 'Final designs', '2 April 2027'),
                $row('tableCell', 'Opening weekend', '17–18 April 2027'),
            ]],
            $heading(2, 'Budget'),
            $paragraph($text('€21,850 in total. The breakdown is in '), $text('Budget 2026', ['italic']), $text(', in the Finance folder.')),
        ]];
    }
}
