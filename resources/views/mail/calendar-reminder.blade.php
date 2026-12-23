<x-mail::message>
# {{ $event->title ?: '(No title)' }}

**When:** {{ $when }}
@if ($event->location)

**Where:** {{ $event->location }}
@endif
@if ($event->description)

{{ $event->description }}
@endif

<x-mail::button :url="route('calendar.index')">
Open Calendar
</x-mail::button>
</x-mail::message>
