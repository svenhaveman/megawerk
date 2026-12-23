import { DEFAULT_SETUP, isDefault, type PageSetup, readSetup, setupMap } from '@/lib/docs/page-setup';
import { useCallback, useEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';

/**
 * The document's page setup. Shared documents keep it in the Yjs document, so a change shows for
 * everyone at once and the collaboration server saves it; otherwise it's saved with the content.
 */
export function usePageSetup(document: Y.Doc | null, stored: unknown) {
    const [setup, setSetup] = useState(() => readSetup(stored));
    const current = useRef(setup);
    const listeners = useRef(new Set<() => void>());

    useEffect(() => {
        if (!document) return;
        const map = setupMap(document);
        const read = () => {
            if (map.size === 0) return;
            const next = readSetup(map.toJSON());
            current.current = next;
            setSetup(next);
        };
        read();
        map.observe(read);
        return () => map.unobserve(read);
    }, [document]);

    const change = useCallback(
        (next: PageSetup) => {
            current.current = next;
            setSetup(next);
            if (document) {
                const map = setupMap(document);
                document.transact(() => (Object.keys(DEFAULT_SETUP) as (keyof PageSetup)[]).forEach((key) => map.set(key, next[key])));
            }
            listeners.current.forEach((listener) => listener());
        },
        [document],
    );

    /** For saving without the collaboration server: the setup to store beside the content (none when it's the default). */
    const forContent = useCallback(() => (isDefault(current.current) ? {} : { page: current.current }), []);
    const subscribe = useCallback((listener: () => void) => {
        listeners.current.add(listener);
        return () => void listeners.current.delete(listener);
    }, []);

    return { setup, change, forContent, subscribe };
}
