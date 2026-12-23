<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>Confirm forwarding · {{ config('app.name') }}</title>
    <style>
        body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f3f5fa; font: 15px/1.5 system-ui, sans-serif; color: #202124; }
        main { max-width: 440px; margin: 16px; padding: 32px; background: #fff; border-radius: 16px; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
        h1 { font-size: 20px; margin: 0 0 12px; }
        p { margin: 0 0 16px; color: #5f6368; }
        b { color: #202124; }
        button { font: inherit; padding: 10px 20px; border: 0; border-radius: 999px; background: #2a5bd7; color: #fff; cursor: pointer; }
    </style>
</head>
<body>
    <main>
        @if ($confirmed ?? false)
            <h1>Forwarding confirmed</h1>
            <p><b>{{ $forwarding->mailbox->address }}</b> can now forward mail to <b>{{ $forwarding->address }}</b>. You can close this page.</p>
        @else
            <h1>Confirm forwarding</h1>
            <p><b>{{ $forwarding->mailbox->address }}</b> wants to forward its mail to <b>{{ $forwarding->address }}</b>.</p>
            <p>Only confirm if you expect this. If you don't, close this page and nothing will be forwarded.</p>
            <form method="post" action="{{ route('mail.forwarding.confirm.store', $token) }}">
                @csrf
                <button>Confirm forwarding</button>
            </form>
        @endif
    </main>
</body>
</html>
