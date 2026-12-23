<?php

/*
| The MCP server at /mcp: AI assistants (Claude and others) search and read people's documents, read-only, after
| they sign in and agree on MegaWerk's own page (OAuth 2.1 with PKCE). An organization's admin switches it on
| (Admin console → Security).
| See SECURITY.md ("AI assistants (MCP)") for the threat model.
*/

return [

    // How long an access token lasts; assistants renew it with their refresh token, which is replaced on every use.
    'access_token_minutes' => (int) env('MCP_ACCESS_TOKEN_MINUTES', 60),
    'refresh_token_days' => (int) env('MCP_REFRESH_TOKEN_DAYS', 30),

    // Requests per minute: to /mcp per person and app, and for signing up an app (per IP address).
    'requests_per_minute' => (int) env('MCP_REQUESTS_PER_MINUTE', 120),
    'registrations_per_minute' => (int) env('MCP_REGISTRATIONS_PER_MINUTE', 10),

    // Apps that identify themselves by a metadata document's address: how long their document is trusted before
    // it's fetched again, how long a fetch may take, and how big the document may be.
    'client_metadata' => [
        'cache_minutes' => 60,
        'timeout_seconds' => 5,
        'max_bytes' => 16 * 1024,
    ],

    // Private-use URL schemes desktop apps may return to after signing in (RFC 8252), besides https and loopback http.
    'custom_schemes' => ['cursor', 'vscode', 'vscode-insiders', 'claude', 'windsurf', 'zed'],

];
