<?php

namespace App\Http\Controllers\Mail;

use App\Http\Controllers\Controller;
use App\Support\Mail\RemoteImages;
use App\Support\Mail\SafeFetch;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/** Remote images from mail, fetched here so the sender never sees the reader. */
class ImageProxyController extends Controller
{
    public function __invoke(Request $request, SafeFetch $fetch): Response
    {
        $url = RemoteImages::verify((string) $request->query('u'), (string) $request->query('s'));
        abort_unless($url, 404);
        $image = $fetch->image($url);
        abort_unless($image, 404);

        return response($image['body'], 200, [
            'Content-Type' => $image['type'],
            'Cache-Control' => 'private, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
            // An SVG opened on its own still runs nothing.
            'Content-Security-Policy' => "sandbox; default-src 'none'; style-src 'unsafe-inline'",
        ]);
    }
}
