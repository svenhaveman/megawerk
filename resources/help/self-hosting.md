---
title: Install your own MegaWerk
description: Run MegaWerk on a server of your own with one command, and what the demo is for.
section: Getting started
order: 2
---

MegaWerk is free, open source software. You run it on a server of your own, so your files, mail and meetings stay with you. There's nothing to buy: every feature is in the version you install.

## What you need

- **A server** with Ubuntu or Debian, at least 4 GB of memory and 40 GB of disk. Any provider will do, or a machine of your own.
- **A web address** for it, such as `work.example.com`, and access to that domain's DNS settings.
- **Open ports** in the provider's firewall: 80, 443 and 7881 (TCP), and 443 and 7882 (UDP). The last two carry the sound and picture of meetings.

## Install it

1. Add a DNS record of type **A** for your web address, pointing at the server's IP address.
2. Sign in to the server and run the installer.
 <!-- if source -->

```bash
curl -fsSL {install} | sudo bash
```

3. It asks for your web address, installs Docker if it isn't there, and starts MegaWerk. That takes a few minutes. The secure (https) certificate is arranged for you.
4. Open your web address and create the first account. That person becomes the owner of the organization; everyone else joins by invitation (see [Invite people](getting-started#invite-people)).

The source code and the full guide are on [GitHub]({source}): mail on your own domain, backups, updates, object storage, and a script that makes a server at Scaleway and installs MegaWerk on it.

<!-- else -->

3. It asks for your web address, installs Docker if it isn't there, and starts MegaWerk. That takes a few minutes. The secure (https) certificate is arranged for you.
4. Open your web address and create the first account. That person becomes the owner of the organization; everyone else joins by invitation (see [Invite people](getting-started#invite-people)).

The installer and the full guide come with MegaWerk's source code, which is about to be published.

<!-- end -->

## Update it

Run the installer again. It downloads the newest version and keeps your settings and everything people made.

## Try the demo first

On the demo you can look around before you install anything. Sign up, confirm your email address, and invite a few colleagues to hold a meeting or write a document together. It has limits:

- Everything is deleted 14 days after your team signs up. Don't keep anything there that you want to keep.
- A team has up to 5 people, with 250 MB of storage each.
- Meetings last up to 30 minutes, with up to 6 people.
- Mail only goes to other people on the demo.
- Files can't be shared with anyone who has the link.

The version you install has none of these limits.

## Who makes MegaWerk

The people who use it. MegaWerk is published under the AGPL-3.0 license: anyone may use, change and share it, as long as changed versions stay open too. There's no company selling it and no paid support. Questions, bug reports and improvements are welcome where the source code lives.
