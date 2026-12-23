<?php

namespace App\Support\Domains;

/** Where MegaWerk runs, for serving an organization's own web address (with a certificate) there. */
interface Hosting
{
    /** The host name a domain's CNAME points at. */
    public function target(): string;

    /** Whether MegaWerk adds the address to the hosting itself; otherwise the operator does (a reverse proxy). */
    public function automatic(): bool;

    /** @return array{id: string, status: string}|null */
    public function attach(string $host): ?array;

    public function status(string $id): ?string;

    public function detach(string $id): void;
}
