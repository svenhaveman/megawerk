---
title: Web address and mail domains
description: Use MegaWerk at your own web address, and give your organization's mail addresses your own domain.
section: Admin console
order: 3
---

Your organization can use two kinds of domain of its own, each set up on its own page in the Admin console:

- A **web address**, like `workspace.example.com`, where your team opens MegaWerk. Set it up in **Web address**.
- A **mail domain**, like `example.com`, for everyone's mail addresses (`emma@example.com`). Set it up in **Mail domains**.

You need access to your domain's DNS settings (at your domain registrar or DNS provider) for both. Only owners and admins can change them.

## Use your own web address

![The Web address page](admin-web-address.webp)

1. Open **Admin console** → **Web address**.
2. Type the address, like `workspace.example.com`, and click **Add address**.
3. MegaWerk shows two DNS records to publish. Add both at your DNS provider:

| Type      | Name                                  | Value                               | What it's for                 |
| --------- | ------------------------------------- | ----------------------------------- | ----------------------------- |
| **TXT**   | `_megawerk.` followed by your address | `megawerk-verification=` and a code | Proves the domain is yours    |
| **CNAME** | Your address                          | The target shown on the page        | Sends the address to MegaWerk |

Each name and value has a copy button. Copy them exactly as shown.

4. Click **Check DNS**. The **Found** column ticks each record once MegaWerk can see it.

DNS changes can take a while to show up. For two weeks after you add an address, MegaWerk also looks again by itself every 15 minutes, so you don't have to keep clicking **Check DNS**.

The address has to be a subdomain (like `workspace.example.com`, not `example.com`). An organization can have up to five web addresses.

### What the status means

| Status                                                    | What's happening                                                                                                                                 |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Waiting for the TXT record**                            | MegaWerk can't see the TXT record yet                                                                                                            |
| **Waiting for the CNAME record**                          | The domain is verified, but the address doesn't point to MegaWerk yet                                                                            |
| **Setting up the certificate**                            | The secure (https) certificate for the address is being set up                                                                                   |
| **Live**                                                  | The address works. Click it to open MegaWerk there                                                                                               |
| **The certificate couldn't be set up; check again later** | Something went wrong with the certificate. Click **Check DNS** again later                                                                       |
| **Verified — point your reverse proxy at MegaWerk**       | Self-hosted only: both records are there. Whoever runs your MegaWerk now points the web server (with a certificate) at MegaWerk for this address |

Whoever runs your MegaWerk makes sure the server answers on the address, with a certificate for it.

### What changes on your web address

People can open every app at your own address. Its sign-in page says **Sign in to** and your organization's name. If you've set up [single sign-on](admin-security#single-sign-on), it also puts a **Continue with … sign-in** button (with your organization's name) at the top, which takes people to your identity provider without needing their email address.

### Remove a web address

Click the bin icon next to the address and confirm. MegaWerk stops answering at that address. You can then remove the DNS records.

## Use your own mail domain

Every organization starts with a mail domain that comes with the installation, marked **Set up by MegaWerk: nothing to do.** You can add domains of your own.

![The Mail domains page](admin-mail-domains.webp)

### Add a mail domain

1. Open **Admin console** → **Mail domains**.
2. Under **Add a domain**, type your domain, like `example.com`, and click **Add domain**.
3. MegaWerk lists the DNS records to publish. Add them at your DNS provider.
4. Click **Check DNS**.

The records:

| Record    | Type | What it's for                                                                                 |                 |
| --------- | ---- | --------------------------------------------------------------------------------------------- | --------------- |
| Ownership | TXT  | Proves the domain is yours                                                                    | **Needed**      |
| MX        | MX   | Delivers mail for the domain to MegaWerk                                                      | **Needed**      |
| SPF       | TXT  | Says which servers may send as the domain                                                     | **Recommended** |
| DKIM      | TXT  | Lets receivers check MegaWerk's signature on your mail. The key is made for your domain alone | **Recommended** |
| DMARC     | TXT  | Tells receivers to distrust mail that fails those checks                                      | **Recommended** |

The **Status** column shows **Found** for each record MegaWerk can see, and **Needed** or **Recommended** for the rest. Under the domain's name, MegaWerk says when it last checked. Changes can take a while to show up, so check again later if a record isn't found yet.

The domain is **Verified** as soon as the ownership record is found. Until then it shows **Waiting for DNS**, and MegaWerk doesn't treat the domain as yours. Publish the recommended records too: without them, other mail servers are more likely to send your mail to spam.

If you already receive mail for this domain somewhere else, mail moves to MegaWerk once you change the MX record. Plan that moment.

### Make a domain primary

The **Primary** domain is the one everyone's address is on. To switch:

1. Make sure the domain is **Verified**.
2. Click **Make primary** and confirm.

What happens:

- Everyone's address moves to the new domain: `emma@work.example.com` becomes `emma@example.com`.
- Their old addresses stay on as extra addresses, so mail sent to them still arrives.
- If an address is already taken on the new domain, MegaWerk adds a number (like `emma2@example.com`).
- New group addresses go on the primary domain.
- People keep signing in with the same email address as before.

### Remove a mail domain

Click the bin icon next to the domain and confirm. Addresses on that domain stop receiving mail. You can't remove the primary domain: make another one primary first.
