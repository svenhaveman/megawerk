---
title: Getting started
description: Sign in, find your way between the apps, search everything at once, and learn how organizations, roles and settings work.
section: Getting started
order: 1
---

MegaWerk is a set of apps for working together: Drive, Docs, Sheets, Slides, Mail, Calendar, Meet, Contacts and Tasks. Everyone in your company or team belongs to one **organization**. You share files, calendars and meeting rooms with the people in it.

MegaWerk is open source, and every organization runs it on a server of its own (see [Install your own MegaWerk](self-hosting)). Someone in your company set it up, and you join by invitation. There's also a public demo to try it out.

## Sign in

Go to your organization's MegaWerk address and you'll see **Log in to your account**.

![The sign-in page, with email address, password, Remember me and Sign in with SSO](sign-in.webp)

1. Type your **Email address** and **Password**. Use the address you signed up or were invited with, or your MegaWerk mail address.
2. Tick **Remember me** if you're on your own computer and want to stay signed in.
3. Click **Log in**.

Your organization may sign you out after a number of hours away. Your admins choose how long.

### Forgot your password

Click **Forgot password?** on the sign-in page, type your email address and click **Email password reset link**. Open the email and follow the link to choose a new password. Your organization's password rules apply to the new password too, such as a minimum length. MegaWerk also refuses passwords that are known to have leaked in data breaches elsewhere, unless your organization has turned that check off.

### Sign in with SSO

If your organization uses single sign-on (SSO), you sign in with your company's own sign-in page instead of a MegaWerk password.

![The Sign in with SSO page, with a Work email field and a Continue button](sign-in-sso.webp)

1. On the sign-in page, click **Sign in with SSO**.
2. Type your **Work email** and click **Continue**.
3. Your organization's sign-in page opens. Sign in there, and you come back to MegaWerk signed in.

To go back to signing in with a password, click **Sign in with a password**.

If your organization has its own web address for MegaWerk (for example `work.brightwater.example`), the sign-in page there says **Sign in to** followed by your organization's name. Click **Continue with … sign-in** to go straight to your company's sign-in page. You don't need to type your email first.

