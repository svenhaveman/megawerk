# Security policy

Please report vulnerabilities privately with GitHub's "Report a vulnerability" button (the repository's Security tab). Do not open a public issue.

Include the affected version or commit, the steps to reproduce, and the impact you expect. This is a community project without paid staff, so give the maintainers some time to answer. A disclosure date is agreed once a fix is ready.

Only the latest release, and `main`, receive security fixes.

## AI assistants (MCP)

MegaWerk's MCP server (`/mcp`) lets AI assistants search and read documents for the person who connected them. The threat model, in short:

**What's protected:** the documents, spreadsheets, presentations and files in an organization, and the boundary between people and between organizations.

**Trust boundaries:** the assistant (a third-party app and the company behind it) is trusted only as far as the person who connected it. It gets a token for one person and one organization, read-only, and nothing more.

| Threat                                              | Mitigation                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| An assistant reads more than its person may         | Every tool call checks each item with `DriveAccess`, the same rules as the app, inside the connection's organization (`drive_items.organization_id`). Unknown, foreign and forbidden ids get the same answer. Search leaves out access that comes only from a link. One scope, `documents:read`; no write tools exist.   |
| Access after it should end                          | Each request checks the token (signature, expiry, revocation), the connection, the admin switch and active membership. Disconnecting, switching off, leaving or suspension stop it on the next request. Access tokens last 1 hour; refresh tokens rotate and are revoked on reuse.      |
| Stolen authorization codes                          | PKCE with S256 is required (`plain` and no PKCE are refused), codes last 10 minutes and are used once, and redirect URIs must match exactly.                                                                                                                                                                             |
| A malicious app that tricks someone into consenting | Consent always appears, even for an app connected before. It shows the app's name, where it sends the person back to, and a warning when MegaWerk can't check who made the app (registered dynamically rather than through a metadata document). Redirects are https, loopback http, or a known desktop-app scheme only. |
| Mix-up and tokens meant for other servers           | Responses carry `iss` (RFC 9207). Resource indicators other than MegaWerk's `/mcp` are refused (RFC 8707). Tokens are only issued for, and only accepted by, `/mcp`.                                                                                                                                                     |
| Token passthrough                                   | The MCP server calls no other service with the assistant's token, and accepts no token but its own (the `mcp` guard, bearer header only, never cookies or query strings).                                                                                                                                                |
| SSRF through Client ID Metadata Documents           | Fetched only over https on port 443, from hosts whose every address is public, pinned to the checked address (no DNS rebinding), with no redirects, a 5-second timeout and a 16 KB limit. The document's `client_id` must equal its address.                                                                             |
| DNS rebinding and cross-site use                    | `/mcp` refuses requests with an `Origin` other than MegaWerk's own (403), and all MCP and OAuth routes answer only on MegaWerk's own host, not on organizations' web addresses.                                                                                                                                          |
| Abuse and floods                                    | Per person and app: 120 requests a minute (`config/mcp.php`), plus limits per IP on discovery, registration, tokens and `/mcp`. Apps nobody connected are deleted after 30 days (`mcp:prune-clients`); expired tokens are purged daily.                                                                                  |
| Prompt injection through document content           | Content is returned as data. The server's instructions tell assistants to treat it so. Since the tools can't change anything, the impact stays within what the person can read. Hosts should still confirm before acting on it elsewhere.                                                                                |
| Accountability                                      | The organization's audit log records connections, disconnections, every document read (with its id and name) and each search (the count of results, not the words).                                                                                                                                                      |

Out of scope: what the assistant's vendor does with content once it's sent there (the person's and the organization's choice), and the assistant's own client-side security.
