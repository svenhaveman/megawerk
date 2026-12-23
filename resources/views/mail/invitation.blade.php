<x-mail::message>
# You're invited

You've been invited to join **{{ $invitation->organization->name }}** on {{ config('app.name') }}.

<x-mail::button :url="$url">
Accept invitation
</x-mail::button>

This link expires on {{ $invitation->expires_at->toFormattedDayDateString() }}.
</x-mail::message>
