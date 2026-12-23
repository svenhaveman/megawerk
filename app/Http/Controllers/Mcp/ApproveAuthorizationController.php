<?php

namespace App\Http\Controllers\Mcp;

use App\Http\Controllers\Controller;
use App\Models\McpConnection;
use App\Support\Audit;
use App\Support\Mcp\Access;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Laravel\Passport\ClientRepository;
use Laravel\Passport\Http\Controllers\ConvertsPsrResponses;
use Laravel\Passport\Http\Controllers\HandlesOAuthErrors;
use Laravel\Passport\Http\Controllers\RetrievesAuthRequestFromSession;
use League\OAuth2\Server\AuthorizationServer;
use Psr\Http\Message\ResponseInterface;
use Symfony\Component\HttpFoundation\Response;

/**
 * "Allow" on the consent page (POST /oauth/authorize): connects the app for the chosen organization (one of the
 * person's where AI assistants are allowed), then sends the app its code. Connecting the same app for another
 * organization moves it there and signs out its earlier tokens.
 */
class ApproveAuthorizationController extends Controller
{
    use ConvertsPsrResponses, HandlesOAuthErrors, RetrievesAuthRequestFromSession;

    public function __construct(private AuthorizationServer $server, private ClientRepository $clients) {}

    public function __invoke(Request $request, ResponseInterface $psrResponse): Response
    {
        $user = $request->user();
        $organization = $user->organizations()->whereKey($request->integer('organization_id'))->first();
        if (! Access::allows($organization, $user)) {
            throw ValidationException::withMessages(['organization_id' => Access::refusal($organization) ?? 'Choose one of your organizations.']);
        }

        $authRequest = $this->getAuthRequestFromSession($request);
        $client = $this->clients->findActive($authRequest->getClient()->getIdentifier());
        abort_unless($client, 403);

        $connection = McpConnection::firstOrNew(['user_id' => $user->id, 'oauth_client_id' => $client->getKey()]);
        if ($connection->exists && $connection->organization_id !== $organization->id) {
            Audit::record($connection->organization_id, 'mcp.disconnected', ['app' => $client->name, 'reason' => 'connected to another organization']);
            $connection->disconnect();
            $connection = new McpConnection(['user_id' => $user->id, 'oauth_client_id' => $client->getKey()]);
        }
        $connection->organization_id = $organization->id;
        $connection->save();
        Audit::record($organization, 'mcp.connected', ['app' => $client->name]);

        $authRequest->setAuthorizationApproved(true);

        return $this->withErrorHandling(fn () => $this->convertResponse(
            $this->server->completeAuthorizationRequest($authRequest, $psrResponse)
        ));
    }
}
