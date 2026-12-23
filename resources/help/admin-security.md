---
title: Security and single sign-on
description: Every setting on the Security page, and signing in through your own identity provider with OpenID Connect or SAML.
section: Admin console
order: 2
---

Two pages in the Admin console decide how people sign in and what may leave the organization: **Security** and **Single sign-on**. Only owners and admins can open them. Every change is recorded in the [audit log](admin-meet-rooms-audit#audit-log).

![The Security page](admin-security.webp)

## The Security page

Open **Admin console** → **Security**, change what you need, and click **Save** at the bottom. The settings apply to everyone in the organization.

| Setting                                                      | What it does                                                       | Default               |
| ------------------------------------------------------------ | ------------------------------------------------------------------ | --------------------- |
| **Require 2-step verification**                              | Everyone must use 2-step verification                              | Off                   |
| **Minimum password length**                                  | The shortest new password accepted, 8 to 128 characters            | 8                     |
| **Refuse known-breached passwords**                          | New passwords that appear in known data breaches are refused       | On                    |
| **Sign out after (hours away)**                              | Signs people out after this many hours without using MegaWerk      | 0 (never)             |
| **Only from these networks**                                 | The Admin console can only be used from these IP addresses         | Empty (from anywhere) |
| **Allow links for anyone**                                   | Files and folders may be shared with anyone who has the link       | On                    |
| **Allow automatic forwarding outside the organization**      | People may forward their mail automatically to addresses elsewhere | On                    |
| **Let people outside the organization ask to join meetings** | Guests with a meeting link can knock to join                       | On                    |
| **Let hosts record meetings**                                | Hosts may record meetings into Drive                               | On                    |
| **Allow mail and calendar apps**                             | Mail, calendar and contacts apps may sign in with app passwords    | On                    |
| **Allow AI assistants (MCP)**                                | People may connect Claude and other assistants to read their files | Off                   |

### Require 2-step verification

Tick **Require 2-step verification** to make everyone use an authenticator app as well as their password. Under the setting, MegaWerk lists who hasn't set it up yet (or says **Everyone has set it up.**).

Set it up for yourself first, in **Settings** → **Password and security**; the page reminds you if you haven't. Once it's required:

- People without 2-step verification are taken to **Password and security** the next time they use MegaWerk, and set it up before they can do anything else.
- Nobody can turn it off for themselves.
- People who sign in with single sign-on aren't asked for a MegaWerk code: your identity provider does that check.

How people set it up is described in [Turn on 2-step verification](settings#turn-on-2-step-verification).

### Minimum password length

Applies to new passwords: when someone changes their password, resets a forgotten one, or joins by invitation. Existing passwords keep working until they're changed.

### Refuse known-breached passwords

When someone picks a new password, MegaWerk checks it against passwords leaked in data breaches (the page names the service it uses) and refuses ones that are known. The password itself never leaves MegaWerk: only the first five characters of a scrambled form of it are sent, so the service can't tell what the password is.

A self-hosted MegaWerk that runs without internet access may have this check switched off for the whole installation. The setting doesn't appear then.

### Sign out after (hours away)

Type a number of hours. Anyone who hasn't used MegaWerk for that long is signed out and signs in again. **0** keeps people signed in for as long as their browser keeps them signed in. The highest value is 8760 (a year).

### Only from these networks (the Admin console)

To allow the Admin console only from your office or VPN, type one IP address or range per line, like `203.0.113.0/24`. IPv4 and IPv6 both work, up to 50 lines. Leave the box empty to allow it from anywhere.

- The page shows **Your address now**, so you can add it.
- A list that leaves out your own address is refused, so you can't lock yourself out.
- From anywhere else, Admin console pages show a message instead. The apps themselves keep working from everywhere.

### Allow links for anyone

When this is off, nobody can share a file or folder with "anyone who has the link". Links that were made before stop working for good: turning the setting on again doesn't bring them back.

### Allow automatic forwarding outside the organization

When this is off, people can't set up automatic forwarding to addresses outside the organization, and existing forwarding to such addresses stops. Forwarding to colleagues always works. See [Mail](mail) for how forwarding is set up.

### Meetings: guests and recording

- **Let people outside the organization ask to join meetings**: guests with a meeting link can knock, and a host lets them in. When it's off, only people in the organization can join.
- **Let hosts record meetings**: recordings go into the Drive of whoever starts them, and everyone in the meeting sees that it's being recorded. When it's off, nobody can start a recording.

See [Meet](meet) for how this looks in a meeting.

### Allow mail and calendar apps

When this is off, mail, calendar and contacts apps can't sign in (IMAP, SMTP, CalDAV and CardDAV), existing app passwords stop working, and people can't make new ones. Turn it back on and the existing app passwords work again. See [Mail apps](settings#mail-apps).

### Allow AI assistants (MCP)

When this is on, people may connect Claude and other AI assistants that search and read the documents, spreadsheets, presentations and files they can open in this organization. Assistants can't change or share anything. It's off until you turn it on. When you turn it off, every connected assistant stops on its next request; turn it back on and they work again. See [AI assistants](ai-assistants).

## Single sign-on

With single sign-on (SSO), people sign in through your organization's identity provider instead of with a MegaWerk password. MegaWerk supports **OpenID Connect** and **SAML**, which most identity providers offer.

![The Single sign-on page](admin-sso.webp)

Only people who are already members of your organization can sign in this way. Invite people first, using the same email address they have at your identity provider. Signing in with SSO doesn't create accounts.

Open **Admin console** → **Single sign-on** and pick **OpenID Connect** or **SAML** at the top. The page then walks you through three steps.

### Set up OpenID Connect

1. **In your identity provider**: create an app (sometimes called a client or application) for MegaWerk. Copy the **Redirect URI (sign-in callback)** from the page into it.
2. **From your identity provider**: paste what it gives you:
    - **Issuer URL**: the provider's address, starting with https://
    - **Client ID**
    - **Client secret**: once it's saved, the box says **Saved — type a new one to replace it**. Leave it empty to keep the saved one.
3. **Turn it on**: tick **Allow signing in with SSO** and click **Save**.

When you save with SSO allowed, MegaWerk checks that an OpenID Connect provider answers at the issuer URL. If none does, you see an error and nothing changes.

### Set up SAML

1. **In your identity provider**: create a SAML app for MegaWerk with the two values from the page:

    - **Entity ID (audience) and metadata**
    - **ACS URL (reply URL)**

    Set the Name ID to the person's email address, and have the provider sign the response or the assertion.

2. **From your identity provider**: paste:
    - **Identity provider entity ID (issuer)**
    - **Sign-in URL (SSO URL)**, starting with https://
    - **Signing certificate** (PEM, starting with `-----BEGIN CERTIFICATE-----`, or plain base64)
3. **Turn it on**: tick **Allow signing in with SSO** and click **Save**.

### How people sign in with SSO

Step 3 on the page shows the address people can use to sign in with SSO. They can also click **Sign in with SSO** on the sign-in page, type their **Work email** and click **Continue**. MegaWerk sends them to your identity provider, and back again once it's done.

If you've set up your own [web address](admin-domains#use-your-own-web-address), its sign-in page names your organization and puts a **Continue with … sign-in** button (with your organization's name) at the top. On the next page the work email is optional: **Continue** goes straight to your identity provider.

Your identity provider takes care of 2-step verification for people who sign in this way, so MegaWerk doesn't ask for its own code.

### Require SSO

With **Allow signing in with SSO** on, passwords keep working too. To make SSO the only way in, tick **Require SSO** and click **Save**.

- Members can't sign in with a password any more. If they try, they're told to use **Sign in with SSO**.
- **Owners still can**, so you have a way back in if your identity provider has trouble.

Try signing in with SSO yourself before you turn this on.

### Turn SSO off

Untick **Allow signing in with SSO** and click **Save**. People sign in with their MegaWerk passwords again. Anyone who no longer remembers theirs can use **Forgot password?** on the sign-in page.
