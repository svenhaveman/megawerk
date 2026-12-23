<?php

namespace App\Providers;

use App\Http\Controllers\Mcp\AuthorizationController;
use App\Http\Controllers\Mcp\ConsentPage;
use App\Listeners\AuditAuthentication;
use App\Models\User;
use App\Support\Domains\Hosting;
use App\Support\Domains\ManualHosting;
use App\Support\Domains\ScalewayHosting;
use App\Support\DriveAccess;
use App\Support\Mail\SigningMailManager;
use App\Support\Mcp\Access;
use App\Support\Mcp\OAuthClients;
use Carbon\CarbonInterval;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Auth\Notifications\VerifyEmail;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Contracts\Auth\StatefulGuard;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\ServiceProvider;
use Laravel\Passport\Bridge\ClientRepository;
use Laravel\Passport\Passport;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->scoped(DriveAccess::class);
        // Organizations' own web addresses: added to the Scaleway container when it's configured, else by the operator.
        $this->app->bind(Hosting::class, fn () => filled(config('megawerk.domains.scaleway.token')) && filled(config('megawerk.domains.scaleway.namespace_id'))
            ? new ScalewayHosting : new ManualHosting);
        // Outgoing mail is DKIM-signed whichever mailer sends it.
        $this->app->extend('mail.manager', fn ($manager, $app) => new SigningMailManager($app));

        // The OAuth server for AI assistants (MCP): only the routes in routes/mcp.php, only the authorization code
        // grant with refresh, and apps that name themselves by their metadata document's address (OAuthClients).
        Passport::ignoreRoutes();
        Passport::$deviceCodeGrantEnabled = false;
        $this->app->bind(ClientRepository::class, OAuthClients::class);
        $this->app->when(AuthorizationController::class)->needs(StatefulGuard::class)->give(fn () => Auth::guard(config('passport.guard')));
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // Sign-ins and sign-outs for the audit log.
        Event::subscribe(AuditAuthentication::class);

        // AI assistants (MCP): one read-only scope, short-lived access tokens renewed with refresh tokens (each used
        // once), MegaWerk's own consent page, and a limit on apps signing up. See config/mcp.php.
        Passport::tokensCan([Access::SCOPE => 'Search and read the documents, spreadsheets, presentations and files you can open']);
        Passport::setDefaultScope([Access::SCOPE]);
        Passport::tokensExpireIn(CarbonInterval::minutes(config('mcp.access_token_minutes')));
        Passport::refreshTokensExpireIn(CarbonInterval::days(config('mcp.refresh_token_days')));
        Passport::authorizationView(fn (array $parameters) => app(ConsentPage::class)($parameters));
        RateLimiter::for('mcp-registrations', fn (Request $request) => Limit::perMinute(config('mcp.registrations_per_minute'))->by($request->ip()));

        // Links that sign someone in always point at MegaWerk's own address, never at the host a request names
        // (an organization's web address, or a forged X-Forwarded-Host), so the token can't be sent elsewhere.
        ResetPassword::createUrlUsing(fn (User $user, string $token) => self::onAppUrl(
            fn () => route('password.reset', ['token' => $token, 'email' => $user->getEmailForPasswordReset()]),
        ));
        VerifyEmail::createUrlUsing(fn (User $user) => self::onAppUrl(fn () => URL::temporarySignedRoute(
            'verification.verify',
            now()->addMinutes(config('auth.verification.expire', 60)),
            ['id' => $user->getKey(), 'hash' => sha1($user->getEmailForVerification())],
        )));
    }

    /** @param callable(): string $url */
    private static function onAppUrl(callable $url): string
    {
        URL::forceRootUrl(config('app.url'));
        try {
            return $url();
        } finally {
            URL::forceRootUrl(null);
        }
    }
}
