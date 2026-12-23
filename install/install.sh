#!/usr/bin/env bash
# Installs MegaWerk on this server with Docker Compose, or updates it when it's already there.
#
#   curl -fsSL https://raw.githubusercontent.com/svenhaveman/megawerk/main/install/install.sh | sudo bash
#
# Works on Ubuntu and Debian. It writes everything to /opt/megawerk; running it again downloads the newest version and
# keeps your settings (.env) and data.
set -euo pipefail

usage() {
    cat <<'HELP'
Usage: install.sh [options]

  --domain NAME      The web address people will use, for example work.example.com
  --email ADDRESS    Where Let's Encrypt writes to about the certificate (optional)
  --mail DOMAIN      Also receive mail, for addresses on this domain (example.com), and let mail apps connect
  --set KEY=VALUE    Set something in .env, for example --set MAIL_HOST=smtp.example.com (repeatable)
  --version TAG      The version to run (default: latest)
  --build            Build the images from this checkout instead of downloading them
  --dir PATH         Where to install (default: /opt/megawerk)
HELP
}

say() { printf '\033[1m%s\033[0m\n' "$*"; }
fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }

REPO="${MEGAWERK_REPO:-svenhaveman/megawerk}"
DIR=/opt/megawerk DOMAIN='' EMAIL='' MAIL='' VERSION='' BUILD='' SETTINGS=()
while [ $# -gt 0 ]; do
    case "$1" in
        --domain) DOMAIN="${2:-}"; shift 2 ;;
        --email) EMAIL="${2:-}"; shift 2 ;;
        --mail) MAIL="${2:-}"; shift 2 ;;
        --set) [[ "${2:-}" == [A-Z]*=* ]] || fail "--set needs KEY=VALUE"; SETTINGS+=("$2"); shift 2 ;;
        --version) VERSION="${2:-}"; shift 2 ;;
        --build) BUILD=1; shift ;;
        --dir) DIR="${2:-}"; shift 2 ;;
        -h | --help) usage; exit ;;
        *) usage >&2; fail "unknown option $1" ;;
    esac
done

# The value of a setting in .env, or nothing.
get() { [ -f "$DIR/.env" ] && sed -n "s/^$1='\{0,1\}\([^']*\)'\{0,1\}\$/\1/p" "$DIR/.env" | tail -n 1 || true; }

# Put a setting in .env, replacing what was there. Single quotes: Compose then takes the value as it is.
put() {
    case "$2" in *"'"* | *$'\n'*) fail "$1 can't contain a single quote or a new line" ;; esac
    local rest
    rest=$(grep -v "^$1=" "$DIR/.env" 2>/dev/null || true)
    printf '%s\n%s=%s\n' "$rest" "$1" "'$2'" | sed '/^$/d' > "$DIR/.env.new"
    chmod 600 "$DIR/.env.new"
    mv "$DIR/.env.new" "$DIR/.env"
}

# Like put, only when it isn't set yet: secrets are made once and never change.
default() { [ -n "$(get "$1")" ] || put "$1" "$2"; }

ask() { # question; the answer on stdout. Reads the terminal itself, since the script may come in through a pipe.
    local answer=''
    if { true < /dev/tty; } 2>/dev/null; then
        read -r -p "$1 " answer < /dev/tty > /dev/tty 2>&1 || true
    fi
    printf '%s' "$answer"
}

# --- This server --------------------------------------------------------------------------------------------------

if [ "$(uname)" = Linux ]; then
    [ "$(id -u)" = 0 ] || fail "run this as root (with sudo)"
    export DEBIAN_FRONTEND=noninteractive
    missing=()
    for tool in curl openssl; do command -v "$tool" > /dev/null || missing+=("$tool"); done
    if [ "${#missing[@]}" -gt 0 ]; then apt-get update -qq && apt-get install -y -qq "${missing[@]}" ca-certificates; fi
    if ! command -v docker > /dev/null; then
        say "Installing Docker"
        curl -fsSL https://get.docker.com | sh > /dev/null
    fi
