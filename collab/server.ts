/**
 * MegaWerk real-time collaboration server.
 *
 * Browsers connect over WebSocket with a short-lived token signed by the
 * Laravel app (App\Support\CollabToken). Documents, spreadsheets and presentations are loaded
 * from and saved back to the app's internal API, both as Yjs state (for
 * lossless merging) and as JSON (for search, export and the HTTP fallback).
 *
 * Run: npm run collab   Env: APP_URL, COLLAB_SECRET, COLLAB_PORT (default 1234)
 */
import { createExtensions } from '@/lib/docs/editor';
import { setupMap } from '@/lib/docs/page-setup';
import { FormulaEngine } from '@/lib/sheets/engine';
import { fromJSON as spreadsheetFromJSON, toJSON as spreadsheetToJSON } from '@/lib/sheets/model';
import { sheetPreview } from '@/lib/sheets/preview';
import { fromJSON as presentationFromJSON, toJSON as presentationToJSON } from '@/lib/slides/model';
import { Database } from '@hocuspocus/extension-database';
import { Server } from '@hocuspocus/server';
import { getSchema } from '@tiptap/core';
import { prosemirrorJSONToYDoc, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import { createHmac, timingSafeEqual } from 'node:crypto';
import * as Y from 'yjs';

const SECRET = process.env.COLLAB_SECRET;
const APP_URL = (process.env.COLLAB_APP_URL || process.env.APP_URL || 'http://localhost:8000').replace(/\/$/, '');
const PORT = Number(process.env.COLLAB_PORT || process.env.PORT || 1234);
const FIELD = 'default'; // The Yjs fragment TipTap's Collaboration extension uses.
const EDITING_ROLES = ['owner', 'editor'];
const COMMENTS_CHANGED = 'comments-changed';

if (!SECRET) {
    console.error('COLLAB_SECRET is not set.');
    process.exit(1);
}

// Browser tokens are signed with a key made from the secret (App\Support\CollabToken); the secret itself is for the app.
const TOKEN_KEY = createHmac('sha256', SECRET).update('browser-tokens').digest();

const schema = getSchema(createExtensions({ collaborative: true }));

/** Documents, spreadsheets and presentations store different Yjs structures; remember which each one is. */
const kinds = new Map<string, 'document' | 'spreadsheet' | 'presentation'>();

/**
 * Spreadsheets loaded here keep a formula engine, so their thumbnail (the top-left of the first sheet)
 * shows worked-out values, which only this server and the editor can work out.
 */
const engines = new Map<string, FormulaEngine>();
/** Spreadsheets whose stored thumbnail has its formulas left empty: sent again once loaded. */
const stalePreviews = new Set<string>();

function previewOf(documentName: string, document: Y.Doc) {
    let engine = engines.get(documentName);
    if (!engine) {
        engine = new FormulaEngine(document);
        engines.set(documentName, engine);
    }
    return sheetPreview(document, engine);
}

interface Claims {
    doc: string;
    uid: number;
    name: string;
    role: 'owner' | 'editor' | 'commenter' | 'viewer';
    exp: number;
}

function verify(token: string): Claims {
    const [claims, signature = ''] = token.split('.');
    const expected = createHmac('sha256', TOKEN_KEY).update(claims).digest('base64url');

    if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
        throw new Error('Invalid token');
    }

    const parsed: Claims = JSON.parse(Buffer.from(claims, 'base64url').toString());
    if (parsed.exp < Date.now() / 1000) throw new Error('Token expired');

    return parsed;
}

async function app(documentName: string, init: RequestInit = {}, path = ''): Promise<Response> {
    const response = await fetch(`${APP_URL}/internal/collab/documents/${encodeURIComponent(documentName)}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${SECRET}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    });
    if (!response.ok) {
        const error = new Error(
            `App responded ${response.status} for ${init.method ?? 'GET'} ${documentName}: ${(await response.text()).slice(0, 300)}`,
        );
        // Hocuspocus runs quietly, so make load and save failures visible in the logs.
        console.error(error.message);
        throw error;
    }

    return response;
}

const server = new Server<{ userId: number }>({
    name: 'megawerk-collab',
    port: PORT,
    quiet: true,
    debounce: 2000,
    maxDebounce: 10000,

    async onAuthenticate({ token, documentName, connectionConfig }) {
        const claims = verify(token);
        if (claims.doc !== documentName) throw new Error('Token is for another document');

        connectionConfig.readOnly = !EDITING_ROLES.includes(claims.role);

        return { userId: claims.uid };
    },

    // Tell everyone in the document to refresh comments, which live in the app, not in the Yjs document.
    async onStateless({ payload, document }) {
        if (payload === COMMENTS_CHANGED) document.broadcastStateless(payload);
    },

    async onRequest({ request, response }) {
        if (request.url === '/health') {
            response.writeHead(200, { 'Content-Type': 'text/plain' });
            response.end('ok');
            // Rejecting with null tells Hocuspocus the response has been handled.
            return Promise.reject(null);
        }
    },

    async afterLoadDocument({ documentName, document }) {
        if (!stalePreviews.delete(documentName)) return;
        const preview = previewOf(documentName, document);
        if (preview) await app(documentName, { method: 'PUT', body: JSON.stringify({ preview }) }, '/preview').catch(() => undefined);
    },

    async afterUnloadDocument({ documentName }) {
        engines.get(documentName)?.destroy();
        engines.delete(documentName);
    },

    extensions: [
        new Database({
            async fetch({ documentName }) {
                const { type, state, content, preview_stale } = await (await app(documentName)).json();
                kinds.set(documentName, type);
                if (preview_stale) stalePreviews.add(documentName);

                if (state) return new Uint8Array(Buffer.from(state, 'base64'));
                if (!content) return null;

                // First collaborative session, or edited without this server since: rebuild from the JSON.
                if (type === 'spreadsheet' || type === 'presentation') {
                    const doc = new Y.Doc();
                    (type === 'spreadsheet' ? spreadsheetFromJSON : presentationFromJSON)(doc, content);
                    return Y.encodeStateAsUpdate(doc);
                }

                const doc = prosemirrorJSONToYDoc(schema, content, FIELD);
                // The page setup (File → Page setup) lives beside the text.
                if (content.page && typeof content.page === 'object') {
                    const page = setupMap(doc);
                    Object.entries(content.page).forEach(([key, value]) => page.set(key, value));
                }
                return Y.encodeStateAsUpdate(doc);
            },

            async store({ documentName, state, document, lastContext }) {
                await app(documentName, {
                    method: 'PUT',
                    body: JSON.stringify({
                        state: Buffer.from(state).toString('base64'),
                        content: {
                            spreadsheet: () => spreadsheetToJSON(document),
                            presentation: () => presentationToJSON(document),
                            document: () => {
                                const page = setupMap(document);
                                return {
                                    ...yXmlFragmentToProsemirrorJSON(document.getXmlFragment(FIELD)),
                                    ...(page.size ? { page: page.toJSON() } : {}),
                                };
                            },
                        }[kinds.get(documentName) ?? 'document'](),
                        ...(kinds.get(documentName) === 'spreadsheet' ? { preview: previewOf(documentName, document) } : {}),
                        // Credited in version history; set by onAuthenticate for whoever made the last change.
                        user_id: lastContext?.userId ?? null,
                    }),
                });
            },
        }),
    ],
});

server.listen().then(() => console.log(`Collaboration server listening on :${PORT}, saving to ${APP_URL}`));
