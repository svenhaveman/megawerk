<?php

namespace App\Support\Mail;

use App\Models\MailDomain;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mailer\Transport\TransportInterface;
use Symfony\Component\Mime\Crypto\DkimSigner;
use Symfony\Component\Mime\Message;
use Symfony\Component\Mime\RawMessage;

/**
 * Signs outgoing mail with DKIM before the real transport (SMTP, Scaleway
 * TEM…) sends it: with the organization's own key for its own domain, or
 * with the platform's key for the platform's domain and its subdomains
 * (slug.example.com aligns with example.com for DMARC).
 */
class DkimTransport implements TransportInterface
{
    public function __construct(private TransportInterface $inner) {}

    public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
    {
        if ($message instanceof Message) {
            // The envelope comes from the message as written: Bcc isn't in the signed headers.
            $envelope ??= Envelope::create($message);
            $from = $message->getHeaders()->get('From')?->getAddresses()[0] ?? null;
            $signer = $from ? self::signer(strtolower(substr((string) strrchr($from->getAddress(), '@'), 1))) : null;
            if ($signer) {
                $message = $signer->sign($message);
            }
        }

        return $this->inner->send($message, $envelope);
    }

    public static function signer(string $domain): ?DkimSigner
    {
        $own = MailDomain::where('domain', $domain)->whereNotNull('verified_at')->whereNotNull('dkim_private_key')->first();
        if ($own) {
            return new DkimSigner($own->dkim_private_key, $own->domain, $own->dkim_selector ?: 'megawerk');
        }
        $platform = strtolower((string) config('megawerk.mail.dkim.domain'));
        $key = (string) config('megawerk.mail.dkim.private_key');
        if ($platform === '' || $key === '' || ($domain !== $platform && ! str_ends_with($domain, '.'.$platform))) {
            return null;
        }
        // In an environment variable the key may be base64, to keep it on one line.
        $pem = str_contains($key, '-----BEGIN') ? $key : (string) base64_decode($key, true);

        return new DkimSigner($pem, $platform, (string) config('megawerk.mail.dkim.selector', 'megawerk'));
    }

    public function __toString(): string
    {
        return 'dkim+'.$this->inner;
    }
}
