<x-mail::message>
Someone signed in to **{{ $user->email }}** from **{{ $device }}**{{ $ip ? ' ('.$ip.')' : '' }} on {{ now()->toDayDateTimeString() }} UTC.

If this was you, there's nothing to do. If it wasn't, change your password and sign out of your other devices now.

<x-mail::button :url="route('password.edit')">
Check your security
</x-mail::button>
</x-mail::message>
