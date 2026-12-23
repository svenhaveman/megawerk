<x-mail::message>
# Confirm forwarding

**{{ $forwarding->mailbox->address }}** wants to forward its mail to **{{ $forwarding->address }}**.

If you agree, confirm below. If you didn't expect this, ignore this message: nothing will be forwarded.

<x-mail::button :url="$url">
Confirm forwarding
</x-mail::button>
</x-mail::message>
