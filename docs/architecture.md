# How MegaWerk is built

For people who want to change it, or know what they're running. Setting up a copy to work on is in the [README](../README.md#local-development).

## Stack

- Laravel 13, Inertia 3 and React 19 with shadcn/ui
- Docs editor on TipTap 3 / ProseMirror, real-time collaboration on Yjs and Hocuspocus (all MIT)
- Sheets: our own grid on Yjs, formulas by HyperFormula (GPL-3.0), charts by Recharts (MIT), Excel import and export by PhpSpreadsheet (MIT)
- Meetings on LiveKit (Apache-2.0)
- PostgreSQL in production, SQLite for local development
- File contents on the server's disk or in S3-compatible object storage

## Architecture

```
browser ──HTTPS──▶ Caddy ──▶ Laravel app ──▶ PostgreSQL (accounts, documents, mail, sessions)
   │                 │           │     └────▶ files: disk or object storage
   │                 │           ▲ load / save (shared secret)
   ├──/collab────────┼──▶ collaboration server (Hocuspocus)
   ├──/rtc───────────┴──▶ LiveKit (meetings) ──webhooks──▶ app
   └──UDP 7882──────────▶ LiveKit (sound and picture)
```

**Real-time editing.** When someone opens a document, the app gives the browser a two-minute token, signed with `COLLAB_SECRET`, naming the document and the person's role. The collaboration server checks the signature itself. Viewers and commenters get read-only connections, so the server drops their changes. It loads and saves documents through the app's internal API (`/internal/collab/...`). It stores Yjs state for lossless merging, plus ProseMirror JSON for search, export and the fallback. Without a collaboration server, Docs saves over plain HTTP and one person edits at a time.

With object storage, the app never carries file bytes:

- **Uploads** go straight from the browser to the bucket. The app reserves a pending item, hands the browser a pre-signed PUT URL, then confirms the object arrived and enforces the quota against its real size (`app/Http/Controllers/Drive/UploadController.php`).
- **Downloads** redirect to short-lived pre-signed GET URLs.
- **Objects are keyed** `users/{id}/{ulid}`, so renaming or moving a file is a metadata-only change.
- **Bucket versioning** is on, and old versions expire after 30 days.

On the server's own disk the same flow uses a signed app route in place of the bucket.

## AI assistants (MCP)

MegaWerk is a remote [Model Context Protocol](https://modelcontextprotocol.io) server at `/mcp` (Streamable HTTP, protocol revision 2026-07-28, and earlier revisions from 2025-03-26 on through `initialize`). Claude, ChatGPT, Cursor, VS Code and other MCP clients connect with the URL alone. See the [help page](../resources/help/ai-assistants.md).

- **Tools, read-only:** `search_documents` (titles and content of Docs, Sheets, Slides and Drive files, with snippet, owner and last change, paged with a cursor) and `get_document` (a document as Markdown, each sheet as a Markdown table or CSV with formulas worked out, each slide's text and speaker notes, a folder's contents, a text file's text; long content in parts). Both check every item with `DriveAccess`, the same rules as the app, inside the one organization the person connected the assistant for.
- **Sign-in:** MegaWerk is its own OAuth 2.1 authorization server (Laravel Passport): PKCE with S256 only, Protected Resource Metadata (RFC 9728), Authorization Server Metadata (RFC 8414), Client ID Metadata Documents and Dynamic Client Registration (RFC 7591), resource indicators (RFC 8707), and `iss` in responses (RFC 9207). People sign in with MegaWerk's own sign-in (2-step verification, SSO) and agree on a consent page. Access tokens last an hour and refresh tokens are replaced on every use.
- **Who may use it:** an admin switches on **Allow AI assistants (MCP)** under Admin console → Security (off by default). People see and disconnect their assistants under Settings → Connected apps.
- **Code:** `app/Mcp` (the server and tools), `app/Support/Mcp` (access rules, text conversion, client metadata documents), `app/Http/Middleware/Mcp` and `routes/mcp.php`. Settings in `config/mcp.php`; the threat model is in [SECURITY.md](../SECURITY.md#ai-assistants-mcp).
- **Keys:** Passport signs tokens with an RSA key pair. Locally, `php artisan passport:keys` writes them to `storage/`. The installer (or Terraform) generates them and passes them as `PASSPORT_PRIVATE_KEY` and `PASSPORT_PUBLIC_KEY`.
- **Trying it locally:** `php artisan passport:keys`, start the app, switch AI assistants on in the Admin console, then run `npx @modelcontextprotocol/inspector` and connect to `http://localhost:8000/mcp` (Streamable HTTP, via the Inspector's proxy).
