<?php

namespace App\Support\Domains;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * MegaWerk on Scaleway Serverless Containers: each address becomes a container domain, for which Scaleway
 * issues the certificate once the CNAME points at the container. The container is found by name in its
 * namespace (its own ID can't be handed to it without a cycle in Terraform).
 */
class ScalewayHosting implements Hosting
{
    public function target(): string
    {
        return (string) (config('megawerk.domains.target') ?: $this->container()['domain_name']);
    }

    public function automatic(): bool
    {
        return true;
    }

    public function attach(string $host): ?array
    {
        $domain = $this->api()->post('domains', ['hostname' => $host, 'container_id' => $this->container()['id']])->throw()->json();

        return ['id' => (string) $domain['id'], 'status' => (string) ($domain['status'] ?? 'pending')];
    }

    public function status(string $id): ?string
    {
        $response = $this->api()->get("domains/{$id}");

        return $response->successful() ? (string) $response->json('status') : null;
    }

    public function detach(string $id): void
    {
        $response = $this->api()->delete("domains/{$id}");
        if (! $response->successful() && $response->status() !== 404) {
            $response->throw();
        }
    }

    /** @return array{id: string, domain_name: string} */
    private function container(): array
    {
        return Cache::remember('megawerk.domains.container', 3600, function () {
            $found = $this->api()->get('containers', ['namespace_id' => config('megawerk.domains.scaleway.namespace_id'), 'name' => config('megawerk.domains.scaleway.container')])
                ->throw()->json('containers.0');
            if (! $found) {
                throw new RuntimeException('The MegaWerk container wasn’t found on Scaleway.');
            }

            return ['id' => (string) $found['id'], 'domain_name' => (string) $found['domain_name']];
        });
    }

    private function api(): PendingRequest
    {
        $region = config('megawerk.domains.scaleway.region');

        return Http::baseUrl("https://api.scaleway.com/containers/v1beta1/regions/{$region}/")
            ->withHeaders(['X-Auth-Token' => (string) config('megawerk.domains.scaleway.token')])->acceptJson()->asJson()->timeout(10);
    }
}