fi
docker compose version > /dev/null 2>&1 || fail "Docker's Compose plugin is missing: https://docs.docker.com/compose/install/linux/"

mkdir -p "$DIR"
chmod 700 "$DIR"

FIRST=''
[ -f "$DIR/.env" ] || FIRST=1
[ -n "$DOMAIN" ] || DOMAIN=$(get MEGAWERK_DOMAIN)
[ -n "$DOMAIN" ] || DOMAIN=$(ask "Which web address will people use? (for example work.example.com)")
DOMAIN=$(printf '%s' "$DOMAIN" | tr '[:upper:]' '[:lower:]')
[[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || fail "give a web address with --domain, for example --domain work.example.com"
if [ -n "$FIRST" ] && [ -z "$EMAIL" ]; then EMAIL=$(ask "Your email address, for Let's Encrypt to warn you about the certificate (may be empty):"); fi

# --- Files --------------------------------------------------------------------------------------------------------

# From a checkout of the source, or from GitHub: also when this is the copy in $DIR, so an update brings everything.
HERE=$(cd "$(dirname "${BASH_SOURCE[0]:-/nonexistent/x}")" 2>/dev/null && pwd || true)
[ "$HERE" != "$DIR" ] || HERE="$(get MEGAWERK_SOURCE)/install"
FILES=(compose.yaml Caddyfile install.sh)
if [ -f "$HERE/compose.build.yaml" ]; then
    FILES+=(compose.build.yaml)
    fetch() { cp "$HERE/$1" "$2"; }
else
    [ -z "$BUILD" ] || fail "--build needs a checkout of the source"
    ref="${VERSION:-main}"
    fetch() { curl -fsSL "https://raw.githubusercontent.com/$REPO/$ref/install/$1" -o "$2"; }
fi
for file in "${FILES[@]}"; do
    # By way of a new file: this script may be the one that's replaced.
    if fetch "$file" "$DIR/$file.new"; then
        mv "$DIR/$file.new" "$DIR/$file"
    else
        rm -f "$DIR/$file.new"
        [ -f "$DIR/$file" ] || fail "couldn't download $file"
        echo "Couldn't download a new $file; going on with the one that's here."
    fi
done

# --- Settings -----------------------------------------------------------------------------------------------------

put MEGAWERK_DOMAIN "$DOMAIN"
[ -z "$EMAIL" ] || put ACME_EMAIL "$EMAIL"
[ -z "$VERSION" ] || put MEGAWERK_VERSION "${VERSION#v}"
[ -n "$(get MEGAWERK_PUBLIC_IP)" ] || put MEGAWERK_PUBLIC_IP "${MEGAWERK_PUBLIC_IP:-$(curl -4fsS --max-time 10 https://api.ipify.org || true)}"
[ -n "$(get MEGAWERK_PUBLIC_IP)" ] || fail "couldn't find this server's public IPv4 address; give it with --set MEGAWERK_PUBLIC_IP=203.0.113.7"

default MEGAWERK_EDITION self-hosted
default APP_KEY "base64:$(openssl rand -base64 32)"
default DB_PASSWORD "$(openssl rand -hex 24)"
default COLLAB_SECRET "$(openssl rand -hex 32)"
default MEGAWERK_MEET_SECRET "$(openssl rand -hex 32)"
default MAIL_INBOUND_SECRET "$(openssl rand -hex 32)"
if [ -z "$(get PASSPORT_PRIVATE_KEY)" ]; then # Signs the tokens AI assistants (MCP) get.
    key=$(openssl genrsa 4096 2>/dev/null)
    put PASSPORT_PRIVATE_KEY "$(printf '%s\n' "$key" | openssl base64 -A)"
    put PASSPORT_PUBLIC_KEY "$(printf '%s\n' "$key" | openssl rsa -pubout 2>/dev/null | openssl base64 -A)"
fi
[ -n "$(get MAIL_DKIM_PRIVATE_KEY)" ] || put MAIL_DKIM_PRIVATE_KEY "$(openssl genrsa 2048 2>/dev/null | openssl base64 -A)"
default MAIL_MAILER log
default MAIL_FROM_ADDRESS "no-reply@$DOMAIN"
default MAIL_FROM_NAME MegaWerk
if [ -n "$MAIL" ]; then
    put MAIL_DOMAIN "$MAIL"
    put MAIL_MX_HOST "$DOMAIN"
    put MAIL_IMAP_HOST "$DOMAIN"
    put COMPOSE_PROFILES mail
fi
if [ -n "$BUILD" ]; then
    put MEGAWERK_SOURCE "$(cd "$HERE/.." && pwd)"
    put COMPOSE_FILE compose.yaml:compose.build.yaml
    put MEGAWERK_VERSION local
fi
for setting in ${SETTINGS[@]+"${SETTINGS[@]}"}; do put "${setting%%=*}" "${setting#*=}"; done

# --- Start --------------------------------------------------------------------------------------------------------

cd "$DIR"
if [ -n "$(get MEGAWERK_SOURCE)" ]; then
    say "Building MegaWerk (this takes a few minutes)"
    docker compose --profile mail build
    docker compose pull --quiet caddy postgres livekit
else
    say "Downloading MegaWerk"
    docker compose pull --quiet
fi
say "Starting MegaWerk"
if ! docker compose up --detach --remove-orphans --wait --wait-timeout 300; then
    docker compose ps
    # A web server that's already here, such as Apache or nginx, keeps Caddy from starting.
    if command -v ss > /dev/null; then
        busy=$(ss -H -ltnp 'sport = :80 or sport = :443' | grep -v docker-proxy || true)
        [ -z "$busy" ] || printf 'Ports 80 and 443 have to be free. Something else on this server uses them:\n%s\n' "$busy" >&2
    fi
    fail "not everything started; look at: cd $DIR && docker compose logs"
fi
docker image prune --force > /dev/null

# --- What's next --------------------------------------------------------------------------------------------------

IP=$(get MEGAWERK_PUBLIC_IP)
echo
say "MegaWerk is running."
FOUND=$(getent ahostsv4 "$DOMAIN" 2>/dev/null || true)
if [[ "$FOUND" != *"$IP "* ]]; then
    echo "$DOMAIN doesn't point at this server yet. Add this DNS record where you manage the domain:"
    echo
    echo "    $DOMAIN.  A  $IP"
    echo
    echo "The certificate follows by itself within a few minutes after that."
fi
if [ "$(get MEGAWERK_EDITION)" = self-hosted ] && [ "$(docker compose exec -T postgres psql -U megawerk -tAc 'select count(*) from users' 2>/dev/null || true)" = 0 ]; then
    echo "Open https://$DOMAIN now and create the first account: whoever does that becomes the owner."
fi
echo "Open these ports in your provider's firewall: 80, 443 and 7881 (TCP), 443 and 7882 (UDP)$([ "$(get COMPOSE_PROFILES)" != mail ] || printf ', and for mail 25, 465 and 993 (TCP)')."
if [ "$(get MAIL_MAILER)" = log ]; then
    echo "Outgoing mail isn't set up yet, so invitations show a link to pass on yourself. How to set it up: docs/self-hosting.md."
fi
if [ "$(get COMPOSE_PROFILES)" = mail ]; then
    echo
    echo "DNS records for mail:"
    echo "    $(get MAIL_DOMAIN).  MX  10 $DOMAIN."
    echo "    megawerk._domainkey.$(get MAIL_DOMAIN).  TXT  v=DKIM1; k=rsa; p=$(get MAIL_DKIM_PRIVATE_KEY | openssl base64 -d -A | openssl rsa -pubout -outform DER 2>/dev/null | openssl base64 -A)"
    echo "    and an SPF record that allows the server you send through."
fi
