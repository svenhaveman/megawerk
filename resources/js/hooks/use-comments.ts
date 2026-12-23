import { type Anchor } from '@/lib/docs/comments';
import { requestJson } from '@/lib/drive';
import { type HocuspocusProvider } from '@hocuspocus/provider';
import { useCallback, useEffect, useState } from 'react';

export const COMMENTS_CHANGED = 'comments-changed';

export interface CommentData {
    id: string;
    body: string;
    author: { id: number; name: string };
    mine: boolean;
    created_at: string;
    edited: boolean;
}

/** A thread's anchor: quoted text in Docs, a cell in Sheets. */
export interface Thread<A = Anchor> extends CommentData {
    anchor: A;
    resolved: boolean;
    replies: CommentData[];
}

export interface Person {
    id: number;
    name: string;
    email: string;
}

interface CommentsResponse<A> {
    threads: Thread<A>[];
    mentionable: Person[];
    canDeleteAny: boolean;
}

export interface Draft {
    body: string;
    mentions: number[];
}

/** Loads a document's or spreadsheet's comments and keeps them fresh as others comment. */
export function useComments<A = Anchor>(
    app: 'docs' | 'sheets' | 'slides',
    documentId: string,
    enabled: boolean,
    provider: HocuspocusProvider | null,
) {
    const [data, setData] = useState<CommentsResponse<A>>({ threads: [], mentionable: [], canDeleteAny: false });
    const [error, setError] = useState<string | null>(null);

    const reload = useCallback(() => {
        if (enabled) requestJson<CommentsResponse<A>>('GET', route(`${app}.comments.index`, documentId)).then(setData, (e) => setError(e.message));
    }, [app, documentId, enabled]);

    useEffect(() => {
        reload();
        window.addEventListener('focus', reload);
        const onStateless = ({ payload }: { payload: string }) => payload === COMMENTS_CHANGED && reload();
        provider?.on('stateless', onStateless);

        return () => {
            window.removeEventListener('focus', reload);
            provider?.off('stateless', onStateless);
        };
    }, [reload, provider]);

    const mutate = useCallback(
        async (method: 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown) => {
            setError(null);
            try {
                setData(await requestJson<CommentsResponse<A>>(method, url, body));
                provider?.sendStateless(COMMENTS_CHANGED);
                return true;
            } catch (e) {
                setError((e as Error).message);
                return false;
            }
        },
        [provider],
    );

    const url = (name: string, comment?: string): string => route(`${app}.${name}`, comment ? [documentId, comment] : documentId).toString();

    return {
        ...data,
        error,
        start: (draft: Draft, anchor: A) => mutate('POST', url('comments.store'), { ...draft, anchor }),
        reply: (thread: string, draft: Draft) => mutate('POST', url('comments.reply', thread), draft),
        edit: (comment: string, body: string) => mutate('PATCH', url('comments.update', comment), { body }),
        remove: (comment: string) => mutate('DELETE', url('comments.destroy', comment)),
        resolve: (thread: string) => mutate('POST', url('comments.resolve', thread)),
        reopen: (thread: string) => mutate('POST', url('comments.reopen', thread)),
    };
}
