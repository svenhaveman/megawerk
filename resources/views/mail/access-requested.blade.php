<x-mail::message>
**{{ $request->requester->name }}** ({{ $request->requester->email }}) is asking for access to **{{ $request->item->name }}**, to {{ match ($request->role) { 'viewer' => 'view it', 'commenter' => 'comment on it', default => 'edit it' } }}.

@if ($request->message)
<x-mail::panel>
{{ $request->message }}
</x-mail::panel>
@endif

<x-mail::button :url="$url">
Review the request
</x-mail::button>

You're getting this because you own this item.
</x-mail::message>