Some organizations **require SSO**. Members then can't sign in with a password at all. The organization's owner keeps their password, so there is always a way back in if the SSO connection breaks. Admins set this up in the Admin console (see [Single sign-on](admin-security#single-sign-on)).

### Sign in with 2-step verification

With 2-step verification turned on, MegaWerk asks for a code after your password:

1. Sign in with your email and password as usual.
2. On the **2-step verification** page, open your authenticator app and type the 6-digit **Code** it shows for MegaWerk.
3. Click **Sign in**.

Lost your phone? Click **Lost your phone? Use a recovery code** and type one of the recovery codes you saved when you turned 2-step verification on. Each recovery code works once. To go back, click **Use the code from your app**.

When you sign in with SSO, MegaWerk doesn't ask for its own code. Your company's sign-in page handles extra checks.

### Turn on 2-step verification

1. Open the account menu (your initials, top right) and click **Settings**.
2. Go to **Password and security**.
3. Click **Set up 2-step verification**.
4. Scan the QR code with an authenticator app on your phone. If you can't scan it, type the key shown under **Can't scan it?** into the app instead.
5. Type the 6-digit code the app shows and click **Turn on**.
6. MegaWerk shows 8 recovery codes. Keep them somewhere safe, away from your phone.

On the same page you can make **New recovery codes** or **Turn off** 2-step verification (both ask for your password). If your organization requires 2-step verification, you'll see **Your organization requires 2-step verification.** You can't turn it off. If you didn't have it yet, MegaWerk asks you to set it up before you can do anything else.

MegaWerk emails you when someone signs in to your account from a browser it hasn't seen before. Under **Password and security** you can also see your signed-in devices and sign out of the others (see [See where you're signed in](settings#see-where-youre-signed-in)). For more on 2-step verification, see [Your settings](settings#turn-on-2-step-verification).

## Get an account

### Accept an invitation

The first person to register becomes the owner of the organization. After that, sign-up closes, and everyone else joins by invitation.

1. Open the invitation email and click the link. (If your organization doesn't send email, an admin may give you the link directly.)
2. The page says **Join** followed by the organization's name. Your email address is already filled in.
3. Type **Your name** and a **Password** (twice), and click **Join** followed by the organization's name.

Invitation links expire after 14 days. Ask an admin for a new one if yours has run out.

If you already have a MegaWerk account with that email address, MegaWerk asks you to **Log in**, then open the invitation link again. If you're signed in as someone else, click **Log out and switch account** first.

### On the demo: sign up

1. On the sign-in page, click **Sign up** next to **Don't have an account?**
2. Under **Create your workspace**, fill in:
    - **Company or team name**.
    - **Your team's address**, for example `acme.demo.example.com`. MegaWerk suggests one from your team's name and says whether it's **Available**. If it's taken, click the suggestion or type another. Everyone you invite gets a mail address on it.
    - **Your name**.
    - **Your new mail address**, for example `emma@acme.demo.example.com`. This is your mailbox in MegaWerk Mail.
    - **Email you sign in with**: an address you already have. Password reset links go there, so you can always get back in.
    - A **Password** (twice).
3. Click **Create account**.

You can sign in with either address: the one you signed up with, or your new MegaWerk address.

![The sign-up page](sign-up.webp)

This creates a new organization, and you are its owner. MegaWerk asks you to confirm your email address first: click the link in the email it sends. **Resend verification email** sends another one.

Next, invite your colleagues (see [Invite people](#invite-people)).

The bar at the top says until when your team exists: everything on the demo is deleted after 14 days. See [Try the demo first](self-hosting#try-the-demo-first) for its other limits.

### Invite people

Owners and admins can invite people:

1. Open the account menu and click **Admin console**.
2. On the **Organization** page, under **Invite people**, type the person's email address.
3. Choose **Member** or **Admin**, and click **Send invite**.

They get an email with a link to join (see [Invite people](admin-people#invite-people) for more). Right after you send an invitation, MegaWerk also shows its link once, with a **Copy** button, so you can pass it on yourself if email isn't set up. Pending invitations are listed with the date they expire.

## Find your way around

Every app has the same bar along the top.

- **On the left**: the **Main menu** button (three lines), then the app you're in. Click the app's name to go to its home page.
- **In the middle**: a search box for that app, such as **Search in Drive** or **Search documents**.
- **On the right**: your organization's name, then four buttons: **Search all apps** (the magnifier), **Notifications** (the bell), **Apps** (the grid of dots) and your **Account** menu (your initials).

### Switch between apps

There are two ways, and they list the same apps:

- Click the three lines (**Main menu**) at the top left. A menu slides in from the left with every app, the one you're in highlighted, and links to **Settings**, **Help** and, for admins, the **Admin console**. Click one to open it. To close the menu without choosing, press **Esc** or click next to it. On a phone this is the quickest way around.
- Click the grid of dots (**Apps**) at the top right. A panel opens with every app. Click one to open it.

![The main menu open over Drive, with every app and links to Settings, Admin console and Help](app-drawer.webp)

![The app launcher open over Drive, with Drive, Docs, Sheets, Slides, Calendar, Mail, Meet, Contacts and Tasks](app-launcher.webp)

| App                  | What it's for                                        |
| -------------------- | ---------------------------------------------------- |
| [Drive](drive)       | Storing, sharing and finding files and folders       |
| [Docs](docs)         | Writing documents together                           |
| [Sheets](sheets)     | Spreadsheets, with formulas, charts and pivot tables |
| [Slides](slides)     | Presentations                                        |
| [Calendar](calendar) | Events, invitations, rooms and booking pages         |
| [Mail](mail)         | Email                                                |
| [Meet](meet)         | Video meetings                                       |
| [Contacts](contacts) | People you're in touch with                          |
| [Tasks](tasks)       | To-do lists                                          |

### Search across all apps

The search box in the middle of the top bar searches the app you're in. To search everything at once, click the magnifier (**Search all apps**) on the right of the top bar.

![Search results for "harbor", grouped into Drive, Mail, Calendar, Contacts and Tasks](search.webp)

Type at least two characters and press Enter. Results are grouped by app, with the matching words in bold:

- **Drive**: file and folder names, and the words inside documents, spreadsheets and presentations.
- **Mail**: your messages, except those in Trash and Spam.
- **Calendar**: events in calendars whose details you can see, and events you're invited to. Private events stay private.
- **Contacts** and **Tasks**: your own.

Each app shows its best matches (up to 8). Click a result to open it where it lives, for example the document in Docs or the conversation in Mail. You only ever see things you already have access to.

### Notifications

The bell in the top bar tells you when something needs your attention. A red number shows how many notifications you haven't read yet. It updates by itself every minute.

![The notifications under the bell](notifications.webp)

You get a notification when:

- someone shares a file, folder, document, spreadsheet or presentation with you, or with a group you're in
- someone comments on your work, replies to you, or mentions you with @
- a colleague invites you to an event, or changes or cancels it
- someone books time on one of your booking pages, or cancels a booking
- a colleague asks for access to something you own

Click the bell to see the list. Unread notifications are highlighted. Click one to go straight to the thing it's about; it's marked as read. **Mark all as read** clears them all at once.

Most of these also arrive by email.

### The account menu

Click your initials in the top right corner. The menu shows your name and email address, and:

![The account menu](account-menu.webp)

- **Settings**: your personal settings (see [Where to find your settings](#where-to-find-your-settings)).
- **Admin console** (for owners and admins) or **Organization** (for members).
- **Help**: these help pages, in a new tab.
- **Source code**: MegaWerk's source code. MegaWerk is open source under the AGPL license, which means anyone using it over the internet must be able to get the code.
- **Log out**.

## Organizations and roles

Everyone in MegaWerk belongs to an organization, such as your company. Within it, each person has one of three roles.

| Role       | Who                                     | What they can do                                                                                                                  |
| ---------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Owner**  | The person who created the organization | Everything an admin can do. The owner can't be removed or have their role changed, and keeps their password when SSO is required. |
| **Admin**  | People an owner or admin made admin     | Use every app, invite and remove people, and manage the organization in the Admin console.                                        |
| **Member** | Everyone else                           | Use every app, share with colleagues, and see the organization's name and members.                                                |

Admins change roles in the Admin console (see [Roles: owner, admin and member](admin-people#roles-owner-admin-and-member)). These roles are about the organization. Who can open or change a particular file is set separately, when it's shared (see [Share files and folders](drive#share-files-and-folders)).

When you share in Drive, Docs, Sheets or Slides, you share with people and groups in your own organization. Admins can also allow links that anyone can open (see [Share with anyone who has the link](drive#share-with-anyone-who-has-the-link)).

## Where to find your settings

### Your own settings

Open the account menu and click **Settings**. Your personal settings are:

| Page                      | What's there                                                                      |
| ------------------------- | --------------------------------------------------------------------------------- |
| **Profile**               | Your name and email address, **Download your data**, and deleting your account    |
| **Password and security** | Your password, 2-step verification, and the devices you're signed in on           |
| **Appearance**            | **Light**, **Dark** or **System**                                                 |
| **Mail apps**             | Server details and app passwords for using your MegaWerk mail in another mail app |

See [Your settings](settings) for the details. Some apps also have their own settings, such as Mail and Calendar. You'll find those inside the app.

### The Admin console

Owners and admins manage the organization in the Admin console: open the account menu and click **Admin console**. It has pages for **Organization**, **Users**, **Groups**, **Security**, **Single sign-on**, **Storage**, **Web address**, **Mail domains**, **Meet**, **Rooms** and the **Audit log**. These help pages explain them:

- [Organization, users and groups](admin-people)
- [Security and single sign-on](admin-security)
- [Storage](admin-storage)
- [Web address and mail domains](admin-domains)
- [Meet usage, rooms and audit log](admin-meet-rooms-audit)

Members see **Organization** in the account menu instead. It shows the organization's name and members, and the meeting rooms.
