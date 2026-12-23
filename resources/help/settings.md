---
title: Your settings
description: Your profile, password and 2-step verification, signed-in devices, appearance, mail and calendar apps, and downloading your data.
section: Your settings
order: 1
---

Your settings are yours alone: your name, how you sign in, how MegaWerk looks, and the passwords your mail and calendar apps use. To open them, click your initials in the top-right corner and choose **Settings**.

The settings have five pages down the left: **Profile**, **Password and security**, **Appearance**, **Mail apps** and **Connected apps** (AI assistants such as Claude, see [AI assistants](ai-assistants)). Below them, **Admin console →** (or **Your organization →** if you're a member) takes you to your organization's settings. See [Organization, users and groups](admin-people) for what's there.

![Settings, with the Profile page open](settings-profile.webp)

## Change your name or email address

1. Open **Settings** → **Profile**.
2. Change **Name** or **Email address**.
3. Click **Save**.

Your name is what colleagues see on shared files, in mail and in meetings. The email address here is the one you sign in with. Your MegaWerk Mail address comes from your organization's mail domain and is managed by your admins (see [Web address and mail domains](admin-domains)).

## Download your data

You can download everything you have in your current organization as one zip file, in open formats.

1. Open **Settings** → **Profile**.
2. Under **Download your data**, click **Download your data**.

The zip holds:

| Folder or file            | What's in it                                                                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Drive**                 | Your files and folders. Documents as web pages (.html), spreadsheets as Excel files (.xlsx), presentations as JSON, and other files as they are |
| **Mail/mail.mbox**        | All your mail, as mbox, which most mail apps can import                                                                                         |
| **Calendar**              | One .ics file per calendar                                                                                                                      |
| **Contacts/contacts.vcf** | Your address book, as vCard                                                                                                                     |
| **Tasks/tasks.json**      | Your task lists                                                                                                                                 |
| **README.txt**            | What's in the zip, and anything that had to be left out                                                                                         |

Only files you own are included, not files others shared with you, and not what's in your trash. If you belong to more than one organization, you get the data of the one you're using now. Downloads are noted in your organization's audit log.

## Delete your account

At the bottom of **Profile**, **Delete account** removes your account and everything in it, for good. Click **Delete account**, type your password and confirm. This can't be undone, so download your data first if you might need it.

## Change your password

![Password and security](settings-password.webp)

1. Open **Settings** → **Password and security**.
2. Type your **Current password**, then the **New password** twice (**Confirm password**).
3. Click **Save password**.

The page tells you the shortest password your organization accepts (at least 8 characters, or more if your admins set a longer minimum). Unless your organization has turned it off, MegaWerk also refuses passwords that are known from data breaches. A long, random password is best.

If you've forgotten your password, click **Forgot password?** on the sign-in page instead.

If your organization signs in with single sign-on, you sign in through your organization's own sign-in page and may not need a MegaWerk password at all. See [Security and single sign-on](admin-security#single-sign-on).

## Turn on 2-step verification

With 2-step verification on, signing in takes your password and a 6-digit code from an authenticator app on your phone. Someone who learns your password still can't get in without your phone.

![Setting up 2-step verification: the QR code to scan](settings-2fa-setup.webp)

1. Install an authenticator app on your phone, if you don't have one.
2. Open **Settings** → **Password and security**.
3. Under **2-step verification**, click **Set up 2-step verification**.
4. Scan the QR code with your authenticator app. If you can't scan it, type in the key shown under **Can't scan it? Enter this key** instead.
5. Type the 6-digit code the app shows and click **Turn on**.
6. MegaWerk shows 8 **recovery codes**. Keep them somewhere safe, away from your phone, then click **I've saved them**.

If the code isn't accepted, check that the time on your phone is set automatically, then try again.

Once it's on, the page says **On** and how many recovery codes you have left.

### Sign in with 2-step verification

After your password, MegaWerk asks for the code. Open your authenticator app and type the 6-digit code for MegaWerk.

Lost your phone? Click **Lost your phone? Use a recovery code** and type one of your recovery codes. Each code works only once.

### Get new recovery codes

If you've used most of your codes, or think someone has seen them, make new ones: type your password in the box under **2-step verification** and click **New recovery codes**. The old codes stop working straight away.

### Turn off 2-step verification

Type your password and click **Turn off**. If your organization requires 2-step verification, there's no **Turn off** button, and the page says **Your organization requires 2-step verification.**

When your organization requires it and you haven't set it up yet, MegaWerk takes you to **Password and security** the next time you use it, and you set it up before you can carry on.

If you sign in with single sign-on, your organization's identity provider does this check instead, so MegaWerk doesn't ask for a code.

## See where you're signed in

Under **Your devices** on **Password and security**, you see every browser that's signed in to your account now: the browser and the system it runs on, the IP address and when it was last active. The one you're using is marked **This device**.

### Sign out of other devices

If you've lost a laptop or signed in on a shared computer, sign out everywhere else:

1. Under **Your devices**, type your password.
2. Click **Sign out of other devices**.

Every other browser is signed out. The one you're using stays signed in. Mail and calendar apps are signed in with app passwords instead; to sign one of those out, revoke its app password (see [Remove an app's access](#remove-an-apps-access)).

### Emails about new sign-ins

When someone signs in to your account from a browser that hasn't been used with it before, MegaWerk emails you: **New sign-in to your MegaWerk account**, with the browser, the IP address and the time. If it was you, there's nothing to do. If it wasn't, change your password and sign out of your other devices straight away. The **Check your security** button in the email takes you to **Password and security**.

Your admins can also sign you out everywhere, for example if you lose your phone.

## Choose light or dark

![Appearance settings](settings-appearance.webp)

Open **Settings** → **Appearance** and pick:

- **Light**
- **Dark**
- **System**: follows your computer or phone's own setting

The choice is saved in the browser you're using, so you can pick differently on each device.

## Mail apps

You can use MegaWerk in the mail, calendar and contacts apps on your computer and phone: desktop mail apps, the built-in mail, calendar and contacts apps on phones and computers, and others that use the standard protocols (IMAP and SMTP for mail, CalDAV for calendars, CardDAV for contacts).

These apps don't use your MegaWerk password. Each one signs in with its own **app password**, so you can sign one app out without touching the others.

![Mail apps settings](settings-mail-apps.webp)

### What the Mail apps page shows

Open **Settings** → **Mail apps**. At the top you see the settings to type into your app:

| Setting                  | What to use                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| **User name**            | Your MegaWerk Mail address. Any other addresses that reach you are listed under it            |
| **Incoming mail (IMAP)** | The server name shown, port 993, SSL/TLS                                                      |
| **Outgoing mail (SMTP)** | The server name shown, port 465, SSL/TLS, signing in with the same user name and app password |

Each value has a copy button beside it. Use the server names and ports exactly as the page shows them.

If the page says **Mail apps aren't switched on for this MegaWerk yet. Ask whoever runs it.**, mail apps aren't available on your MegaWerk yet. On a self-hosted MegaWerk, ask the person who runs it.

### Make an app password

1. Under **App passwords**, type a name for the app in **App name**, such as "Phone mail" or "Laptop calendar".
2. Click **Create app password**.
3. The password appears once, in a green box. Type or paste it into your app straight away: it isn't shown again.

An app password is 16 letters. You can type it with or without the spaces. Make one per app or device.

Your list of app passwords shows when each was made and when it was last used (or **not used yet**).

### Set up mail (IMAP and SMTP)

In your mail app, add a new account and choose the manual or "other" set-up, then fill in:

- **Email address** and **user name**: your MegaWerk Mail address, as shown under **User name**
- **Password**: the app password you just made
- **Incoming server (IMAP)**: the server name from the page, port 993, SSL/TLS
- **Outgoing server (SMTP)**: the server name from the page, port 465, SSL/TLS, with sign-in on, using the same user name and app password

In the app, your labels appear as folders, next to Inbox, Starred, Important, Sent, Drafts, All Mail, Spam and Trash. Deleting a message from the Inbox archives it; deleting it from Trash removes it for good. You can send from your own address or any of your other addresses.

On the demo, mail sent from an app to people outside the demo isn't delivered, just as in the webmail.

### Set up calendars and contacts (CalDAV and CardDAV)

Calendar and contacts apps sign in the same way:

- **Server**: the web address you open MegaWerk at (the address in your browser's address bar). Most apps find your calendars and contacts from that address by themselves; if yours asks for a full address, add `/dav/` to the end, like `https://workspace.example.com/dav/`
- **User name**: your MegaWerk Mail address
- **Password**: an app password

Your calendars and events, and your contacts, then stay in step both ways. See [Calendar](calendar) and [Contacts](contacts) for what syncs.

### Remove an app's access

Click the bin icon next to an app password and confirm. That app is signed out at once and can't sign in again with that password. Do this when you lose a phone, stop using an app, or think a password has leaked.

### If an app can't sign in

- Check you used an app password, not your MegaWerk password.
- Check the user name is your full MegaWerk Mail address.
- After too many wrong passwords, MegaWerk refuses sign-ins from that app for a while. Wait a few minutes and try again with the right password.
- Your organization can turn mail and calendar apps off. Then app passwords stop working and you can't make new ones. Ask your admin.
