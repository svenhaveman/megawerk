<?php

namespace App\Console\Commands;

use App\Models\DriveItem;
use App\Models\MailMessage;
use App\Models\Meeting;
use App\Models\Organization;
use App\Models\User;
use App\Support\Edition;
use App\Support\Meet\Meetings;
use App\Support\Platform\Operators;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The demo only: deletes teams whose time is up, with their files, mail and the people who are in no other team. Teams
 * whose owner never confirmed their address go after a day. The operators' own teams (MEGAWERK_PLATFORM_ADMINS) stay.
 */
class DemoWipe extends Command
{
    protected $signature = 'demo:wipe';

    protected $description = 'Delete the demo\'s teams whose time is up, with everything in them';

    public function handle(): int
    {
        if (! Edition::isDemo()) {
            $this->error('Only on the demo (MEGAWERK_EDITION=demo): nothing was deleted.');

            return self::FAILURE;
        }
        $count = 0;
        foreach (Organization::where('created_at', '<', now()->subDay())->get() as $organization) {
            $owners = $organization->members()->wherePivot('role', 'owner')->get();
            if ($owners->contains(fn (User $owner) => Operators::includes($owner))) {
                continue;
            }
            if ($organization->created_at->lt(now()->subDays(config('demo.days'))) || ! $owners->contains(fn (User $owner) => $owner->hasVerifiedEmail())) {
                $this->wipe($organization);
                $count++;
            }
        }
        // People an admin took out of their team, once they'd have been wiped with it.
        User::whereDoesntHave('organizations')->where('created_at', '<', now()->subDays(config('demo.days')))->get()
            ->reject(fn (User $person) => Operators::includes($person))->each(fn (User $person) => $this->remove($person));
        $this->info("Deleted {$count} teams.");

        return self::SUCCESS;
    }

    private function wipe(Organization $organization): void
    {
        Meeting::where('organization_id', $organization->id)->whereNotNull('session_started_at')->each(function (Meeting $meeting) {
            try {
                Meetings::close($meeting);
            } catch (Throwable $unreachable) {
                report($unreachable);
            }
        });
        MailMessage::whereIn('mailbox_id', $organization->mailboxes()->select('id'))->with('attachments')->lazyById()->each(fn (MailMessage $message) => $message->purge());
        // Folders take what's in them along, so an item may be gone by its turn.
        DriveItem::where('organization_id', $organization->id)->pluck('id')->each(fn (string $id) => DriveItem::find($id)?->purge());

        $people = $organization->members()->get();
        $organization->delete();
        foreach ($people as $person) {
            $elsewhere = $person->organizations()->value('organizations.id');
            $elsewhere ? User::whereKey($person->id)->whereNull('current_organization_id')->update(['current_organization_id' => $elsewhere]) : $this->remove($person);
        }
    }

    private function remove(User $person): void
    {
        DriveItem::where('user_id', $person->id)->pluck('id')->each(fn (string $id) => DriveItem::find($id)?->purge());
        DB::table('sessions')->where('user_id', $person->id)->delete();
        DB::table('password_reset_tokens')->where('email', $person->email)->delete();
        $person->notifications()->delete();
        $person->tokens()->delete();
        $person->delete();
    }
}
