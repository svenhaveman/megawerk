# MegaWerk on Scaleway, without a server

This Terraform set-up runs MegaWerk on Scaleway's serverless containers, with a managed database and object storage. It scales by itself, and costs more than one server. For most teams, [one server](self-hosting.md) is simpler.

Run the commands from the root of this repository.

## Deploy

You need a Scaleway project and an API key (IAM → API keys), plus Docker and Terraform installed locally.

```bash
export SCW_ACCESS_KEY=… SCW_SECRET_KEY=… SCW_DEFAULT_PROJECT_ID=…
cp infra/terraform/terraform.tfvars.example infra/terraform/terraform.tfvars
./infra/deploy.sh
```

This creates:

- the bucket
- PostgreSQL on a private network
- a container registry
- the autoscaling container
- an IAM application scoped to Object Storage
- optionally, outgoing email through Scaleway Transactional Email (set `mail_domain`, then add the DNS records from the `mail_dns_records` output)
- a once-a-minute trigger that runs Laravel's scheduler (`POST /internal/schedule`): it sends scheduled mail and wakes snoozed conversations
- optionally, a mail server for incoming mail (`mail_server = true`, `mail_hostname`, `mailbox_domain`): Postfix on a small Instance that refuses unknown addresses while the sender is connected and hands everything else to MegaWerk, which checks SPF, DKIM and DMARC itself. Add the records from the `mail_server_dns_records` output (the A record, the MX, and the DKIM key MegaWerk signs outgoing mail with), then set `mail_reverse_dns = true` and apply again. It only receives, so Scaleway's block on outgoing port 25 doesn't matter
- optionally, access for desktop and phone mail apps (`mail_apps = true`, with the mail server): IMAP on 993 and SMTP submission on 465 at `mail_hostname`, both TLS-only with a Let's Encrypt certificate, served by the app's own image (`php artisan mail:serve imap|smtp`). People sign in with an app password from Settings → Mail apps

Real-time collaboration runs as a second container. It's switched on automatically once you set `domain`; without a domain, Docs works in single-editor mode.

Set `edition` in `terraform.tfvars` to choose between invite-only (`self-hosted`, the default) and open sign-up (`cloud`).

Every later `./infra/deploy.sh` builds, pushes and rolls out a new image tag.

To use a custom domain, set `domain` in `terraform.tfvars`, point a CNAME at the `container_domain` output, and deploy again.

If Scaleway hosts the domain's DNS, Terraform writes the record itself. Add the domain under Domains and DNS as an external domain, point its nameservers at Scaleway, and set `dns_zone` (for example `dns_zone = "example.com"` with `domain = "example.com"`). One deploy then creates the container, the DNS record and the link between them. That also works for a domain's root, such as `example.com`: the record is an ALIAS there, because a root can't hold a CNAME. A root domain also gets `www`, which sends people on to the address itself.

Terraform state lives in a private, versioned Object Storage bucket in your project (`<name>-tfstate-<first 8 characters of the project id>`, or set `TF_STATE_BUCKET`). `deploy.sh` creates it on the first run, so a deploy from your laptop and one from CI work on the same state. To run Terraform by hand, initialise it the same way: `AWS_ACCESS_KEY_ID=$SCW_ACCESS_KEY AWS_SECRET_ACCESS_KEY=$SCW_SECRET_KEY terraform init -backend-config="bucket=<name>"`.

## Take it down

Run `./infra/destroy.sh`. It deletes everything Terraform made, **the database and every file in Drive included, with no undo**. DNS records you added by hand, and what the app added outside Terraform (organizations' own domains in Transactional Email), stay. A later deploy builds it all again, empty.

## The platform console

With `MEGAWERK_EDITION=cloud` or `demo`, the people who run the service have a console of their own at `/platform`, apart from each organization's Admin console. It has:

- **Overview:** how many organizations and people there are, storage used, mail sent and received and meetings held over the last 30 days, and new organizations per day or month.
- **Outgoing mail**, when it goes through Scaleway Transactional Email (TEM):
  - each domain in TEM, with its status and the team it belongs to, and how many are used against the plan's limit;
  - a warning from one place left, and at the limit, the teams whose domains are waiting to send;
  - emails sent this month against the free ones, with an estimate of the cost beyond them.

  The figures come from Scaleway's API (`project-consumption`, `offer-subscriptions`, `domains`) and are cached for 5 minutes. When Scaleway can't be reached, the console shows its last answer, or MegaWerk's own records before there is one, and says which it is. The plan's limits are in `config/megawerk.php` (`mail.tem`: `SCW_TEM_PLAN`, `SCW_TEM_DOMAIN_LIMIT`, `SCW_TEM_FREE_EMAILS`, `SCW_TEM_PRICE_PER_THOUSAND`). Scaleway's own answer wins when it names the plan.
- **Organizations:** everyone who signed up, with owner, people, team mail domain, storage and when someone last used it. Search by name, owner or domain, sort by any column, and open one for its people, domains and use.
- **Sign-ups:** a switch to pause them. While they're paused, `/register` says so instead of showing the form, the sign-up buttons on the home page lead to signing in, and the sign-up endpoints refuse. Invitations keep working. The setting lives in the database (`platform_settings`), so it holds across deploys.

Who gets in is set by `MEGAWERK_PLATFORM_ADMINS`: the sign-in addresses of the operators, comma-separated (Terraform: `platform_admins`). Their address must be confirmed. An operator who never confirmed theirs is asked to first, so nobody can sign up with a listed address to get in. They find the console under their account menu. To everyone else, and on self-hosted installs, `/platform` doesn't exist (404).
