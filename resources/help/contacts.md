---
title: Contacts
description: Keep your address book, sort it with labels, import and export contacts, merge duplicates and sync with your phone.
section: Apps
order: 8
---

Contacts is your own address book. Each person has their own contacts in each organization they belong to; your colleagues don't see yours. Mail suggests your contacts first when you address a message, and Calendar suggests them as guests.

![Contacts, with labels on the left](contacts.webp)

On the left you'll find **Create contact**, the lists of people (**Contacts**, **Frequently contacted**, **Other contacts** and **Directory**), the tools under **Fix and manage** (**Merge and fix**, **Import**, **Export** and **Trash**) and your **Labels**.

## Add a contact

1. Click **Create contact**.
2. Fill in **First name** and **Last name**. Click **Show more** for **Prefix**, **Middle name**, **Suffix**, **Nickname** and **Department**.
3. Add a **Company** and **Job title**.
4. Add email addresses, phone numbers and addresses. Give each one a label: **Mobile**, **Home**, **Work**, **Main**, **Fax** or **Other**. Use **Add email**, **Add phone** and **Add address** for more than one.
5. Add a birthday: pick the day and month, and the year if you know it (it's optional).
6. Add websites (**Add website**) and **Notes**.
7. Tick the labels the contact should have.
8. Click **Save**.

If you're looking at a label when you click **Create contact**, the new contact gets that label.

You can also add people straight from Mail: open a message and choose **Add "name" to Contacts** from its menu, or hover over the sender's name and click **Add contact**.

### Add a photo

In the contact form, click **Add photo** and choose a picture. MegaWerk cuts it square and makes it small in your browser before saving it. Use **Change photo** to pick another, or **Remove** to take it away. Photos show in the list, on the contact's card and next to their messages in Mail.

## View and edit a contact

Click a contact to open their card. It shows their email addresses, phone numbers, addresses, birthday, websites, notes and labels.

![A contact's details](contacts-card.webp)

- Click an email address to write to them in Mail.
- Click a phone number to call it with your device's phone app.
- Click **Edit** to change the contact, then **Save**.

### Star a contact

Hover over a contact in the list and click the star at the end of the row. Click it again to remove the star.

### Find a contact

Type in **Search contacts** at the top. It finds contacts by name, company, job title, notes, email address and phone number.

## Organise contacts with labels

Labels group contacts, such as "Clients" or "Suppliers". A contact can have several labels.

- **Create a label**: click **+** (**Create label**) next to **Labels**, type a name and click **Save**.
- **See a label's contacts**: click the label on the left. The number beside it is how many contacts it has.
- **Rename or delete a label**: hover over it, click the three dots and choose **Rename** or **Delete label**. Deleting a label doesn't delete its contacts.

To add or remove a label on several contacts at once:

1. Tick the contacts in the list (or **Select all**).
2. Click **Manage labels**.
3. Click a label to add it to all selected contacts. Click a label that all of them already have to remove it.

You can also create a label from **Manage labels** → **Create label**.

## Delete and recover contacts

To delete contacts, tick them and click **Delete** (the bin), or open a contact and click **Delete**. Deleted contacts go to **Trash**.

In **Trash**:

- Tick contacts and click **Recover** to bring them back, or open one and click **Recover**.
- **Delete forever** removes the selected contacts for good.
- **Empty trash** removes everything in the trash for good.

Contacts stay in the trash until you empty it. Contacts you delete forever can't be brought back.

## Merge duplicates

Click **Merge and fix**. MegaWerk groups contacts that look like the same person: the same name, the same email address, or the same phone number. Phone numbers written differently, such as 06… and +31 6…, count as the same.

- Click **Merge** next to a group to merge it.
- Click **Merge all** to merge every group at once.

You can also merge contacts yourself: tick between 2 and 50 contacts and click **Merge**.

When contacts are merged, one contact is kept. Any details it's missing are filled in from the others, all email addresses, phone numbers, addresses and websites are combined (without doubles), notes are joined, labels are combined, and the photo is kept. The contact is starred if any of them was. The other contacts are removed; they don't go to the trash.

## People you write to

### Frequently contacted

**Frequently contacted** lists the people you write to most in Mail, with how many messages you've sent them. If someone is already a contact, click **In contacts** to open them; otherwise click **Add to contacts**.

### Other contacts

Everyone you write to in Mail is remembered. **Other contacts** lists the people you've written to who aren't in your contacts yet, with when you last wrote to them. Click **Add to contacts** to add someone. Mail uses these people for suggestions too, putting the ones you write to most first.

### Directory

**Directory** lists everyone in your organization with their MegaWerk address. Click the envelope to write to someone, or **Add to contacts** to add them to your own contacts.

## Import contacts

1. Click **Import**.
2. Click **Select file** and choose a vCard (.vcf) file, or a .csv file exported from another contacts app or email program.
3. Click **Import**.

Imported contacts get a label with today's date, so you can find them all together (and select and delete them if the import went wrong). Files can be up to 10 MB. After importing, it's worth checking **Merge and fix** for duplicates.

## Export contacts

1. Click **Export** on the left, or select some contacts and click **Export** in the bar above the list.
2. Choose which contacts: **Selected contacts**, **All contacts** or one of your labels.
3. Under **Export as**, choose the CSV option (a .csv file for spreadsheets and other contacts apps) or **vCard** (a .vcf file that phones and most contacts and email apps read).
4. Click **Export**.

Photos are included in vCard exports.

## Birthdays in Calendar

Contacts with a birthday show up in Calendar, in a calendar called **Birthdays**. The age is shown when you've filled in the year. Birthdays on 29 February show on 28 February in other years. Click a birthday to get to the contact. Untick **Birthdays** in Calendar's list to hide them. To change a birthday, edit the contact. See [Calendar](calendar).

## Use your contacts on your phone or computer

Your contacts can sync both ways with the contacts app on your phone or computer over CardDAV (for example iPhone, macOS Contacts, Thunderbird, or DAVx⁵ on Android).

1. Create an app password in [Mail apps](settings#mail-apps).
2. In your contacts app, add a CardDAV account with:
    - **Server**: your MegaWerk web address followed by `/dav/` (most apps also find it from the web address alone)
    - **User name**: your MegaWerk email address
    - **Password**: the app password
3. Your contacts appear in the app. Changes you make on either side show up on the other.

Labels show up as groups (categories) in the app, and photos travel along. A contact you delete in the app goes to the trash in MegaWerk, so you can still recover it.

Your organization's admins can turn app passwords off. If they have, you can't sync with other apps.
