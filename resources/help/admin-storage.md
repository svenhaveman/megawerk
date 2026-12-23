---
title: Storage
description: How storage is shared across the organization, limits per person, and what happens when it's full.
section: Admin console
order: 4
---

Everyone's files count towards one shared pool of storage for the whole organization. On the **Storage** page you see how much is used, by whom, and set limits. Only owners and admins can open it.

![The Storage page](admin-storage.webp)

## How storage works

Open **Admin console** → **Storage**. At the top you see how much the organization uses in total, out of how much (or **used, no limit**). Below, the table shows each person's use, with a bar that turns red when they're nearly at their limit.

What counts: files in Drive, including documents, spreadsheets and presentations, earlier versions of files, and what's in the trash. Each person's use counts the files they own.

Each person has a default allowance (15 GB, unless whoever runs your MegaWerk changed it with `DRIVE_DEFAULT_QUOTA`). An admin can set a limit for the whole organization, or leave it with no limit. On the [demo](self-hosting#try-the-demo-first), everyone gets 250 MB.

## Set a limit for one person

In the table on **Storage**, type a number of gigabytes in the person's **Limit (GB)** box and click **Save** next to it. The greyed-out number in an empty box is what they get without a limit of their own.

A personal limit can only lower what someone gets, not raise it above the default allowance. To remove a personal limit, empty the box and click **Save**.

## Set a limit for the organization

Type a number of gigabytes in **Limit for the organization** and click **Save**. Leave it empty for no limit.

## When storage is full

Storage can run out in two ways: someone reaches their own limit, or the whole organization reaches its pool. Either way, MegaWerk refuses anything new that needs space:

- uploading files and folders to Drive
- uploading a new version of a file
- adding pictures to presentations
- saving mail attachments to Drive
- starting a meeting recording, which goes into the host's Drive (the host needs about 100 MB left)

People see **There is not enough storage left for this file.** when they've reached their own limit, or **Your organization's storage is full. Ask an admin to free up space or add storage.** when the pool is full.

Everything already stored stays where it is, and people can keep opening and editing it. To make room, people can delete files they no longer need and empty their trash, delete earlier versions, or you can raise the limits.
