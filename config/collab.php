<?php

return [

    /*
    | WebSocket URL of the real-time collaboration server (collab/server.ts),
    | e.g. wss://collab.example.com. Leave empty to run Docs without it:
    | documents then save over plain HTTP and one person edits at a time.
    */
    'url' => env('COLLAB_URL'),

    // Shared with the collaboration server: signs editor tokens and authenticates its calls back to us.
    'secret' => env('COLLAB_SECRET'),

    'token_ttl' => 120, // seconds; the editor fetches a fresh token on every (re)connect

];
