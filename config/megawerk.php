<?php

return [

    /*
    | "self-hosted": one organization. The first person to register creates it;
    |                everyone after joins by invitation.
    | "cloud":       several organizations on one install. Anyone can sign up, and
    |                each sign-up creates a new organization (company account).
    | "demo":        like "cloud", for people to look around: limited and wiped
    |                after a while (config/demo.php).
    */
    'edition' => env('MEGAWERK_EDITION', 'self-hosted'),

    'invitation_ttl_days' => 14,

    /*
    | With several organizations: who runs the platform itself, by the address they sign in with (comma-separated). Only they
    | open the platform console at /platform: every organization, usage, and whether sign-ups are open.
    */
    'platform_admins' => array_values(array_filter(array_map(fn (string $email) => strtolower(trim($email)), explode(',', (string) env('MEGAWERK_PLATFORM_ADMINS', ''))))),

    'mail' => [
        // Self-hosted: the domain mailboxes get addresses on (for example your company's), defaulting to the app's host.
        'domain' => env('MAIL_DOMAIN'),
        // With several organizations: each one gets {slug}.{cloud_domain} (default: the app's host) until it adds its own.
        'cloud_domain' => env('MAIL_CLOUD_DOMAIN') ?: parse_url((string) env('APP_URL'), PHP_URL_HOST) ?: 'localhost',
        // The mail server (Stalwart or any MTA) hands incoming mail to /internal/mail/inbound with this secret.
        'inbound_secret' => env('MAIL_INBOUND_SECRET'),
        'max_attachment_size' => (int) env('MAIL_MAX_ATTACHMENT_SIZE', 25 * 1024 * 1024),
        // The mail server's name in the Authentication-Results headers it adds (SPF, DKIM, DMARC). Headers with
        // any other name are ignored, since a sender can write them into a message themselves.
        'authserv_id' => env('MAIL_AUTHSERV_ID'),
        // Whether the mail server's own spam verdict (X-Spam-Status / X-Spam-Flag) can be trusted: only if it
        // removes those headers from incoming mail before adding its own, as Stalwart and rspamd do.
        'trust_spam_header' => (bool) env('MAIL_TRUST_SPAM_HEADER', false),
        // The platform's DKIM key, for its own domain and every subdomain of it (slug.example.com);
        // publish the public key as <selector>._domainkey.<domain>. Organizations' own domains get keys of their own.
        // For organizations' own domains: the MX their mail goes to, and what their SPF record should include
        // to allow the outgoing mailer (for Scaleway TEM, its spf_config, e.g. include:_spf.scw-tem.cloud).
        'mx_host' => env('MAIL_MX_HOST'),
        // Where mail apps connect: IMAP and SMTP submission, both with TLS from the start (defaults to the MX).
        'imap_host' => env('MAIL_IMAP_HOST'),
        'imap_port' => (int) env('MAIL_IMAP_PORT', 993),
        'smtp_port' => (int) env('MAIL_SMTP_PORT', 465),
        'spf' => env('MAIL_SPF'),
        // Scaleway Transactional Email, when it sends the outgoing mail: it only takes mail from domains added to its
        // project, so organizations' own domains are added there once verified. Without a key and project, the
        // operator adds them by hand.
        'tem' => [
            'token' => env('SCW_SECRET_KEY'),
            'project_id' => env('SCW_PROJECT_ID'),
            'region' => env('SCW_TEM_REGION', 'fr-par'),
            // The TEM plan the project is on, for the platform console. Scaleway's own answer wins when it gives one;
            // these are used when it doesn't (and to price what's sent beyond the free emails).
            'plan' => env('SCW_TEM_PLAN', 'Essential'),
            'domain_limit' => (int) env('SCW_TEM_DOMAIN_LIMIT', 5),
            'free_emails' => (int) env('SCW_TEM_FREE_EMAILS', 300),
            // Euro cents per 1,000 emails beyond the free ones.
            'price_per_thousand' => (int) env('SCW_TEM_PRICE_PER_THOUSAND', 25),
            // The plan to move to when the domains run out, for the console's advice.
            'upgrade' => env('SCW_TEM_UPGRADE', 'Scale: €80 a month, as many domains as you need'),
        ],
        'dkim' => [
            'domain' => env('MAIL_DKIM_DOMAIN', env('MAIL_DOMAIN') ?: env('MAIL_CLOUD_DOMAIN') ?: parse_url((string) env('APP_URL'), PHP_URL_HOST) ?: 'localhost'),
            'selector' => env('MAIL_DKIM_SELECTOR', 'megawerk'),
            'private_key' => env('MAIL_DKIM_PRIVATE_KEY'),
        ],
    ],

    /*
    | Organizations' own web addresses (Admin console → Web address). The CNAME
    | target defaults to the app's host; on Scaleway, MegaWerk adds each verified
    | address to its container itself, and Scaleway issues the certificate.
    */
    'domains' => [
        'target' => env('MEGAWERK_DOMAIN_TARGET'),
        'scaleway' => [
            'token' => env('SCW_SECRET_KEY'),
            'region' => env('SCW_REGION', 'fr-par'),
            'namespace_id' => env('SCW_CONTAINER_NAMESPACE_ID'),
            'container' => env('SCW_CONTAINER_NAME'),
        ],
    ],

    // Meet: the LiveKit media server (Apache-2.0) that carries meetings' audio and video. The URL is what browsers
    // connect to (wss://); the API URL is how this app reaches it (defaults to the same host over https).
    'meet' => [
        'url' => env('MEGAWERK_MEET_URL'),
        'api_url' => env('MEGAWERK_MEET_API_URL'),
        'key' => env('MEGAWERK_MEET_KEY'),
        'secret' => env('MEGAWERK_MEET_SECRET'),
    ],

    // Refuse passwords found in known data breaches. Only the first five characters of the password's SHA-1 hash
    // leave the server (Have I Been Pwned's range API, padded); switch off on installs without internet access.
    'breached_passwords' => (bool) env('MEGAWERK_BREACHED_PASSWORDS', true),

    // AGPL-3.0 §13: people who use this service over a network must be offered its source. If you run a modified
    // copy, point this at your fork. The home page, the account menu and the help pages link to it.
    'source_url' => env('MEGAWERK_SOURCE_URL', 'https://github.com/svenhaveman/megawerk'),

];
