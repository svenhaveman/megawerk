<?php

/*
| The reverse proxies in front of MegaWerk, by address or range (comma-separated CIDRs), whose X-Forwarded-For and
| X-Forwarded-Proto count. Nothing by default: otherwise anyone could pass for another address, and get around rate
| limits and the Admin console's networks. "*" trusts whoever connects, for hosts where only the proxy can (Scaleway's
| containers). Laravel's TrustProxies middleware reads this.
*/
return [
    'proxies' => env('TRUSTED_PROXIES') ?: [],
];
