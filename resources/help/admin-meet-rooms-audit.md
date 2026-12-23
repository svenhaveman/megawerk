---
title: Meet usage, rooms and audit log
description: How your organization uses Meet, the rooms and resources people book in Calendar, and the audit log of what happened.
section: Admin console
order: 5
---

Three pages in the Admin console help you keep an eye on the organization: **Meet** shows how meetings are used, **Rooms** holds the meeting rooms and equipment people book, and **Audit log** records what happened and who did it.

## Meet usage

**Admin console** → **Meet** shows how your organization used [Meet](meet) over the last 30 days. Only owners and admins can open it.

![The Meet usage report](admin-meet.webp)

At the top, four numbers:

| Number                | What it counts                                                                            |
| --------------------- | ----------------------------------------------------------------------------------------- |
| **Meetings**          | Meetings that someone joined in the last 30 days                                          |
| **Time in meetings**  | Everyone's time in meetings added up. Two people in a one-hour meeting count as two hours |
| **People who joined** | Different people who joined a meeting                                                     |
| **Of them guests**    | How many of those were guests from outside the organization                               |

Below, each meeting has its own row, newest first (up to 100): its title (or its code), when it started, how many **People** and **Guests** joined, the **Time** spent in it, and **Yes** under **Recorded** if a recording was made.

The numbers come from when people joined and left. For a list of who attended one meeting, the host can download its attendance report from Meet home (see [Meet](meet)).

Whether guests may join and whether meetings may be recorded is set on the [Security](admin-security#meetings-guests-and-recording) page.

## Rooms and resources

Rooms and resources are meeting rooms and things people book (a projector, a company car) by adding them to an event in [Calendar](calendar). Everyone can see the list in **Rooms**. Only owners and admins can add, change or delete them.

![Rooms and resources](admin-rooms.webp)

### Add a room or resource

1. Open **Admin console** → **Rooms**.
2. Under **Add a room or resource**, fill in:
    - **Name**, like "Harbor room"
    - **Type**: **Room**, **Equipment** or **Other**
    - **Building** and **Floor** (optional)
    - **Seats** (optional): how many people fit
    - **Features** (optional), separated by commas, like "Screen, Whiteboard"
3. Click **Add**.

The room appears in the list with its building, floor, features and seats, and people can book it straight away.

### Change or delete a room

- Click the pencil icon next to a room, make your changes, and click **Save** (or **Cancel**).
- Click the bin icon and confirm to delete it. It's taken off every event it was booked for.

### How bookings work

People book a room by clicking **Add rooms** on an event in Calendar, where they see which rooms are free at that time. The room answers by itself, like a guest:

- It **accepts** when it's free at the event's time.
- It **declines** when someone booked it first.
- For a repeating event, it checks every time the event happens over the next year, and accepts only if it's free at all of them.
- When an event moves to another time, the room checks again.
- When one occurrence of a repeating event is changed, it keeps its rooms.

People can see a room's bookings next to their own calendars with **Browse rooms** under **Other calendars**. Private events show as "Booked".

## Audit log

The audit log records what happened in your organization: sign-ins, changes to members and settings, and public sharing. Only owners and admins can see it. Open **Admin console** → **Audit log**.

![The audit log](admin-audit-log.webp)

Each entry shows **When**, **Who**, **What** happened, in words, and the **IP address** it came from. The newest entries are at the top, 50 at a time; click **Older** at the bottom for more.

### What's recorded

| Kind                      | What's recorded                                                                                                                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Sign-in and passwords** | Signing in and out, failed sign-ins (wrong password), password changes and resets, turning 2-step verification on or off, wrong 2-step verification codes, signing in with a recovery code, signing out of other devices |
| **Members**               | People invited, invitations withdrawn, people joining and being removed                                                                                                                                                  |
| **Organization**          | Renaming the organization                                                                                                                                                                                                |
| **Admin actions**         | Role changes, suspending and restoring people, deleting people (and who got their files), downloading someone's data, signing someone out everywhere, storage limits                                                     |
| **Mail domains**          | Adding, removing and making a domain primary                                                                                                                                                                             |
| **App passwords**         | App passwords made and revoked (by name, never the password)                                                                                                                                                             |
| **Rooms**                 | Rooms added and removed                                                                                                                                                                                                  |
| **Drive sharing**         | Files and folders shared with anyone who has the link, and links turned off                                                                                                                                              |
| **Groups**                | Groups made and deleted, and changes to who's in them                                                                                                                                                                    |
| **Security**              | Changes to security settings (which ones, and to what), changes to single sign-on, people downloading their own data                                                                                                     |

Some things are recorded without a kind of their own, so they show only under **All events**: web addresses added and removed, and in Meet, meetings created and started, guests admitted, people removed, recordings started and breakout rooms opened.

### Filter the log

Use the two menus above the log:

- **All events** → pick a kind, like **Sign-in and passwords**
- **Everyone** → pick one person

You can use both together, for example to see every sign-in by one person.

### Download the log

Click **Download CSV** to download the log as a spreadsheet file. It follows the filters you've picked, and includes every matching entry, not just the ones on screen. The columns are **Time (UTC)**, **Event**, **Person**, **Email**, **Details** and **IP address**.

### How long entries are kept

Entries are kept for 400 days, then deleted automatically. Download the log regularly if you need to keep it for longer.
