---
title: Organization, users and groups
description: Your organization's name, inviting people, roles, managing users (suspend, delete, sign out, download their data) and groups.
section: Admin console
order: 1
---

The Admin console is where owners and admins look after the organization: who's in it, how they sign in, storage, domains and more. Open it from the account menu (your initials in the top-right corner) → **Admin console**, or from **Admin console →** in your settings.

Members see a smaller version called **Organization**: the organization's name, the list of members, and the rooms people can book.

![The Admin console, with the Organization page open](admin-organization.webp)

## Roles: owner, admin and member

Everyone in an organization has one of three roles.

| Role       | What they can do                                                                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Owner**  | Everything an admin can. The person who set up the organization. The owner can't be removed, suspended or deleted, and their role can't be changed. If single sign-on is required, the owner can still sign in with a password |
| **Admin**  | Everything in the Admin console: invite and remove people, change roles, manage users and groups, security, single sign-on, storage, domains, rooms and the audit log                                                          |
| **Member** | Uses the apps. Sees the organization's name, its members and its rooms, but can't change them                                                                                                                                  |

Admins can't change their own account here. Ask another admin, or the owner.

## Rename the organization

1. Open **Admin console** → **Organization**.
2. Change **Name**.
3. Click **Save**.

The name is what your team sees in MegaWerk, for example at the top of every page and on your web address's sign-in page.

## Invite people

1. Open **Admin console** → **Organization**.
2. Under **Invite people**, type their email address.
3. Choose **Member** or **Admin**.
4. Click **Send invite**.

They get an email with a link to join. If they don't have a MegaWerk account yet, the link asks for their name and a password (following your organization's password rules). If they do, they sign in and join. Invitation links expire after 14 days.

Right after you send an invite, MegaWerk also shows the link with a **Copy** button. Use it if email isn't set up yet (on a new self-hosted MegaWerk, for example) and send the link another way. It's shown only once.

Pending invitations appear in the **Members** list as **Invited**, with the date they expire. Click the **×** next to one to withdraw it.

## Remove someone from the organization

In the **Members** list on **Organization**, click the **×** next to the person and confirm. They leave the organization straight away. Their files aren't handed to anyone: to give their files to a colleague, use **Delete** on the **Users** page instead (see below).

## Manage users

**Admin console** → **Users** lists everyone, with their **Role**, **Status** (**Active** or **Suspended**) and when they **Last signed in**.

![The menu for one person on the Users page](admin-users-menu.webp)

![The Users page](admin-users.webp)

### Change someone's role

Pick **Member** or **Admin** in the **Role** column. It changes straight away.

### Suspend or restore someone

Click the **⋮** menu next to the person and choose **Suspend**. A suspended person:

- is signed out and can't use the organization (if they belong to another organization, MegaWerk switches them to that one)
- sees a message that their account is suspended when they try to sign in
- can't sign in from mail and calendar apps, or with single sign-on

Their files, mail and everything else stay as they are. To let them back in, open the **⋮** menu and choose **Restore**.

### Sign someone out everywhere

If someone loses a phone or laptop, open the **⋮** menu and choose **Sign out everywhere**. Every browser they're signed in on is signed out. To stop their mail and calendar apps too, they can revoke their app passwords in [Mail apps](settings#mail-apps), or you can suspend them.

### Download someone's data

Open the **⋮** menu and choose **Download their data**. You get a zip of everything they have in the organization, in the same open formats as [Download your data](settings#download-your-data): their Drive, mail, calendars, contacts and tasks. It's a good idea to do this before you delete someone. Each download is noted in the audit log.

### Delete someone

1. Open the **⋮** menu next to the person and choose **Delete**.
2. Under **Give their files to**, choose who gets their files and folders (you, by default).
3. Click **Delete**.

What happens:

- Their files and folders now belong to the person you chose, in the same folders, with the same sharing.
- Their mail, calendars, contacts and tasks are deleted with their account, unless they also belong to another organization. In that case only their place in your organization goes.

Deleting can't be undone, so download their data first if you might need it.

## Groups

A group is a team of people with an optional mail address of its own. Mail sent to the group's address reaches the inbox of everyone in it, and sharing a file or folder in Drive with the group shares it with each of them.

![The Groups page](admin-groups.webp)

### Make a group

1. Open **Admin console** → **Groups**.
2. Type a **Name**, like "Design team".
3. If you want the group to have a mail address, type the part before the @ under **Address (optional)**, like `design`. It's on your organization's primary mail domain.
4. Click **Create group**.

Addresses can use letters, numbers, dots, dashes and underscores. An address that's already used by a person or another group is refused.

### Choose who's in a group

Click **Members** next to the group and tick the people who belong in it. Each change is saved as you tick. Click **Done** when you're finished.

Membership follows the group:

- Someone who joins the group gets access to everything that was shared with the group.
- Someone who leaves it loses that access, unless the item was also shared with them directly.

### Delete a group

Click the bin icon next to the group and confirm. Anything shared with the group is no longer shared with its members (except what was shared with them directly), and its address stops working.

## Related

- [Security and single sign-on](admin-security): 2-step verification, passwords, sharing and SSO.
- [Meet usage, rooms and audit log](admin-meet-rooms-audit): what changed, and who did it.
