<?php

namespace App\Support\Mcp;

use Illuminate\Contracts\Hashing\Hasher;
use Illuminate\Support\Str;
use Laravel\Passport\Bridge\ClientRepository;
use Laravel\Passport\ClientRepository as ClientModelRepository;
use League\OAuth2\Server\Entities\ClientEntityInterface;

/**
 * Passport's clients, as the OAuth server looks them up, plus apps whose client_id is the address of their
 * metadata document (ClientMetadataDocuments). Either way the client the server works with is the Passport row,
 * so codes and tokens record its id. Anything else that isn't a client id is no client, rather than a database
 * error (client ids are UUIDs).
 */
class OAuthClients extends ClientRepository
{
    public function __construct(ClientModelRepository $clients, Hasher $hasher, private ClientMetadataDocuments $documents)
    {
        parent::__construct($clients, $hasher);
    }

    public function getClientEntity(string $clientIdentifier): ?ClientEntityInterface
    {
        if (ClientMetadataDocuments::isDocumentUrl($clientIdentifier)) {
            $client = $this->documents->resolve($clientIdentifier);

            return $client ? $this->fromClientModel($client) : null;
        }

        return Str::isUuid($clientIdentifier) ? parent::getClientEntity($clientIdentifier) : null;
    }

    public function validateClient(string $clientIdentifier, ?string $clientSecret, ?string $grantType): bool
    {
        return Str::isUuid($clientIdentifier) && parent::validateClient($clientIdentifier, $clientSecret, $grantType);
    }
}
