<x-mail::message>
**{{ $comment->author->name }}** {{ $mentioned ? 'mentioned you' : ($comment->parent_id ? 'replied' : 'commented') }} in **{{ $document->name }}**:

<x-mail::panel>
{{ $comment->body }}
</x-mail::panel>

<x-mail::button :url="$url">
Open comment
</x-mail::button>
</x-mail::message>
