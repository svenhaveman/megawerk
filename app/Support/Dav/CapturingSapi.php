<?php

namespace App\Support\Dav;

use Sabre\HTTP\Request;
use Sabre\HTTP\ResponseInterface;
use Sabre\HTTP\Sapi;

/** Hands sabre/dav the request Laravel received and keeps its response, instead of reading and printing PHP's globals. */
class CapturingSapi extends Sapi
{
    public static ?Request $request = null;

    public static ?ResponseInterface $response = null;

    public static function getRequest(): Request
    {
        return static::$request;
    }

    public static function sendResponse(ResponseInterface $response): void
    {
        static::$response = $response;
    }
}
