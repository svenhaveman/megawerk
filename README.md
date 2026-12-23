<p align="center">
  <a href="https://megawerk.eu"><img src="docs/images/banner.webp" alt="MegaWerk: the open workspace you run yourself. Mail, files, documents, calendar and meetings, on your server, under your rules." width="100%"></a>
</p>

<h1 align="center">MegaWerk</h1>

<p align="center">
  <strong>Everything your team works with, on a server that's yours.</strong><br>
  Mail, Drive, Docs, Sheets, Slides, Calendar, Meet, Contacts and Tasks. Free and open source, with every feature included.
</p>

<p align="center">
  <a href="#quick-install"><strong>Quick install</strong></a> ·
  <a href="https://megawerk.eu"><strong>Try the demo</strong></a> ·
  <a href="docs/self-hosting.md">Guide</a> ·
  <a href="ROADMAP.md">Roadmap</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

---

## Quick install

### On Scaleway: server included

One command makes the server, the address and the firewall in your own [Scaleway](https://www.scaleway.com) account, and installs MegaWerk on it. In a European data centre, Amsterdam unless you choose another.

```bash
curl -fsSL https://raw.githubusercontent.com/svenhaveman/megawerk/main/install/scaleway.sh | bash -s -- --domain work.example.com
```

1. **First, once:** install Scaleway's command line tool, [`scw`](https://github.com/scaleway/scaleway-cli), and sign in with `scw init`.
2. **Run the command** with your own web address. It shows what it will make and asks before it makes anything.
3. **Add the DNS record** it gives you, open your address and create the first account. That person becomes the owner.

You pay Scaleway for the server, around €22 a month (excluding VAT) for the standard one, until you delete it. MegaWerk itself is free.

### On any other server

Ubuntu or Debian with 4 GB of memory or more, and a web address pointing at it:

```bash
curl -fsSL https://raw.githubusercontent.com/svenhaveman/megawerk/main/install/install.sh | sudo bash
```

Either way, the database, live co-editing, video meetings and certificates are set up for you. To send mail to the outside world, add an SMTP service afterwards. The [guide](docs/self-hosting.md) covers that, and backups, updates and object storage.

**Only want to look around?** Make an account on the [demo](https://megawerk.eu). Everything on it is deleted after two weeks.

## Why MegaWerk exists

Most teams keep their mail, their files and their meetings with one of a few very large companies. It works well, and it means that someone else decides where your work is stored, what it costs next year, and which features you get.

We think there should be another choice: a workspace with everything a team needs, that belongs to the people who use it.

- **Your data stays with you.** It lives on a server you choose, in the country you choose. Nobody else holds a copy.
- **Private by design.** No ads, no tracking.
- **All of it is open.** Single sign-on, the audit log and the admin console included. No paid edition, no license key, no price per person.
- **No lock-in.** Your work leaves in open formats whenever you like: Word, Excel, PDF, plain mail.

That's why it isn't for sale. It's here to be installed, used, changed and passed on.

## The apps

<table>
<tr>
<td width="50%" valign="top">

### Mail

<img src="public/images/home/mail-inbox.webp" alt="The inbox in Mail, with labels and unread conversations" width="100%">

Mail on your own domain, with a guided DNS check. Undo send, schedule, snooze, filters, and a spam filter that learns from you. Senders can't see when you read.

</td>
<td width="50%" valign="top">

### Drive

<img src="public/images/home/drive.webp" alt="Files and folders in Drive" width="100%">

One place for your team's files. Share with viewers, commenters or editors, and give a whole folder at once. Previews, versions, stars and search.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### Docs

<img src="public/images/home/docs-editor.webp" alt="A document open in Docs, with its outline" width="100%">

Write together, live. Comments with @mentions, suggestions, version history, templates, and export to Word and PDF.

</td>
<td width="50%" valign="top">

### Sheets

<img src="public/images/home/sheets-editor.webp" alt="A budget open in Sheets" width="100%">

400+ functions with suggestions as you type. Charts, pivot tables, filters and conditional formatting. Opens and saves Excel files.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### Slides

<img src="public/images/home/slides-editor.webp" alt="A presentation open in Slides" width="100%">

Make presentations together, then present with speaker notes and a timer. Opens and downloads PowerPoint files.

</td>
<td width="50%" valign="top">

### Meet

<img src="public/images/home/meet-call.webp" alt="A meeting in Meet with three people" width="100%">

Video meetings in the browser, through your own media server. Screen sharing, chat, polls, breakout rooms and blurred backgrounds.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### Calendar

<img src="public/images/home/calendar-week.webp" alt="A week in Calendar" width="100%">

Events you drag where they belong, repeating or once. Rooms, booking pages, finding a time that suits everyone, and sync with your phone.

</td>
<td width="50%" valign="top">

### Contacts and Tasks

<img src="public/images/home/tasks.webp" alt="A task list in Tasks, with due dates" width="100%">

One address book for everyone you work with, synced with your phone. To-dos with subtasks and due dates that show up in Calendar.

</td>
</tr>
</table>

**And around them:** groups and roles, 2-step verification, single sign-on, an audit log, storage limits, one search across everything, dark mode, and a mail server for the apps on your phone. AI assistants such as Claude can search and read your documents, but only once your admin switches that on.

## On your desktop

<img src="docs/images/desktop.webp" alt="The desktop app: all apps in a bar on the left, with Mail open" width="100%">

Rather have MegaWerk as an app than as a browser tab? The [desktop app](desktop/README.md) puts every app in one window, connected to your own server, with notifications and your unread mail on its icon. You build it yourself for now: `cd desktop && npm install && npm run dist`.

## Make it yours

MegaWerk was built by one person, who gave it away so that others can use it and take it further. There's no company behind it. It gets better because people who use it report what's wrong, build what's missing and review each other's work.

**The project is looking for maintainers.** If you'd like to review pull requests, look after one of the apps or help decide where it goes, [open an issue and say so](CONTRIBUTING.md#becoming-a-maintainer). It's a young project: the [roadmap](ROADMAP.md) lists what's there, what's missing and the [known gaps](ROADMAP.md#known-gaps).

## Local development

```bash
composer install && npm install
cp .env.example .env && php artisan key:generate
php artisan migrate --seed   # test@example.com / password
# for real-time editing: set COLLAB_URL=ws://localhost:1234 and COLLAB_SECRET=$(openssl rand -hex 32) in .env
composer run dev             # app, Vite, queue, logs and the collaboration server
```

Run the tests with:

```bash
php artisan test
```

It's Laravel, React and PostgreSQL, with Yjs for co-editing and LiveKit for meetings. [How it's built](docs/architecture.md) has the details, and [CONTRIBUTING.md](CONTRIBUTING.md) the ground rules.

## License

[GNU AGPL-3.0](LICENSE), all of it. You may use, change and share it, also for paying customers. If people use your changed version over a network, offer them its source: set `MEGAWERK_SOURCE_URL` to your fork, and the "Source code" link in the app points there.

## Trademarks

MegaWerk is an independent project, not affiliated with, endorsed by or sponsored by Google. Google, Google Workspace, Google Docs, Google Drive, Google Meet and Gmail are trademarks of Google LLC. Other product names belong to their owners. We mention them only to say what MegaWerk is an alternative to, or works with.
