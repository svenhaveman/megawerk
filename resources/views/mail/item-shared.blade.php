<x-mail::message>
**{{ $sharer->name }}** shared **{{ $item->name }}** with you. You can {{ match ($role) { \App\Enums\DriveRole::Viewer => 'view', \App\Enums\DriveRole::Commenter => 'view and comment on', default => 'edit' } }} it.

<x-mail::button :url="$url">
Open
</x-mail::button>
</x-mail::message>
