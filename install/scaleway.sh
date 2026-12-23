#!/usr/bin/env bash
# Makes a server at Scaleway and installs MegaWerk on it, with Scaleway's command line tool (scw).
#
#   curl -fsSL https://raw.githubusercontent.com/svenhaveman/megawerk/main/install/scaleway.sh | bash -s -- --domain work.example.com
#
# It makes one Instance, one IPv4 address and one security group (firewall), and asks before it does. Those cost money
# every month until you delete them.
set -euo pipefail

usage() {
    cat <<'HELP'
Usage: scaleway.sh --domain NAME [options]

  --domain NAME      The web address people will use, for example work.example.com
  --email ADDRESS    Where Let's Encrypt writes to about the certificate (optional)
  --mail DOMAIN      Also receive mail for addresses on this domain
  --set KEY=VALUE    A setting for MegaWerk's .env (repeatable; don't pass passwords here, set those on the server)
  --type TYPE        Instance type (default: DEV1-M, 3 vCPU and 4 GB; an x86-64 one with local storage)
  --zone ZONE        Where (default: nl-ams-1)
  --project ID       The Scaleway project (default: the one scw is set to)
  --name NAME        What the server is called (default: megawerk)
  --ssh-from CIDR    Only allow SSH from here, for example 203.0.113.7/32 (default: anywhere, with your SSH key)
  --yes              Don't ask for confirmation
HELP
}
fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }

REPO="${MEGAWERK_REPO:-svenhaveman/megawerk}"
DOMAIN='' TYPE=DEV1-M ZONE=nl-ams-1 PROJECT='' NAME=megawerk SSH_FROM=0.0.0.0/0 YES='' MAIL='' INSTALL=()
while [ $# -gt 0 ]; do
    case "$1" in
        --domain) DOMAIN="${2:-}"; INSTALL+=(--domain "$DOMAIN"); shift 2 ;;
        --email) INSTALL+=(--email "${2:-}"); shift 2 ;;
        --mail) MAIL="${2:-}"; INSTALL+=(--mail "$MAIL"); shift 2 ;;
        --set) INSTALL+=(--set "${2:-}"); shift 2 ;;
        --type) TYPE="${2:-}"; shift 2 ;;
        --zone) ZONE="${2:-}"; shift 2 ;;
        --project) PROJECT="${2:-}"; shift 2 ;;
        --name) NAME="${2:-}"; shift 2 ;;
        --ssh-from) SSH_FROM="${2:-}"; shift 2 ;;
        --yes) YES=1; shift ;;
        -h | --help) usage; exit ;;
        *) usage >&2; fail "unknown option $1" ;;
    esac
done
[[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || { usage >&2; fail "give a web address with --domain"; }
command -v scw > /dev/null || fail "install Scaleway's command line tool first: https://github.com/scaleway/scaleway-cli"
[ -n "$PROJECT" ] || PROJECT=$(scw config get default-project-id 2>/dev/null || true)
[ -n "$PROJECT" ] || fail "say which project with --project, or run: scw init"

cat <<PLAN
This makes, in project $PROJECT, zone $ZONE:

  - an Instance "$NAME" ($TYPE, Ubuntu 24.04), with MegaWerk on https://$DOMAIN
  - an IPv4 address for it
  - a security group "$NAME" that opens the ports MegaWerk needs, and SSH from $SSH_FROM

Scaleway charges for the Instance and the address every month: https://www.scaleway.com/en/pricing/virtual-instances/
PLAN
if [ -z "$YES" ]; then
    answer=''
    if { true < /dev/tty; } 2>/dev/null; then read -r -p "Go ahead? [y/N] " answer < /dev/tty; fi
    [[ "$answer" == [yY]* ]] || { echo "Nothing was made."; exit 1; }
fi

# One field of scw's JSON answer: the first "id", or whatever else is asked for.
field() { grep -o "\"$1\": *\"[^\"]*\"" | head -n 1 | cut -d '"' -f 4; }
made() { echo "Made so far, delete it in the console if you don't go on: $*" >&2; }

echo "Reserving an address"
IP=$(scw instance ip create zone="$ZONE" project-id="$PROJECT" type=routed_ipv4 tags.0=megawerk -o json)
IP_ID=$(field id <<< "$IP") ADDRESS=$(field address <<< "$IP")
[ -n "$IP_ID" ] && [ -n "$ADDRESS" ] || fail "scw didn't answer with an address: $IP"
trap 'made "address $ADDRESS"' ERR

echo "Making the firewall"
GROUP=$(scw instance security-group create name="$NAME" zone="$ZONE" project-id="$PROJECT" inbound-default-policy=drop -o json | field id)
[ -n "$GROUP" ] || fail "scw didn't answer with a security group"
trap 'made "address $ADDRESS, security group $NAME"' ERR
open() { scw instance security-group create-rule security-group-id="$GROUP" zone="$ZONE" direction=inbound action=accept protocol="$1" dest-port-from="$2" ip-range="${3:-0.0.0.0/0}" > /dev/null; }
open TCP 22 "$SSH_FROM"
open TCP 80
open TCP 443
open UDP 443
open TCP 7881
open UDP 7882
if [ -n "$MAIL" ]; then for port in 25 465 993; do open TCP "$port"; done; fi

START=$(mktemp)
trap 'rm -f "$START"' EXIT
{
    echo '#!/bin/bash'
    echo 'exec > /var/log/megawerk-install.log 2>&1'
    printf 'curl -fsSL https://raw.githubusercontent.com/%s/main/install/install.sh -o /root/install.sh\n' "$REPO"
    printf 'bash /root/install.sh --set MEGAWERK_PUBLIC_IP=%q' "$ADDRESS"
    printf ' %q' "${INSTALL[@]}"
    echo
} > "$START"

echo "Making the server"
scw instance server create name="$NAME" type="$TYPE" image=ubuntu_noble zone="$ZONE" project-id="$PROJECT" \
    ip="$IP_ID" security-group-id="$GROUP" cloud-init=@"$START" > /dev/null

cat <<DONE

The server is starting and installs MegaWerk by itself, which takes about five minutes.

1. Add this DNS record where you manage the domain:

       $DOMAIN.  A  $ADDRESS

2. Then open https://$DOMAIN and create the first account straight away: whoever does that becomes the owner.

To follow along: ssh root@$ADDRESS tail -f /var/log/megawerk-install.log
DONE
