<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ $messages->first()->subject ?: '(no subject)' }}</title>
    <style>
        body { margin: 24px auto; max-width: 860px; padding: 0 16px; font: 14px/1.5 Arial, sans-serif; color: #202124; background: #fff; }
        header.page { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #202124; padding-bottom: 8px; }
        header.page b { font-size: 18px; }
        h1 { font-size: 20px; font-weight: normal; margin: 16px 0; }
        article { border-top: 1px solid #dadce0; padding: 12px 0 16px; }
        .meta { display: flex; justify-content: space-between; gap: 16px; }
        .meta .who { font-weight: bold; }
        .meta .when { color: #5f6368; white-space: nowrap; }
        .to { color: #5f6368; font-size: 12px; margin-bottom: 12px; }
        .body { word-wrap: break-word; }
        .body img { max-width: 100%; height: auto; }
        .body blockquote { margin: 0 0 0 .8ex; border-left: 1px solid #ccc; padding-left: 1ex; color: #5f6368; }
        .files { margin-top: 12px; color: #5f6368; font-size: 12px; }
        @media print { body { margin: 0; } }
    </style>
</head>
<body>
    <header class="page"><b>MegaWerk Mail</b><span>{{ $address }}</span></header>
    <h1>{{ $messages->first()->subject ?: '(no subject)' }}</h1>
    @php($people = fn ($list) => collect($list)->map(fn ($person) => $person['name'] ? $person['name'].' <'.$person['email'].'>' : $person['email'])->implode(', '))
    @foreach ($messages as $message)
        <article>
            <div class="meta">
                <span class="who">{{ $message->from_name ?: $message->from_email }} &lt;{{ $message->from_email }}&gt;</span>
                <span class="when">{{ $message->sent_at?->format('j M Y, H:i') }}</span>
            </div>
            <div class="to">
                To: {{ $people($message->to) }}
                @if ($message->cc) <br>Cc: {{ $people($message->cc) }} @endif
                @if ($message->bcc) <br>Bcc: {{ $people($message->bcc) }} @endif
            </div>
            {{-- Cleaned when it arrived (or was written), and nothing on this page may run scripts. --}}
            <div class="body">{!! \App\Support\Mail\RemoteImages::proxy((string) \App\Support\Mail\InlineImages::forDisplay($message))['html'] !!}</div>
            @php($files = $message->attachments->where('inline', false))
            @if ($files->isNotEmpty())
                <div class="files">Attachments: {{ $files->pluck('name')->implode(', ') }}</div>
            @endif
        </article>
    @endforeach
    <script nonce="{{ $nonce }}">window.addEventListener('load', () => window.print());</script>
</body>
</html>
