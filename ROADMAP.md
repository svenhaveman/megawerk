# Roadmap

MegaWerk is an open-source alternative to Google Workspace that you run yourself. This file tracks what's built and what's next. ✅ means shipped on `main`.

## What MegaWerk is

Free software (AGPL-3.0) that an organization runs on its own server. Every feature is in the version you install. One person built it and gave it away; from here on it's what its users and contributors make of it. The public demo at megawerk.eu is only there to try it.

### Shared foundation
- [x] Organizations with owner, admin and member roles
- [x] Invitations by email, with a one-time copyable link for installs without email
- [x] Edition switch: first-user set-up then invite-only (self-hosted), open sign-up for several organizations (cloud), or the same with limits and a two-week clean-up (demo)
- [x] "Source code" link in every account menu, as AGPL-3.0 §13 requires
- [x] Organization-wide storage (Settings → Storage): pooled (a limit an admin sets), with each person's use and per-person limits; uploads, new versions and slide images are refused when either is full
- [x] Audit log (Settings → Audit log, owners and admins): sign-ins and failed sign-ins, password changes, members invited, joined and removed, organization changes, mail domains, rooms, app passwords and public links, with the IP address; filter by kind and person, download as CSV; kept 400 days
- [x] Users (Settings → Users, admins): role, last sign-in, suspend and restore (signed out, mail and calendar apps refused), delete with their files handed to someone else, and download someone's data
- [x] Download your data (Settings → Profile): Drive (documents as web pages, spreadsheets as Excel), mail as mbox, calendars as .ics, contacts as vCard and tasks as JSON, in one zip
- [x] Groups (Settings → Groups): a name, an optional address on the organization's domain that reaches every member's inbox, and sharing in Drive with the whole group (members get access as they join and lose it as they leave, unless it was shared with them themselves)
- [x] Settings split in two: personal settings (/settings: profile, password and security, appearance, mail apps) and the Admin console (/admin: organization, users, groups, storage, mail domains, rooms, audit log; members see the organization page only); old /settings links redirect
- [ ] Security settings in the Admin console:
  - [x] 2-step verification (authenticator app with a QR code, 8 recovery codes that work once) for everyone, and enforcing it for the whole organization (people without it set it up before anything else, and can't turn it off)
  - [x] Minimum password length and session length (signed out after so many hours away)
  - [x] Refusing known-breached passwords (Have I Been Pwned's range API: only five characters of the SHA-1 hash leave the server, padded; on by default, off per organization or for a whole offline install), and the organization's password rules now also apply when joining by invitation and when resetting a password
  - [x] Signed-in devices (Settings → Password and security) with signing out of the others, admins signing someone out everywhere, and an email on sign-ins from a new browser
  - [x] Allow or forbid links for anyone, automatic forwarding of mail outside the organization, and mail and calendar apps (app passwords), enforced where it happens
  - [ ] Sharing with other organizations (once it exists)
  - [x] Allowed sign-in methods (password, or SSO only)
  - [x] An IP allowlist for the Admin console (addresses and ranges, IPv4 and IPv6; a list that leaves out the admin saving it is refused, so nobody locks themselves out)
  - [ ] Retention rules for mail and files, and legal holds (later)
- [x] SSO (SAML and OpenID Connect): Admin console → Single sign-on, "Sign in with SSO" on the sign-in page, members only, and "Require SSO" (owners keep their password as a way back in); 2-step verification is left to the identity provider
- [x] Custom domains per organization: Admin console → Web address (TXT to verify, CNAME to route; on Scaleway's containers the address is added and gets its certificate by itself; elsewhere the reverse proxy needs it added). On it, the sign-in page names the organization and goes straight to its SSO. Mail has its own domains (Admin console → Mail domains)

### Demo
- [x] Landing page: what the apps do, how to install MegaWerk, and the demo
- [x] Open sign-up with a confirmed address; 5 people per team, 250 MB each, meetings of 30 minutes with 6 people, mail among demo users only, no links for anyone, and everything deleted after 14 days (`config/demo.php`)

### Self-hosted
- [x] Terraform for Scaleway: Object Storage, private PostgreSQL, autoscaling Serverless Containers, scheduler trigger, IAM-scoped keys
- [x] Optional outgoing email through Scaleway Transactional Email
- [x] Migrations run automatically on deploy
- [ ] Versioned releases: semver tags, changelog, container images on a public registry (the workflow is there; no release yet)
- [x] One command for a single server, at any provider or on-premise (`install/install.sh`, Docker Compose), and a script that makes that server at Scaleway (`install/scaleway.sh`)
- [x] Desktop app (`desktop/`, Electron): every app side by side in one window, for one's own server or the demo, with notifications, an unread badge, downloads and meetings
- [ ] Terraform modules for other EU clouds (OVHcloud, Hetzner, IONOS)
- [x] Guide for installing, updating, backups and restoring (`docs/self-hosting.md`)
- [ ] Recording meetings on the single-server install (LiveKit Egress)
- [ ] Certificates for organizations' own web addresses on the single-server install (Caddy on-demand TLS)
- [ ] Health and diagnostics page for administrators

### Open-source project
- [x] AGPL-3.0 license, CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, issue and pull request templates
- [x] CI: PHP tests, Pint, ESLint, TypeScript, Prettier, production build, `terraform validate`
- [ ] Publish the repository at github.com/svenhaveman/megawerk
- [ ] Check the name for trademark conflicts in the EU
- [x] Developer Certificate of Origin; no contributor agreement
- [ ] Maintainers other than the founder
- [ ] Documentation site (user guide, admin guide, self-hosting)
- [ ] Translations: Dutch, German and French first

---

## Docs

### Built ✅
- Editor: title, star, save status, menu bar (File, Edit, View, Insert, Format, Tools, Help), full toolbar
- A4 page view, zoom 50–200%, document outline
- Paragraph styles (Normal text, Headings 1–4), fonts, font size − / +, bold, italic, underline, strikethrough, superscript, subscript
- Text colour and highlight colour from a colour grid
- Align left, centre, right and justify; line spacing; indent and outdent
- Bulleted, numbered and nested lists; checklists
- Links (safe URLs only), horizontal lines, tables (insert by grid, add or remove rows and columns, merge and unmerge, header row, resize columns)
- Images: upload, paste, drag-and-drop, or by URL. Images are stored in object storage and hidden from Drive.
- Find and replace with match count, match case, replace and replace all
- Word count (whole document and selection), keyboard shortcuts dialog
- Autosave with version check: never silently overwrites another tab's edits
- Templates: blank, meeting notes, project proposal
- Docs home with recent documents and search
- Download as PDF (print), HTML and plain text; print layout
- Documents live in Drive: create from Drive, move, star, trash, restore, make a copy

### Next
**Collaboration**
- [x] Real-time co-editing (Yjs + Hocuspocus, both MIT), with live cursors, name labels and presence avatars
- [x] Sharing with people as viewer, commenter or editor; organization-wide link access; email notification; "Shared with me"
- [x] View-only documents for viewers and commenters, enforced by the collaboration server as well as the UI
- [ ] Sharing with groups, and with people outside the organization (admin-controlled)
- [x] Comments: on any selection, threads with replies, @mentions with suggestions, edit and delete, resolve and re-open, resolved-comment view, email notifications with a deep link, live refresh for everyone in the document
- [x] Comments stay attached as the document changes, and say so when their text is deleted. They're anchored by quoted text plus context, so commenters need no write access.
- [ ] Assign a comment as an action item; comment reactions; a notification settings page
- [x] Suggesting mode for editors: Editing / Suggesting / Viewing switch (⌘⌥⇧X), insertions, deletions, replacements and formatting changes tracked in each author's colour, cards in the margin with accept and reject, accept all / reject all, synced live and saved like any edit (built on @handlewithcare/prosemirror-suggest-changes, MIT)
- [ ] Suggestions from commenters. Their connections are read-only, so this needs the collaboration server to check that a change only adds suggestions.
- [ ] Reply to a suggestion (comment threads on suggestions), suggestion notifications, and "suggest" as the default mode for some people
- [x] Version history: automatic versions per editing session (10 minutes quiet or 1 hour max), who edited each, name current version, rename, preview with "Show changes" (added and removed words), restore (synced live to everyone, with the pre-restore state kept), make a copy of a version
- [ ] Version history extras: show who made each change in their colour, formatting-only changes, thin out old automatic versions, "Last edit was…" link in the header

**Layout and pages**
- [x] Page breaks (Insert → Page break, ⌘/Ctrl+Enter): a new page when printed, saved as PDF or downloaded as Word
- [x] Page setup (File → Page setup): paper size (A4, A3, A5, B5, Letter, Legal, Tabloid, Executive), orientation, margins and page colour; shared live with everyone editing, and used when printing and in Word downloads
- [x] Headers, footers and page numbers (Insert → Headers & footers / Page numbers): a line of text at the top and bottom, left, centred or right, and page numbers in either, with or without one on the first page; shown in the margins, repeated on every page when printed or saved as PDF (Chrome and Edge) and in Word downloads
- [ ] True pagination on screen, rich-text headers and footers, pageless mode
- [ ] Ruler with tab stops and indent handles
- [ ] Columns, section breaks
- [x] Title and Subtitle styles (with Word's own on download and upload); Enter after one goes on in Normal text
- [x] Space before and after paragraphs: add or remove it from Format → Line & paragraph spacing, or set it exactly in Custom spacing; kept in Word downloads and HTML exports
- [ ] Editable and saveable default styles; keep with next

**Insert**
- [x] Table of contents: Insert → Table of contents, always up to date, each heading a link
- [x] Footnotes (Insert → Footnote, ⌘⌥F): a number in the text and the note in a Footnotes section after it, renumbered as they move; real footnotes in Word downloads, notes in Markdown and HTML exports, and found by search
- [ ] Footnotes at the bottom of each page (with true pagination)
- [x] Special characters and emoji (searchable), equations in LaTeX rendered with KaTeX (MIT), in the line or on their own
- [ ] Drawings; charts linked from Sheets
- [ ] Smart chips: people, files, dates, places; @-menu
- [x] Bookmarks and links to headings: Insert → Bookmark, and the link dialog lists the document's headings and bookmarks; ⌘/Ctrl-click (or a click while viewing) jumps there; kept as internal links in Word downloads and HTML exports
- [x] Resize images by their corners (the shape is kept; Word export keeps the size)
- [x] Image options (Format menu, with an image selected): alt text and a border (width and colour), kept in Word downloads (alt text) and HTML exports
- [ ] Image wrap text and crop
- [x] Code blocks with syntax highlighting (lowlight, MIT; highlight.js, BSD-3), the language detected

**Tools**
- [ ] Spelling and grammar beyond the browser's (LanguageTool, LGPL, self-hostable)
- [ ] Translate document, dictionary, voice typing
- [ ] Explore and research panel; AI writing help (opt-in, EU-hosted model)
- [ ] Document details, language, citations

**Import and export**
- [x] Open Word files (.docx) from Drive as documents (converted in the browser with mammoth, BSD-2, images uploaded into the document), and download as Word (docx, MIT: headings, lists, tables, images, links, formatting) or Markdown
- [ ] .odt import and export; export to PDF server-side and EPUB
- [ ] Publish to the web, embed
- [ ] Email as attachment

**Everywhere**
- [ ] Offline editing (IndexedDB + service worker)
- [ ] Mobile and tablet layouts
- [ ] Desktop app: signed downloads on the releases page (needs an Apple developer account and a Windows certificate), automatic updates, and trying it on Windows and Linux
- [ ] Accessibility audit: screen readers, braille, keyboard-only use
- [ ] Thumbnails of the first page in Docs home and Drive

---

## Sheets

### Built ✅
- Engine decided: our own grid on Yjs plus HyperFormula (GPL-3.0, combinable with our AGPL-3.0). Univer was ruled out because its collaboration server isn't open source, which breaks self-hosting.
- Spreadsheets as Drive items: create from Drive or the Sheets home, share, star, trash. Autosave with version checks, versions recorded like Docs.
- Grid showing only the cells in view; new sheets have 1,000 rows × 26 columns and grow with inserted rows and columns or "Add more rows" at the bottom, up to 50,000 × 702 (column ZZ), click, shift-click and drag selection, whole rows and columns, select all
- Keyboard: type to replace, Enter, Tab, arrows, ⌘ + arrow to the edge, F2 and double-click to edit, Delete to clear
- Formula bar and name box (type B3 or A1:C4 to jump), 400+ functions via HyperFormula, cross-sheet references, error values
- Formats: automatic, number, currency (€), percent, plain text, decimal places; percentages, currency and European dates recognised as you type
- Bold, italic, strikethrough, text colour, fill colour, alignment; Σ menu (SUM, AVERAGE, COUNT, MAX, MIN)
- Multiple sheets: add, rename, duplicate, delete; selection sum in the status bar
- Copy, cut and paste: tab-separated for other apps, formulas and formatting kept within MegaWerk; column resize
- Undo and redo (one step per edit), real-time co-editing with other people's selected cell shown in their colour
- CSV: download the current sheet, import a file as a new sheet
- Insert and delete rows and columns (menu bar, right-click on cells and headers), with formulas on every sheet rewritten to follow, #REF! where their cells were deleted, and column widths kept
- Fill handle: drag in any direction to repeat values, continue number series and "Item 1" counters, and move formulas' relative references; double-click to fill down beside existing data
- Sort a range or the whole sheet by the active column, A → Z or Z → A; rows move as a whole and formulas keep pointing at their own row
- Paste moves relative references to where the formula lands; the active cell is where a selection starts
- Freeze rows and columns (View → Freeze: 1, 2 or up to the active row or column); frozen panes stay put while the rest scrolls
- Filter (Data → Create a filter): buttons on the header row, filter by values with search and counts, sort A → Z / Z → A from the filter menu; the range follows inserted and deleted rows
- Charts (Insert → Chart): column, bar, line, area, pie and scatter from the selection or the data around the active cell; header row and label column detected; drag to move, pull the corner to resize, Delete to remove, undoable; chart editor for type, range, title and headers; colour-blind-safe palette in light and dark mode, tooltips, legend from two series; ranges follow inserted and deleted rows, filtered rows are left out
- Excel: an uploaded .xlsx, .xlsm, .xls, .ods or .csv opens in Sheets from Drive (click it, or Open in Sheets) as a live spreadsheet next to the original, which stays untouched; values, formulas, bold/italic/strikethrough, colours, fills, alignment, number formats, dates, column widths and frozen panes come along. Download any spreadsheet as .xlsx (File menu or Drive), with formulas, formatting, frozen panes and filter range
- Number formats: number, percent, scientific, currency (€, $, £, CHF, ¥, kr, zł), date, time, date time, duration, plain text, and custom patterns in the usual spreadsheet format language (sections for negative, zero and text, [Red] and other colours, thousands, padding, d/m/y/h/s, AM/PM, [h] for elapsed time) with a live preview
- Fonts (Arial, Courier New, Georgia, Times New Roman, Trebuchet MS, Verdana) and sizes, underline (⌘U), vertical alignment, text wrapping (overflow into empty neighbours, wrap, clip)
- Row heights: rows grow to fit larger fonts and wrapped text; drag a row border to set a height, double-click to fit again; heights move with inserted and deleted rows
- Borders: all, inner, horizontal, vertical, outer or one side, in six line styles and any colour; each shared edge stored once
- Format painter, Clear formatting (⌘\)
- Conditional formatting (Format → Conditional formatting): single-colour rules (empty, text contains/starts/ends/is, greater/less/equal, between, custom formula relative to the range) with bold, italic, underline, strikethrough, text and fill colour; colour scales with an optional midpoint; rules follow inserted and deleted rows
- Alternating colours (Format → Alternating colours) with header and footer rows, six preset styles and custom colours
- More charts: combo (columns and lines), histogram, stacked and 100% stacked column, bar and area; axis titles, legend position, series and slice colours, trendlines
- Sparklines: =SPARKLINE(range, {"charttype","column";"color","red"}) draws a line, column, bar or win/loss chart in its cell
- Protected sheets and ranges (Data → Protect sheets and ranges): warn before editing, or only you, the owner and chosen people may edit; other edits are taken back with a message; protections follow inserted rows
- Print (⌘P) and PDF: current sheet, workbook or selection, paper size, orientation, fit to width, gridlines and headings; keeps formatting, merges, borders and conditional colours; the browser's dialog prints or saves a PDF
- Download as .xlsx, .ods, PDF, and the current sheet as .csv or .tsv
- Pivot tables (Insert → Pivot table): from any range with a header row, on a new sheet or the current one; rows and columns grouped by fields (A → Z or Z → A), values summarised by SUM, COUNTA, COUNT, COUNTUNIQUE, AVERAGE, MAX or MIN, grand totals; written into cells (so formulas and downloads can use them) and kept up to date as the data changes; pivot table editor beside the grid
- Data tools: advanced range sorting by several columns with a header row; remove duplicates by chosen columns; split text to columns (separator detected or chosen); trim whitespace; filter by condition (text, number, empty) next to filter by values
- Formula editing: function suggestions as you type (Tab or Enter to accept), argument hints with the current argument in bold, click or drag over cells to put their reference in, coloured outlines on the ranges a formula refers to, and brackets closed for you on Enter
- Merge cells (all, vertically, horizontally, unmerge): the top-left value spans the merge, selections grow to cover merges and arrows step over them; merges follow inserted and deleted rows and are kept in the Excel round trip
- Text rotation (tilt up/down, rotate up/down, stack vertically), with rows growing to fit; kept in the Excel round trip
- Text overflowing from cells just left of the view still shows
- Find and replace (⌘F, ⌘⇧H): matches highlighted and stepped through, match case, entire cell, regular expressions, within formulas, all sheets; replace one or all
- Paste special: values only (⌘⇧V) and format only (⌘⌥V), also from Edit → Paste special
- Fill series for dates (by their step), weekdays and month names, kept in the style typed
- Sheet tabs: colours, hide and show (All sheets list), move left/right or drag to reorder; renaming a sheet updates every formula, rule and dropdown range that refers to it; tab colours and hidden sheets kept in the Excel round trip
- Data validation (Data → Data validation, Insert → Dropdown / Checkbox): dropdowns from a list (with chip colours) or from a range on any sheet, checkboxes with optional custom values, number, text (contains, exactly, email, URL), date and custom-formula rules; invalid data gets a red corner and a message, or is rejected; help text beside the selected cell; rules and dropdown ranges follow inserted and deleted rows; kept in the Excel round trip
- Comments on cells (Insert → Comment, right-click, ⌘⌥M; commenters too): a corner marker on the cell, the thread beside it when selected, replies, @mentions with email, resolve and re-open, a Comments panel listing every thread with its cell; threads move with inserted and deleted rows and columns (undoable), and a link from a comment email opens the thread
- Version history (File → Version history, ⌘⌥⇧H): versions grouped by day with who edited, a read-only preview of every sheet with changed cells tinted, name a version, restore (undoable, today's state saved first) or copy into a new spreadsheet. Shares its screen, comment threads and server endpoints with Docs
- Unit tests (Vitest) for formula rewriting, structure changes, fill, sort, paste, filters, charts, comment positions and version changes; PHPUnit tests for Excel import and export, cell comments and spreadsheet versions

### Next
**Grid and editing**
- [ ] Arrow keys to point at references while typing a formula; references to other sheets by clicking their tab

**Formatting**
- [ ] Locale-aware separators (decimal comma) and translated function names
- [ ] More fonts (self-hosted web fonts); rich text within a cell
- [x] Single-colour conditional formatting in the Excel round trip
- [ ] Colour scales and alternating colours in the Excel round trip; date conditions; multiple ranges per rule

**Data**
- [x] Filter views (Data → Filter views): named filters saved with the sheet, which each person turns on for themselves, so others see the sheet as it is; rename, duplicate and delete them in the dark bar, share one by its link, and they follow inserted and deleted rows
- [ ] Sorting inside a filter view, slicers
- [ ] Pivot table filters, calculated fields, grouping dates by month or year, subtotals per group

**Visualise**
- [ ] Geo, candlestick, gauge and org charts; charts in the .xlsx export

**Collaboration**
- [ ] Protected ranges enforced by the collaboration server too (today the editor enforces them); comments that follow their cells when sorting; assign a comment to someone

**Import and export**
- [x] CSV import (as a new sheet) and export (current sheet)
- [x] .xlsx, .xls, .ods import (converted on open from Drive) and .xlsx export
- [x] Fonts, sizes, underline, wrapping, vertical alignment, borders, row heights and custom number formats in the Excel round trip
- [ ] Charts in PDF prints; headers, footers and page breaks

---

## Platform (shared by all apps)
- [x] Real-time service: a Hocuspocus container next to the app, with Yjs state and JSON stored in PostgreSQL, and short-lived signed tokens
- [ ] Scale the real-time service beyond one instance (Hocuspocus Redis extension on Scaleway Managed Redis)
- [ ] Queue workers and Redis (Scaleway Managed Redis) for background work
- [x] Notifications: a bell in the top bar for things shared with you, comments, replies and mentions, invitations from colleagues (and changes and cancellations), and bookings on your booking pages; mark read one by one or all at once (emails go out as before)
- [ ] Notification settings per kind, and push notifications
- [x] Search across apps (the magnifier in the top bar): file and folder names and the words inside documents, spreadsheets and presentations, mail (not trash or spam), events in calendars you can see the details of (private ones stay private) and ones you're invited to, contacts and tasks; each result opens where it lives
- [ ] Faster search for large organizations: PostgreSQL full-text indexes, then Meilisearch

## Drive
- [x] Folders, uploads straight to the bucket, preview, rename, move, star, trash, quota, recent, search
- [x] Sharing files and folders (folder access flows to everything inside), "Shared with me", role-aware actions
- [x] Select several (click, ⇧-click for a range, ⌘-click, ⌘A), with a selection bar: share, download, move, trash, star; restore and delete forever in Trash; drag several onto a folder
- [x] List and grid layouts (image thumbnails), sorting by name, last modified or size with folders first, a details panel (type, size, contents of folders, location, owner, dates, who uploaded it, who has access), keyboard shortcuts (Enter, Delete, Esc, v)
- [x] Folder upload (choose or drop a folder: its folders are made and its files go in), zip download of a selection or a folder (documents as web pages, spreadsheets as Excel)
- [x] Manage versions: upload a new version in place (name, place, sharing and links stay), download, restore or delete earlier ones; they count towards the owner's storage
- [x] Anyone with the link: files (with previews), folders (and everything in them), documents and spreadsheets as read-only pages (formulas worked out), presentations as slides to page through or present, with downloads; images in documents and presentations come along; not indexed by search engines; not on the demo, and an admin can switch it off
- [x] Activity panel (Details | Activity): who made, uploaded, edited (one entry per hour of editing), renamed, moved, trashed, restored, shared or unshared what, link changes and new versions; for a folder, everything inside it too; with nothing selected, all of your Drive
- [x] Stars are each person's own: anyone who can open a file or folder may star it (in Drive, Docs, Sheets and Slides), and Starred lists yours, shared items too, leaving out what you can no longer open
- [x] Access requests: opening a link you can't use shows "You need access" (without naming the item) and lets colleagues ask for viewer, commenter or editor access with a message; the owner gets an email and a notification, and shares (choosing the role) or declines from a review page
- [ ] Shared drives
- [ ] Resumable multipart uploads (> 5 GB); thumbnails for documents, PDFs and videos; Office previews; full-text search of contents

## Calendar

### Built ✅
- Calendars per person per organization: a primary one and any number more, each with a colour; show or hide each, rename, delete
- Events with title, time or all day, time zone, location, description, colour, busy or free, visibility and reminders
- Repeating events (RRULE, expanded with sabre/vobject, BSD-3): presets (daily, weekly on the day, monthly on the nth weekday, annually, every weekday) and custom rules (every N days/weeks/months/years, on chosen weekdays, ending never, on a date or after N times). A series keeps its local time across daylight saving
- "This event", "This and following events" (the series splits) and "All events" for changing, moving and deleting occurrences of a repeating event
- Day, week, month and schedule views; a mini month; overlapping events side by side; a line at the current time; drag on the grid to create, drag to move (to another day too), drag the bottom edge to change the length; drag between days in the month view
- Keyboard shortcuts: c, t, j/k (n/p), d/w/m/a (1–4)
- Sharing: every primary calendar shows free/busy to the organization (Workspace's default); share with the organization or with people as "free/busy", "all details" or "make changes"; add colleagues' calendars under Other calendars. Free/busy viewers see "Busy" blocks only (free time hidden), and private events stay "Busy" for anyone who can't change the calendar
- Guests: colleagues suggested as you type, anyone else by address, optional guests; guests see the event in their own calendar (the same event, not a copy) and answer Yes, No or Maybe; unanswered invitations show as outlines; the organizer sees who's coming; guests follow a series into its changed occurrences
- Find a time: everyone's busy time on the day, click a free slot to move the event there
- Invitations by email (iCalendar, RFC 5545/5546, with sabre/vobject): each guest gets a message from the organizer's mailbox with an .ics (METHOD:REQUEST, the series with RRULE, EXDATE and its changed occurrences) and Yes / No / Maybe links that open a page with buttons (signed per guest, no account needed, and safe from link scanners); changes send an updated invitation, cancelling sends METHOD:CANCEL
- From other calendar apps: invitations land in your calendar awaiting an answer (later versions update it, older ones are ignored, your answer stays), cancellations take events away, and replies update the guest list; answering an outside invitation in MegaWerk mails the organizer a METHOD:REPLY
- In Mail, an invitation shows a card with the event and Yes / No / Maybe
- Reminders: notifications (a toast on any MegaWerk page, and a browser notification once allowed) and emails (sent by the minute tick, once each); default notifications for new events in Calendar settings
- Working hours per weekday, shaded in the day and week views
- Out of office and focus time: event types that can decline invitations at that time automatically, with a message (also invitations from other calendar apps, answered by email)
- CalDAV (sabre/dav, BSD-3) at /dav/ with /.well-known/caldav, for iPhone, macOS Calendar, Thunderbird and DAVx⁵: your calendars and events both ways, signed in with an app password; guests added in an app are invited by MegaWerk
- .ics export and import (guests in an imported file are kept as names, never put into other people's calendars), a secret iCal address per calendar that can be reset or turned off, and subscribing to calendars from elsewhere by URL (https:// or webcal://), fetched safely and refreshed every hour, read-only

- Rooms and resources (Settings → Rooms, managed by admins): add rooms to an event and see which are free then; a room accepts when free and declines when someone booked it first (a repeating event is checked a year ahead); it checks again when the event moves; changed occurrences keep their rooms
- Booking pages (appointment schedules): weekly hours, appointment length, buffers, notice, how far ahead and how many a day; a public page shows only free times in the visitor's time zone; a booking lands in your calendar with the guest invited by email, and the guest cancels from a signed link

### Next
- [x] Tasks in Calendar: tasks with a due date show on their day (at their time, or all day) as their own calendar to show or hide; click one to see its details and mark it done, drag it to another day or time
- [x] Working location: where you usually work each weekday (Home, Office or a place you name) in Calendar settings, changed for a single day from the chip under its date in the day and week views (or marked as not working)
- [x] Colleagues' working locations in Find a time (under each guest, only when their calendar is shared with the organization)
- [x] Room calendars to browse: Other calendars → Browse rooms shows a room's bookings beside your calendars (titles, or "Booked" for private events), to show, hide or remove
- [ ] Shared calendars over CalDAV

## Slides

### Built ✅
- Presentations in Drive (New → Presentation, Slides home with the first slide as thumbnail), shared, starred, trashed and copied like Docs and Sheets
- Real-time co-editing over the collaboration server: slides and the things on them merge per object, text in each box and the speaker notes merge letter by letter (each is its own rich-text fragment), with live cursors in text, others' selections outlined in their colour and dots on the slides they're on; plain HTTP saving without the server
- 16:9 canvas: select (click, Shift-click, drag a box around), move with snapping to the slide's centre and edges and to other objects (pink guides; Alt to switch off), resize from eight handles (Shift keeps the shape; images keep theirs unless Shift), rotate (Shift in 15° steps), nudge with the arrow keys; things may hang off the slide
- Text boxes, 20 shapes with text inside, lines and arrows, images (upload, paste or drop; stored in Drive next to the presentation); fill, border colour, weight and dash; arrowheads
- Text: font, size, bold, italic, underline, strikethrough, colour, highlight, links, alignment, vertical alignment, bulleted and numbered lists; on the text being typed, or on whole boxes when they're selected
- Layouts (title, section, title and body, two columns, title only, one column, main point, big number, caption, blank) with "Click to add title" placeholders; applying a layout moves the text into its places; empty new text boxes go away when you leave them
- 8 themes (background, title and text colours, fonts, shape colours), backgrounds per slide or all, transitions (fade, slide in), skip slide
- Filmstrip: select several, drag to reorder, duplicate, delete, move, context menu; grid view; speaker notes; zoom
- Arrange: order, align, distribute, centre on the slide, rotate and flip; cut, copy, paste (also between presentations) and duplicate; undo and redo; keyboard shortcuts
- Slideshow: full screen, keys and clicks, go to a slide by number, black or white screen (b, w), from the current slide or the beginning; presenter view in its own window with the current and next slide, speaker notes and a timer
- Comments on a slide or something on it, with markers on the canvas and counts in the filmstrip; version history with changed slides marked; name versions, restore or copy one
- Download as PowerPoint (pptxgenjs, MIT: text stays text, shapes stay shapes, with notes and skipped slides), PDF (print, one slide per page) and plain text
- Open PowerPoint files from Drive (.pptx, read with PHP's own zip and XML): slides, backgrounds, text boxes and placeholders in the places and styles the layout and master give them, bullets, links (web and mail only), shapes, lines and arrows, pictures (kept in Drive next to the presentation), groups, speaker notes and skipped slides; tables and charts are counted and left out. Opening the file again goes to the same presentation

### Next
- [ ] Tables and charts from PowerPoint files; picture backgrounds
- [x] Slide numbers (Insert → Slide numbers), with or without title slides: on slides, thumbnails, the slideshow, prints and PowerPoint downloads
- [ ] Group objects, tables, charts from Sheets, image crop and replace
- [x] Find and replace (Edit menu, ⌘⇧H) across every slide's text and speaker notes, keeping formatting; match case, step through matches slide by slide, replace one or all
- [ ] Object animations; video; editing themes and layouts (master)

## Mail

### Built ✅
- Multi-tenant from the start: every organization has its own mail domain (self-hosted: MAIL_DOMAIN; with several organizations: a subdomain each) and every member a mailbox on it, created when the domain is set up or the member joins. Messages, labels and settings belong to a mailbox (a person in one organization), never to a login, so login addresses elsewhere (gmail.com…) are never treated as mailboxes
- Delivery: hosted addresses get their copy directly, across organizations too; unknown addresses on hosted domains bounce ("Address not found"); everything else leaves through the configured mailer (SMTP or Scaleway TEM), with Message-ID, In-Reply-To and Auto-Submitted headers
- Incoming mail: any mail server (Stalwart, Postfix…) hands raw MIME to /internal/mail/inbound with MAIL_INBOUND_SECRET and the envelope recipients; parsed with zbateson/mail-mime-parser (BSD-2), attachments kept in object storage
- Webmail: Inbox, Starred, Sent, Drafts, All mail, Spam, Trash and labels; conversations threaded by In-Reply-To; select and archive, delete, report spam, mark read/unread, star, label; delete forever from Trash and Spam; search with from:, to:, subject:, has:attachment, is:unread, is:starred; new mail refreshes every 30 seconds
- Conversation view with each message in a sandboxed frame (no scripts, strict CSP) after server-side cleaning (symfony/html-sanitizer); attachments to download; reply, reply all, forward with the quoted message
- Composer in the corner (minimise, full screen): recipients with suggestions from colleagues and past correspondents, Cc/Bcc, rich text, links, attachments (25 MB in total), drafts saved as you type, ⌘Enter to send
- Insert files using Drive (attach a copy, or insert links; Docs, Sheets, Slides and folders go in as links), with folders and search; forwarding brings the attachments along
- Inline images: pasted, dropped or inserted photos go in the body and travel as cid: parts (multipart/related), and inline images in incoming mail show in place
- Typed addresses count when you send straight away (⌘Enter from the To field); Tab goes from To to Subject, ⌘⇧C and ⌘⇧B add Cc and Bcc
- Undo send: every message is held for 5, 10, 20 or 30 seconds (Settings) with Undo, which brings the draft back; after the window the browser sends it, and the minute tick does if the tab closed
- Schedule send: tomorrow morning or afternoon, Monday morning, or a date and time; a Scheduled folder, Send now and Cancel send (back to a draft)
- Snooze (b): later today, tomorrow, this weekend, next week or a date and time; a Snoozed folder; conversations come back on top and unread when the time comes or someone replies
- Filters: from, to, subject, has the words, doesn't have, has attachment → skip the Inbox, mark as read, star, apply a label, never send to Spam, delete; also on matching conversations already there; "Filter messages like these" from a conversation
- Forwarding: addresses confirmed by their owner (a link to a page with a button, so link scanners can't confirm), automatic forwarding with keep / mark read / archive / delete for MegaWerk's copy, and "Forward it to" in filters. Mail forwarded elsewhere is sent as the mailbox ("Alan via MegaWerk", replies to Alan), since MegaWerk can't send as someone else's domain; within MegaWerk the original arrives as is. X-Loop and a forwarding chain stop loops; spam isn't forwarded; on the demo, forwarding stays within the demo
- Importance markers: mail from colleagues to you, from people you've written to, or in conversations you're in is marked important (never automatic mail); mark by hand (+, -), an Important folder, and "always / never mark as important" in filters
- Mute (m): the conversation leaves the inbox and replies to it stay out; Block a sender: their mail goes to Spam (unblock in Settings)
- Other contacts: everyone you write to is remembered, and suggestions put the people you write to most first
- Print a conversation (a clean page that only runs its own print call); download a message as .eml; expand and collapse all
- More shortcuts: x, + / =, -, m, b, g then i/s/b/t/d/a, * then a/n/r/u, and ? for the list
- Remote images through MegaWerk's image proxy: senders never see your address or when you read their mail, and the message frame loads nothing from elsewhere. Signed links, only public addresses (resolved once and pinned), redirects checked hop by hop, images only, 10 MB at most; or "Ask before displaying external images"; replies quote the original images
- Authentication: SPF, DKIM and DMARC from our mail server's Authentication-Results (MAIL_AUTHSERV_ID; anyone else's are ignored), shown with each message ("mailed-by", "signed-by"), with a warning when the sender couldn't be verified
- Spam: DMARC failures, mail pretending to come from your own domain, the mail server's verdict (when MAIL_TRUST_SPAM_HEADER is on) and each mailbox's own learning filter (naive Bayes, taught by Report spam, Not spam and your replies) send mail to Spam, saying why; people you write to and colleagues aren't judged by their words
- Receiving: an optional MX in Terraform (Postfix on a Scaleway Instance) that asks MegaWerk whether each recipient exists while the sender is connected, then pipes the message to MegaWerk with the client's address, HELO and envelope sender; it relays nothing. MegaWerk checks SPF (mlocati/spf-lib, MIT), DKIM (RSA and Ed25519) and DMARC (alignment, p=none / quarantine / reject) itself, so any MTA can hand mail over
- Sending: every outgoing message is DKIM-signed by MegaWerk, whichever mailer delivers it: with the platform's key for its domain and subdomains (slug.megawerk.eu aligns with megawerk.eu), or an organization's own key for its own domain
- Your own domains (Settings → Mail domains): add one and MegaWerk lists the records to publish (ownership TXT, MX, SPF, DKIM with a key of its own, DMARC), checks them in DNS, and verifies the domain once the ownership record is there; until then it isn't treated as ours. Make it primary and everyone's address moves there, their old addresses staying on as aliases that still receive mail
- Mail apps (Settings → Mail apps): Apple Mail, Outlook, Thunderbird and phones sign in with app passwords (16 letters, shown once, revocable; wrong guesses rate-limited). IMAP4rev1 on 993 with LITERAL+, IDLE, UIDPLUS, MOVE, SPECIAL-USE, NAMESPACE, ID and UNSELECT: labels are folders, with Inbox, Starred, Important, Sent, Drafts, All Mail, Spam and Trash; stable UIDs per folder; byte-exact BODYSTRUCTURE and sections; FLAGS (\Seen, \Flagged, \Answered, \Deleted, \Draft), SEARCH, COPY, MOVE, EXPUNGE that suits labels (archive from the inbox, gone for good from Trash), APPEND for drafts and Sent copies (no duplicates), and labels made, renamed and removed from the app. SMTP submission on 465: send as yourself or an alias, Bcc from the envelope, attachments and inline images kept, the app's Message-ID kept. Both TLS-only (`php artisan mail:serve imap|smtp`), on the mail server in Terraform with a Let's Encrypt certificate. On MegaWerk Cloud's Free plan the same hold applies as in the webmail: mail from apps to addresses outside MegaWerk stays in Sent, undelivered, until the organization is unlocked
- Signature, vacation responder (dates, subject, message, only people in my organization; one reply per sender) and labels in Mail settings
- Keyboard shortcuts: c, /, j/k, o, u, e, #, !, s, r, a, f, Shift+I, Shift+U

### Next
- [x] "Add to Contacts" from a message
- [x] Contact photos: senders in a conversation show their photo from your contacts
- [x] Conversation layout: one Reply / Reply all / Forward row under the conversation (no doubled buttons), a reply arrow and a menu (reply all, forward, download, print, filter, add to contacts, block) in each open message's header, long conversations folded into "N older messages"
- [x] A card with the sender's details on hovering their name: photo, name, job title, company and phone from your contacts, whether they're in your organization, how much mail you've had from them; Email, their mail, open or add the contact, copy the address
- [x] Several signatures (Mail settings → Writing): one for new mail and one for replies and forwards, switched in the composer (the old one is swapped, before any quote)
- [x] A signature per sending address: each alias follows the main address or has its own for new mail and for replies (Mail settings → Writing), swapped in the composer when From changes
- [x] Templates: save a draft as a template from the composer, insert one there (its subject too when there's none), delete them in Mail settings
- [x] Sending a template from a filter (auto-reply): "Send template" in a filter replies to the sender, at most once a day each, never to no-reply addresses, sent as automatic so other responders stay quiet
- [x] Send as an alias (a From picker in the composer, checked on the server), replies going out from the address they were sent to
- [ ] Sending as an address elsewhere (verified, through its own SMTP server)
- [x] Inbox types: default, important first, unread first, starred first (a heading for each section)
- [x] Inbox categories (Primary, Promotions, Social, Updates, Forums): sorted as mail arrives (social networks, discussion lists, receipts and notices, bulk mail; anyone you know stays in Primary), tabs with new counts (Mail settings → General, with the default inbox type), "Move to tab"
- [x] Reading pane to the right of the list (two-line rows beside it), density (default or compact)
- [x] Reading pane below the list; 25, 50 or 100 conversations per page
- [x] Conversation view off (Mail settings → General): each message on its own row, opened, archived and labelled on its own
- [x] Nested labels with colours ("Clients/Acme", as IMAP folders do): nest under another when creating, rename with sub-labels following, removing a parent moves its sub-labels up; folding in the label list with unread counts; each label shown always, only with unread mail, or behind "More", and on conversations in the list or not
- [x] Unsubscribe from mailing lists: one click where the list supports it (RFC 8058, posted from MegaWerk with the same guards as the image proxy), otherwise an email to the list or its page
- [x] Desktop notifications for new mail (Mail settings → General, per browser: new mail or important mail only), from any app while MegaWerk is open, one per conversation; a click opens it
- [x] Follow-up nudges: at the top of the inbox, important mail unanswered for 3 to 14 days ("Reply?") and sent mail nobody answered ("Follow up?"); newsletters and automatic mail left out; dismiss one, or turn them off in Mail settings
- [x] Attachment previews in the conversation: cards with thumbnails for pictures; pictures, PDFs, text, audio and video open in a preview (sandboxed, as in Drive); Download and Save to Drive (counted against storage)
- [ ] Office files previewed in the conversation (once Drive has Office previews)
- [ ] Confidential mode (expiring, no forwarding or downloading), delegation (someone else reads and sends for you), shared mailboxes

## Contacts

### Built ✅
- Your own address book in each organization: names (with prefix, middle name, suffix, nickname), company, job title and department, email addresses, phone numbers and addresses with labels, birthday (with or without the year), websites and notes; star, search, delete to the trash and recover
- Labels: make, rename and delete; add or remove them on several contacts at once
- Frequently contacted and Other contacts from Mail (people you write to), with "Add to contacts"; the organization's directory
- Merge and fix: contacts with the same email address, phone number (06… and +31 6… count as one) or name are grouped to merge, one by one or all at once
- Import vCard (.vcf) and CSV from Google Contacts (old and new columns) or Outlook, with a label for the import; export as Google CSV or vCard (formula-like cells defused, phone numbers kept)
- CardDAV at /dav/ with /.well-known/carddav for iPhone, macOS Contacts, Thunderbird and DAVx⁵, with an app password: contacts both ways, categories as labels, deleted in an app goes to the trash
- Mail suggests your contacts first when you address a message; Calendar suggests them as guests; email a contact straight from Contacts

### Next
- [x] Birthdays in Calendar: a Birthdays calendar to show or hide, with the age when the year is known (29 February on the 28th in other years) and a link to the contact
- [x] Contact photos: add, change or remove one (cut square and made small in the browser); shown in the list and on the card; they travel in vCard imports and exports and over CardDAV, and survive merging
- [ ] Shared address books for the organization

## Tasks

### Built ✅
- Lists of tasks per person per organization (everyone starts with "My Tasks"): create, rename, delete, delete all completed tasks
- Tasks with a title, details, a due date and time, and a star; Starred across all lists; search
- Subtasks one level deep: add them in the details, or press Tab on a task to tuck it under the one above (Shift+Tab to take it out); Enter adds a task below, Backspace on an empty one removes it
- Sort by my order (drag to reorder, also into or out of a task), date, starred first or title; overdue dates in red
- Mark complete (a task's subtasks with it); a collapsed Completed section to bring them back; move a task (with its subtasks) to another list
- Due tasks show in Calendar (see above)

### Next
- [x] Repeating tasks: daily, on a weekday, every weekday, monthly on the day, yearly, or a rule of your own (every N days, weeks on chosen days, months or years, ending on a date or after a number of times); when one is done the next appears
- [ ] Tasks from Mail and Docs (assign from a comment), a Tasks panel beside the other apps

## Meet

Video meetings in MegaWerk, with media kept on EU servers MegaWerk runs itself.

**How it's built.** A selective forwarding unit (SFU) carries the audio and video, so a meeting doesn't depend on every participant's upload speed. That's [LiveKit](https://github.com/livekit/livekit) (Apache-2.0, AGPL-compatible): one Go server with TURN built in, plus Egress for recordings and SIP for dial-in. The browser uses `livekit-client` (Apache-2.0). Laravel stays in charge of who may join: it issues short-lived join tokens (JWT, `firebase/php-jwt`, BSD) only to people the meeting and the organization's policy allow. Media needs UDP, which Scaleway Serverless Containers can't carry, so on MegaWerk Cloud LiveKit runs on its own Scaleway Instance (in Terraform, like the mail server). Self-hosted installs get a docker-compose service. Nothing goes through a US provider.

### Next
- [x] LiveKit server: Terraform Instance (`meet_server`, `meet_hostname`: Caddy with Let's Encrypt for the signalling WebSocket, UDP 50000–60000, TCP 7881, TURN on UDP 3478, webhooks to MegaWerk, the key and secret wired into the app), and `infra/meet/compose.yaml` for self-hosting
- [ ] TURN over TLS on 443 for networks that only allow HTTPS
- [x] Meetings with codes to join by (`abc-defg-hij`) and links; "New meeting" (start now, or a link for later); join by code or link; Meet home with upcoming meetings from Calendar and your recent ones
- [x] Join page: camera preview, join with microphone or camera off, guests give their name
- [x] Device pickers (camera, microphone, speakers) before a meeting and in its Settings panel, switched at once
- [x] In the meeting: grid, or a presenter or pinned person on the stage with the others beside; who's speaking; screen sharing (with audio); chat (gone when the call ends); raise hand; reactions; participant list; leave, and for hosts end the call for everyone
- [x] Hosts: mute everyone or one person, remove someone, lock the meeting, "Quick access" off (everyone knocks); all through MegaWerk, never admin rights in the browser
- [x] Co-hosts picked in the People panel, getting the host controls straight away (their metadata changes in the call)
- [x] Guests outside the organization: knock to join, admitted by a host (a toast and the People panel); Admin console → Security decides whether outsiders may ask at all
- [x] Calendar: "Add MegaWerk Meet video conferencing" on events (a meeting of its own, the organizer hosting), the link in invitations and the .ics (LOCATION, DESCRIPTION, URL), Join on the event card and the reminder; Mail invitation cards with Join (only for this MegaWerk's own meeting links)
- [x] Background blur, slight or full (in the browser with LiveKit track processors and MediaPipe, Apache-2.0; the WebAssembly and model served by MegaWerk, no CDN), noise suppression
- [x] Background replacement: four built-in backgrounds painted in the browser (nothing fetched)
- [x] Your own background picture, used from the device, never uploaded
- [x] Recording into the Drive of the host who starts it, in "Meet Recordings" (LiveKit Egress writes the MP4 straight into Drive's bucket; a signed webhook files it), a REC badge and a notice for everyone, an Admin console switch; Egress in Terraform (`meet_recording`) and the compose file. Needs Drive on S3-compatible storage. Not yet tried against a running Egress
- [ ] Captions and transcripts, saved as a document in Drive (Whisper, MIT, run on our own servers; opt-in)
- [x] Polls (hosts start them; everyone votes; results to hosts, or to everyone) and Q&A (everyone asks and upvotes; hosts mark answered or hide), handed to people who join late; raised hands in order, hosts lowering them
- [x] Breakout rooms: hosts set how many, shuffle people in and move them by hand, open and close them, and drop in on one; people move by themselves (a token for their room only, issued by MegaWerk) and come back when the rooms close
- [ ] Dial-in by phone (LiveKit SIP through an EU SIP trunk), live streaming to a view-only page
- [ ] End-to-end encryption for meetings that ask for it (no recording or captions then)
- [x] Audit log entries (meeting created and started, guests admitted, people removed); attendance report per meeting (from the media server's signed webhooks) on Meet home, downloadable as CSV
- [x] Usage report (Admin console → Meet): meetings, time in them, people and guests over 30 days, each meeting with its numbers and whether it was recorded

## Known gaps
- Sending from an organization's own domain through Scaleway TEM needs that domain registered in TEM too; MegaWerk doesn't register it there yet (any SMTP relay that allows it works today).
- Pre-signed S3 uploads can't cap file size up front. Oversized uploads are only deleted when they complete; multipart uploads with per-part limits will close this.
- Without the collaboration server (no custom domain, or `COLLAB_URL` empty), Docs falls back to single-editor HTTP saving, where a second tab's save is refused rather than merged.
- Removing someone's access takes effect at their next reconnect (tokens live 2 minutes); an open session isn't cut off immediately yet.
- Once, a restored version didn't save through the collaboration server; it couldn't be reproduced afterwards. Failed saves are now logged with Laravel's response, so a repeat will show its cause.
- Exported HTML points at images on the server, so they only load for signed-in owners.
- Until this fix, saving document content over HTTP or from the collaboration server trimmed spaces at the edges of runs of text in the stored JSON (the live document was fine). Content is stored whole now and corrects itself on the next save; version snapshots taken before keep the trimmed text.
- The installer (`install/install.sh`) has been run from scratch on Ubuntu 24.04 (ARM64 and x86-64) and Debian 12, and `install/scaleway.sh` against a real Scaleway account. Other distributions haven't been tried.
