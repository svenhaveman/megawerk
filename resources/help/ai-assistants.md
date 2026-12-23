---
title: AI assistants (Claude and others)
description: Connect Claude or another AI assistant to MegaWerk so it can search and read your documents, spreadsheets, presentations and files. What it can see, and how to disconnect it.
section: Your settings
order: 3
---

You can let an AI assistant such as Claude search and read your MegaWerk: your documents, spreadsheets, presentations and Drive files. Ask it to "find the Q3 budget and summarise it", or to compare two proposals, and it looks them up for you.

MegaWerk talks to assistants through the **Model Context Protocol (MCP)**, the open standard Claude, ChatGPT, Cursor, VS Code and others use for this. You only need one address:

```
https://work.example.com/mcp
```

On a self-hosted MegaWerk, it's your MegaWerk's address followed by `/mcp`. **Settings** → **Connected apps** shows the exact address with a copy button.

## Before you start

- **Your admin switches it on.** It's off until an owner or admin turns on **Allow AI assistants (MCP)** under **Admin console** → **Security**.

If either is missing, signing in tells you which.

## Connect Claude

1. In Claude, open **Settings** → **Connectors** and click **Add custom connector**.
2. Give it a name, such as _MegaWerk_, and paste your MegaWerk address followed by `/mcp` as the URL. Leave the advanced settings (OAuth client ID and secret) empty.
3. Click **Add**, then **Connect**. A MegaWerk page opens.
4. Sign in to MegaWerk as usual, with your 2-step verification or your company's single sign-on.
5. Check the app's name and where it sends you back to, choose the organization it's for, and click **Allow**.

You're back in Claude, and MegaWerk shows up as a connector you can switch on in a chat. In a team or enterprise plan of Claude, an owner may have to add the connector first. Other assistants work the same way: add a remote MCP server (sometimes called a custom connector) with the address, and sign in when they ask.

## What an assistant can see and do

An assistant you connect works **as you**, in **one organization**, and only **reads**:

- **It can search and read** the documents, spreadsheets, presentations, folders and files you could open yourself in that organization: your own, and what others shared with you. Search finds what's yours or shared with you; a file shared only by link can be read when the assistant has its link, just as you can open it.
- **It reads** documents as text with their headings, lists and tables. It reads spreadsheets sheet by sheet with the values formulas work out to, and presentations slide by slide with the speaker notes. Text files are read as they are. For other files, such as PDFs and images, it only gets the name, type and size.
- **It can't** change, create, delete, share or comment on anything. It can't see your mail, calendar, contacts, tasks or meetings, or other people's files that weren't shared with you.

What you send to the assistant, and what it reads from MegaWerk for you, goes to the company behind it (for Claude, Anthropic) under their terms. Your organization's rules about where its documents may go still apply.

## See and disconnect connected apps

**Settings** → **Connected apps** lists every assistant you connected, the organization it's for, and when it last read something. Click **Disconnect** to sign it out at once; it has to ask you again to come back.

An assistant also stops working right away if an admin switches AI assistants off, or if you leave the organization or are suspended.

## For admins

- **Allow AI assistants (MCP)** under **Admin console** → **Security** decides it for the whole organization. Switching it off stops every connected assistant on its next request.
- The [audit log](admin-meet-rooms-audit#audit-log) records each connection and disconnection, every document an assistant reads (_mcp.document_read_, with the file), and each search (_mcp.documents_searched_, with the number of results but not the words searched for).
- Assistants sign in through MegaWerk itself, so your sign-in rules apply, including required 2-step verification and single sign-on. They get a token that lasts an hour and is renewed quietly, until someone disconnects them.
