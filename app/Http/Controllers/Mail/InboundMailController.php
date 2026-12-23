<?php

namespace App\Http\Controllers\Mail;

use App\Http\Controllers\Controller;
use App\Support\Edition;
use App\Support\Groups;
use App\Support\Mail\Mailboxes;
use App\Support\Mail\Postman;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Where the mail server hands over incoming mail: the raw message as the
 * body, the envelope recipients as ?to[]=…, authenticated with MAIL_INBOUND_SECRET.
 * With the connecting client's ?ip=, ?helo= and the envelope ?sender=, SPF,
 * DKIM and DMARC are checked here.
 */
class InboundMailController extends Controller
{
    public function __invoke(Request $request, Postman $postman): JsonResponse
    {
        $secret = config('megawerk.mail.inbound_secret');
        abort_unless($secret && hash_equals($secret, (string) $request->bearerToken()), 403);
        $data = $request->validate([
            'to' => ['required', 'array', 'max:500'],
            'to.*' => ['string', 'max:320'],
            'ip' => ['nullable', 'ip'],
            'helo' => ['nullable', 'string', 'max:255'],
            'sender' => ['nullable', 'string', 'max:320'],
        ]);
        abort_if(strlen($request->getContent()) > 50 * 1024 * 1024, 413);
        // The demo's mail stays among the people on it.
        abort_if(Edition::isDemo(), 404);

        $delivered = $postman->receive($request->getContent(), $data['to'], [
            'ip' => $data['ip'] ?? null,
            'helo' => $data['helo'] ?? null,
            'sender' => $data['sender'] ?? null,
        ]);

        // 404 tells the mail server none of the recipients exist here, so it can bounce.
        return response()->json(['delivered' => $delivered->count()], $delivered->isEmpty() ? 404 : 200);
    }

    /** For the mail server, while the sender is still connected: does this address have a mailbox here? */
    public function recipient(Request $request): JsonResponse
    {
        $secret = config('megawerk.mail.inbound_secret');
        abort_unless($secret && hash_equals($secret, (string) $request->bearerToken()), 403);
        $address = strtolower(trim((string) $request->query('address'), '<> '));

        return ! Edition::isDemo() && (Mailboxes::byAddress([$address])->isNotEmpty() || Groups::mailboxes([$address])->flatten(1)->isNotEmpty())
            ? response()->json(['exists' => true])
            : response()->json(['exists' => false], 404);
    }
}
