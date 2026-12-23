<?php

/*
| Cross-origin requests: only what AI assistants that run in a browser need to sign in (OAuth discovery, app
| registration and the token endpoint). Never with cookies. /mcp itself refuses other sites' pages (ValidateOrigin).
*/

return [

    'paths' => ['.well-known/oauth-protected-resource', '.well-known/oauth-protected-resource/*', '.well-known/oauth-authorization-server', 'oauth/register', 'oauth/token'],

    'allowed_methods' => ['GET', 'POST'],

    'allowed_origins' => ['*'],

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['Content-Type', 'Authorization', 'MCP-Protocol-Version'],

    'exposed_headers' => [],

    'max_age' => 3600,

    'supports_credentials' => false,

];
