<?php

namespace App\Http\Controllers\Calendar;

use App\Http\Controllers\Controller;
use App\Support\Calendar\Invitations;
use App\Support\Dav\AddressBookBackend;
use App\Support\Dav\AuthBackend;
use App\Support\Dav\CalendarBackend;
use App\Support\Dav\CapturingSapi;
use App\Support\Dav\DavContext;
use App\Support\Dav\PrincipalBackend;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Sabre\CalDAV;
use Sabre\CardDAV;
use Sabre\DAV;
use Sabre\DAVACL;
use Sabre\HTTP;

/** CalDAV and CardDAV at /dav/, for calendar and contacts apps on phones and computers (sabre/dav, BSD-3). */
class DavController extends Controller
{
    public function __invoke(Request $request, Invitations $invitations): Response
    {
        $context = new DavContext;
        $principals = new PrincipalBackend($context);
        $calendars = new CalendarBackend($context, $invitations);

        CapturingSapi::$request = new HTTP\Request($request->getMethod(), $request->getRequestUri(), $request->headers->all(), $request->getContent());
        CapturingSapi::$response = null;
        $server = new DAV\Server([
            new CalDAV\Principal\Collection($principals),
            new CalDAV\CalendarRoot($principals, $calendars),
            new CardDAV\AddressBookRoot($principals, new AddressBookBackend($context)),
        ], new CapturingSapi);
        $server->setBaseUri('/dav/');
        $server->debugExceptions = (bool) config('app.debug');
        // No version number in error responses for scanners to match.
        DAV\Server::$exposeVersion = false;
        $server->addPlugin(new DAV\Auth\Plugin(new AuthBackend($context, (string) $request->ip())));
        $acl = new DAVACL\Plugin;
        $acl->allowUnauthenticatedAccess = false;
        $acl->hideNodesFromListings = true;
        $server->addPlugin($acl);
        $server->addPlugin(new CalDAV\Plugin);
        $server->addPlugin(new CardDAV\Plugin);
        $server->start();

        $response = CapturingSapi::$response ?? $server->httpResponse;

        return response($response->getBodyAsString(), $response->getStatus() ?: 500, $response->getHeaders());
    }
}
