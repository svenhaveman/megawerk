<?php

namespace App\Support\Domains;

/** Self-hosted (or no hosting API configured): the operator points their reverse proxy at MegaWerk for the address. */
class ManualHosting implements Hosting
{
    public function target(): string
    {
        return (string) (config('megawerk.domains.target') ?: parse_url((string) config('app.url'), PHP_URL_HOST));
    }

    public function automatic(): bool
    {
        return false;
    }

    public function attach(string $host): ?array
    {
        return null;
    }

    public function status(string $id): ?string
    {
        return null;
    }

    public function detach(string $id): void {}
}
