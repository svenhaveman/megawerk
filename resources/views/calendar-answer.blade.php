<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>{{ $event->title ?: '(No title)' }} · {{ config('app.name') }} Calendar</title>
    <style>
        body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f3f5fa; font: 15px/1.5 system-ui, sans-serif; color: #202124; }
        main { max-width: 460px; margin: 16px; padding: 32px; background: #fff; border-radius: 16px; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
        h1 { font-size: 20px; margin: 0 0 4px; }
        p { margin: 0 0 16px; color: #5f6368; }
        form { display: flex; gap: 8px; }
        button { font: inherit; padding: 8px 18px; border: 1px solid #dadce0; border-radius: 999px; background: #fff; cursor: pointer; }
        button.chosen { background: #2a5bd7; border-color: #2a5bd7; color: #fff; }
    </style>
</head>
<body>
    <main>
        <h1>{{ $event->title ?: '(No title)' }}</h1>
        <p>{{ $when }}@if ($event->location)<br>{{ $event->location }}@endif</p>
        @if ($saved)
            <p><b>{{ ['accepted' => 'You’re going.', 'declined' => 'You’re not going.', 'tentative' => 'You might go.'][$response] }}</b> The organizer can see your answer. You can change it below.</p>
        @else
            <p>Going, {{ $attendee->name ?: $attendee->email }}?</p>
        @endif
        <form method="post" action="{{ $action }}">
            @csrf
            @foreach (['accepted' => 'Yes', 'declined' => 'No', 'tentative' => 'Maybe'] as $value => $label)
                <button name="response" value="{{ $value }}" class="{{ $saved && $response === $value ? 'chosen' : '' }}">{{ $label }}</button>
            @endforeach
        </form>
    </main>
</body>
</html>
