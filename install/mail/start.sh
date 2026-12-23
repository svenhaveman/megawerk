#!/bin/sh
# Settings for this server, then Postfix in the foreground. It only receives: nothing is relayed or sent on.
set -eu

install -d -m 0755 /etc/megawerk
( umask 027; printf '{"url": "http://app:8080/internal/mail", "secret": "%s"}\n' "$MAIL_INBOUND_SECRET" > /etc/megawerk/mail.json )
chown root:megawerk /etc/megawerk/mail.json

# Caddy gets and renews this address's certificate; mail apps' servers (uid 33) need a copy they can read.
copy_certificate() {
    key=$(find /caddy -name "$MAIL_HOSTNAME.key" 2>/dev/null | head -n 1)
    [ -n "$key" ] || return 1
    install -m 0644 "${key%.key}.crt" /tls/fullchain.pem
    install -m 0600 -o 33 -g 33 "$key" /tls/privkey.pem
}
until copy_certificate; do echo "Waiting for the certificate of $MAIL_HOSTNAME"; sleep 10; done
( while sleep 3600; do copy_certificate || true; done ) &

[ -f /etc/postfix/main.cf ] || touch /etc/postfix/main.cf
postconf -e \
    "maillog_file = /dev/stdout" \
    "compatibility_level = 3.6" \
    "myhostname = $MAIL_HOSTNAME" \
    "mydestination = localhost" \
    "alias_maps =" \
    "alias_database =" \
    "mynetworks = 127.0.0.0/8" \
    "inet_interfaces = all" \
    "inet_protocols = ipv4" \
    "relay_domains = static:ALL" \
    "relay_recipient_maps =" \
    "relay_transport = megawerk:" \
    "megawerk_destination_recipient_limit = 1" \
    "message_size_limit = 52428800" \
    "smtpd_helo_required = yes" \
    "disable_vrfy_command = yes" \
    'smtpd_banner = $myhostname ESMTP' \
    "smtpd_tls_security_level = may" \
    "smtpd_tls_cert_file = /tls/fullchain.pem" \
    "smtpd_tls_key_file = /tls/privkey.pem" \
    "smtpd_relay_restrictions = permit_mynetworks, reject_unauth_destination" \
    "smtpd_recipient_restrictions = reject_non_fqdn_recipient, check_policy_service unix:private/megawerk-policy, permit" \
    "smtpd_policy_service_timeout = 20s" \
    "default_transport = error:this server only receives mail"
postconf -F '*/*/chroot = n'
postconf -M 'megawerk/unix=megawerk unix - n n - - pipe flags=Rq user=megawerk argv=/usr/local/bin/megawerk-deliver --ip=${client_address} --helo=${client_helo} --sender=${sender} ${recipient}'
postconf -M 'megawerk-policy/unix=megawerk-policy unix - n n - 0 spawn user=megawerk argv=/usr/local/bin/megawerk-policy'

exec postfix start-fg
