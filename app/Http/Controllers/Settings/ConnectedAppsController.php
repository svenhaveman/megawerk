<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Models\McpConnection;
use App\Support\Audit;
use App\Support\Mcp\Access;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/** Settings → Connected apps: the AI assistants someone connected (MCP), for which organization, and disconnecting them. */
class ConnectedAppsController extends Controller
{
    public function index(Request $request): Response
    {
        $user = $request->user();

        return Inertia::render('settings/connected-apps', [
            'apps' => McpConnection::where('user_id', $user->id)->with(['client:id,name,metadata_url,client_uri', 'organization'])->latest()->get()
                ->map(fn (McpConnection $connection) => [
                    'id' => $connection->id,
                    'name' => $connection->client?->name,
                    'site' => ($url = $connection->client?->metadata_url ?? $connection->client?->client_uri) ? parse_url($url, PHP_URL_HOST) : null,
                    'organization' => $connection->organization?->name,
                    // Connected, but not working now: the plan, the admin's switch, or membership.
                    'paused' => Access::allows($connection->organization, $user) ? null : (Access::refusal($connection->organization) ?? 'You\'re no longer a member there.'),
                    'connected_at' => $connection->created_at,
                    'last_used_at' => $connection->last_used_at,
                ]),
            'serverUrl' => Access::resource(),
            'available' => Access::refusal($user->currentOrganization),
        ]);
    }

    public function destroy(Request $request, McpConnection $connection): RedirectResponse
    {
        abort_unless($connection->user_id === $request->user()->id, 404);
        $name = $connection->client?->name;
        $organization = $connection->organization_id;
        $connection->disconnect();
        Audit::record($organization, 'mcp.disconnected', ['app' => $name]);

        return back()->with('notice', "{$name} is disconnected.");
    }
}
