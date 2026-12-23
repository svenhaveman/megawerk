<?php

namespace App\Support\Mail;

use IPLib\Address\AddressInterface;
use SPFLib\DNS\Resolver;
use SPFLib\DNS\StandardResolver;

/** DNS lookups for checking incoming mail (SPF, DKIM keys, DMARC policies); replaced in tests. */
class Dns implements Resolver
{
    private ?StandardResolver $standard = null;

    /** @return array<int, string> TXT records, each one's strings joined */
    public function getTXTRecords(string $domain): array
    {
        return $this->standard()->getTXTRecords($domain);
    }

    public function getIPAddressesFromDomainName(string $domain): array
    {
        return $this->standard()->getIPAddressesFromDomainName($domain);
    }

    public function getMXRecords(string $domain): array
    {
        return $this->standard()->getMXRecords($domain);
    }

    public function getPTRRecords(string $domain): array
    {
        return $this->standard()->getPTRRecords($domain);
    }

    public function getDomainNameFromIPAddress(AddressInterface $ip): string
    {
        return $this->standard()->getDomainNameFromIPAddress($ip);
    }

    /** Where a host's CNAME points, if it has one. */
    public function getCNAME(string $host): ?string
    {
        $records = @dns_get_record($host, DNS_CNAME) ?: [];

        return $records[0]['target'] ?? null;
    }

    private function standard(): StandardResolver
    {
        return $this->standard ??= new StandardResolver;
    }
}
