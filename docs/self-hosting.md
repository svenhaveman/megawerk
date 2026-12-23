# Running MegaWerk on your own server

One server, one command, Docker Compose. For a few dozen people that's all you need. For more, or to run without a server to look after, there's a [Terraform set-up for Scaleway](scaleway-serverless.md) with autoscaling containers and a managed database.

## What you need

- Ubuntu 22.04 or newer, or Debian 12 or newer, on x86-64 or ARM64, with at least 4 GB of memory and 40 GB of disk
- a web address, such as `work.example.com`, with an **A** record pointing at the server
- these ports open in the provider's firewall:

| Port        | For                                                                 |
| ----------- | ------------------------------------------------------------------- |
| 80, 443 TCP | the app; port 80 is also how Let's Encrypt checks the address       |
| 443 UDP     | the app over HTTP/3 (optional)                                      |
| 7882 UDP    | sound and picture in meetings                                       |
| 7881 TCP    | the same, for people whose network blocks UDP                       |
| 25 TCP      | receiving mail, if you do ([below](#mail))                          |
| 465, 993 TCP | mail apps on phones and computers, if you use MegaWerk's mail      |

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/svenhaveman/megawerk/main/install/install.sh | sudo bash
```

It asks for the web address, installs Docker if needed, writes `/opt/megawerk` and starts everything. To skip the questions, pass the answers: `| sudo bash -s -- --domain work.example.com --email you@example.com`. `--help` lists every option. You can read [the script](../install/install.sh) first; it's short.

Then open the address and **create the first account straight away**: whoever does that becomes the owner. After that, sign-up is closed and people join by invitation.

### At Scaleway

[`install/scaleway.sh`](../install/scaleway.sh) makes a server, an IP address and the firewall rules with Scaleway's command line tool, and installs MegaWerk on it:

```bash
curl -fsSL https://raw.githubusercontent.com/svenhaveman/megawerk/main/install/scaleway.sh | bash -s -- --domain work.example.com
```

It shows what it will make and asks before it makes anything. You need [`scw`](https://github.com/scaleway/scaleway-cli), signed in with `scw init`.

### From this source code

`sudo ./install/install.sh --build` builds the images from your checkout instead of downloading them. That's the way to run your own changes. If others use your changed version, set `MEGAWERK_SOURCE_URL` to where they can find its source: the AGPL asks for that.

## Settings

Everything is in `/opt/megawerk/.env`, which only root can read. Change a setting with the installer, which also restarts what needs it:

```bash
sudo bash /opt/megawerk/install.sh --set DRIVE_DEFAULT_QUOTA=53687091200
```

[`.env.example`](../.env.example) describes the app's settings. **Keep a copy of `.env` somewhere safe**: without its `APP_KEY`, encrypted data in a backup can't be read.

**A second address**, such as `www`, goes in a file of its own that updates leave alone. Add its DNS record, put this in `/opt/megawerk/caddy.d/www.caddy`, and run `docker compose restart caddy` in `/opt/megawerk`:

```
www.example.com {
	redir https://example.com{uri} permanent
}
```

## Mail

**Sending.** MegaWerk needs an SMTP service to send mail outside your organization, including invitations and password resets. Most cloud providers block sending mail directly, so use a relay such as Scaleway Transactional Email, or your current mail provider's SMTP server:

```bash
sudo bash /opt/megawerk/install.sh --set MAIL_MAILER=smtp --set MAIL_HOST=smtp.example.com --set MAIL_PORT=587 \
  --set MAIL_USERNAME=... --set MAIL_PASSWORD=... --set MAIL_FROM_ADDRESS=no-reply@example.com
```

Without it everything else works; an invitation then shows its link, for you to pass on.

**Receiving**, so people have mailboxes on your own domain:

```bash
sudo bash /opt/megawerk/install.sh --mail example.com
```

This starts a mail server on port 25 and IMAP and SMTP for mail apps, and prints the DNS records to add. Once you change the MX record, **all mail for that domain comes to MegaWerk**, so make everyone's account first, or start with a subdomain.

## Backups

Two things hold your data: the database and the files. This puts both, with your settings, in one folder:

```bash
cd /opt/megawerk && mkdir -p backup
docker compose exec -T postgres pg_dump -U megawerk -Fc megawerk > backup/database.dump
docker compose run --rm -T --no-deps --entrypoint tar app -C /var/www/html/storage/app -cz . > backup/files.tar.gz
cp .env backup/
```

Copy that folder to another machine, and run it every night with cron. To restore on a new server: install MegaWerk, put your old `.env` in `/opt/megawerk`, and run the installer again. Then:

```bash
cd /opt/megawerk && docker compose stop app scheduler collab
docker compose exec -T postgres pg_restore -U megawerk -d megawerk --clean --if-exists < backup/database.dump
docker compose run --rm -T --no-deps --entrypoint tar app -C /var/www/html/storage/app -xz < backup/files.tar.gz
docker compose up -d
```

(The database password is set when the database is first made. If the new server had already started with another one, remove its empty volume first: `docker compose down && docker volume rm megawerk_database`.)

## Updates

Run the installer again: `sudo bash /opt/megawerk/install.sh`. It downloads the newest version and updates the database by itself. `--version v1.2.0` picks a version. Make a backup first.

## Files in object storage

By default files are on the server's disk, and an upload can be 2 GB (`MEGAWERK_MAX_UPLOAD_MB`). With S3-compatible storage they go straight from the browser to the bucket, and the server's disk stops being the limit. Allow `GET`, `PUT` and `HEAD` from your web address in the bucket's CORS rules, and set:

```bash
sudo bash /opt/megawerk/install.sh --set DRIVE_DISK=s3 --set AWS_BUCKET=... --set AWS_DEFAULT_REGION=nl-ams \
  --set AWS_ENDPOINT=https://s3.nl-ams.scw.cloud --set AWS_ACCESS_KEY_ID=... --set AWS_SECRET_ACCESS_KEY=...
```

Do this before people add files: existing ones stay where they are. Recording meetings also needs object storage, and LiveKit Egress; the [Terraform set-up](scaleway-serverless.md) includes both, this one doesn't yet.

## When something doesn't work

```bash
cd /opt/megawerk
docker compose ps              # is everything up?
docker compose logs app caddy  # what went wrong?
```

- **The browser says the connection isn't secure:** the certificate isn't there yet. Check that the A record points at the server and that port 80 is open; `docker compose logs caddy` says what Let's Encrypt answered.
- **Meetings connect but stay silent or black:** UDP 7882 and TCP 7881 aren't open, or `MEGAWERK_PUBLIC_IP` in `.env` isn't the address people reach the server at.
- **You forgot the owner's password and there's no outgoing mail:** `docker compose exec app php artisan tinker --execute="App\Models\User::where('email','you@example.com')->first()->update(['password' => 'a-new-password'])"`.

## A public demo

`MEGAWERK_EDITION=demo` is what the public demo runs: open sign-up, limits on people, storage and meetings, no mail to the outside world, and everything deleted after two weeks. It needs `MAIL_MAILER=smtp`, because people confirm their address, and `MEGAWERK_MEET_AUTO_CREATE=false`. The limits are in [`config/demo.php`](../config/demo.php). `MEGAWERK_EDITION=cloud` is the same without the limits, for running MegaWerk for several organizations at once; `MEGAWERK_PLATFORM_ADMINS` lists who can open its console at `/platform`.
