<?php

namespace App\Support\Meet;

use App\Enums\DriveItemType;
use App\Models\DriveItem;
use App\Models\Meeting;
use App\Models\MeetingRecording;
use App\Models\User;
use App\Support\Auth\Security;
use App\Support\Storage\Quotas;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Recording meetings: the media server's Egress records the room as one MP4 straight into Drive's bucket, and
 * when it's done the file becomes a Drive item in "Meet Recordings" of whoever started it.
 */
class Recordings
{
    public const FOLDER = 'Meet Recordings';

    /** Recording needs Egress next to the media server and Drive on object storage it can write to. */
    public static function available(): bool
    {
        return LiveKit::configured() && config('filesystems.disks.'.config('drive.disk').'.driver') === 's3';
    }

    public static function allowed(Meeting $meeting): bool
    {
        return self::available() && Security::get($meeting->organization, 'meet_recording');
    }

    public static function start(Meeting $meeting, User $user): MeetingRecording
    {
        abort_unless(self::allowed($meeting), 403, 'Recording isn’t available for this meeting.');
        abort_if($meeting->recordings()->where('status', 'recording')->exists(), 409, 'This meeting is already being recorded.');
        if ($refusal = Quotas::refusal($user, 100 * 1024 * 1024)) {
            throw ValidationException::withMessages(['recording' => $refusal]);
        }
        $disk = config('filesystems.disks.'.config('drive.disk'));
        $path = "users/{$user->id}/".Str::ulid();
        $egress = LiveKit::egress('StartRoomCompositeEgress', [
            'room_name' => $meeting->code,
            'layout' => 'grid',
            'file_outputs' => [[
                'file_type' => 'MP4',
                'filepath' => $path,
                'disable_manifest' => true,
                's3' => [
                    'access_key' => $disk['key'], 'secret' => $disk['secret'], 'region' => $disk['region'],
                    'endpoint' => $disk['endpoint'] ?? '', 'bucket' => $disk['bucket'], 'force_path_style' => (bool) ($disk['use_path_style_endpoint'] ?? false),
                ],
            ]],
        ]);

        return $meeting->recordings()->create(['started_by' => $user->id, 'egress_id' => (string) $egress['egress_id'], 'path' => $path, 'status' => 'recording']);
    }

    public static function stop(MeetingRecording $recording): void
    {
        LiveKit::egress('StopEgress', ['egress_id' => $recording->egress_id]);
        $recording->update(['status' => 'stopping']);
    }

    /** Egress has finished: the file goes into Drive, or the recording is marked as failed. */
    public static function finished(array $info): void
    {
        $recording = MeetingRecording::where('egress_id', $info['egressId'] ?? $info['egress_id'] ?? '')->first();
        if (! $recording || $recording->drive_item_id) {
            return;
        }
        $file = ($info['fileResults'] ?? $info['file_results'] ?? [])[0] ?? $info['file'] ?? null;
        $status = $info['status'] ?? '';
        $owner = User::find($recording->started_by);
        if (! $owner || ! $file || ! in_array($status, ['EGRESS_COMPLETE', 3], true)) {
            $recording->update(['status' => 'failed', 'ended_at' => now()]);

            return;
        }
        $meeting = $recording->meeting;
        $folder = DriveItem::where('user_id', $owner->id)->whereNull('parent_id')->where('type', DriveItemType::Folder)->where('name', self::FOLDER)->first()
            ?? $owner->driveItems()->create(['name' => self::FOLDER, 'type' => DriveItemType::Folder]);
        $item = new DriveItem([
            'name' => mb_substr(($meeting->title ?: $meeting->code).' ('.$recording->created_at->format('Y-m-d H:i').').mp4', 0, 255),
            'size' => (int) ($file['size'] ?? 0),
            'mime_type' => 'video/mp4',
            'parent_id' => $folder->id,
            'type' => DriveItemType::File,
            'disk' => config('drive.disk'),
            'pending' => false,
            'uploaded_by' => $owner->id,
        ]);
        $item->id = $item->newUniqueId();
        $item->path = $recording->path;
        $owner->driveItems()->save($item);
        $recording->update(['status' => 'ready', 'drive_item_id' => $item->id, 'ended_at' => now()]);
    }
}
