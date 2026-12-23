import { HttpError, requestJson } from '@/lib/drive';
import { useCallback, useEffect, useRef, useState } from 'react';

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'offline' | 'conflict';

const DEBOUNCE_MS = 800;
const RETRY_MS = 5000;

/**
 * Saves the document shortly after each change. Every save carries the version
 * it was based on; if another tab saved first the server refuses, and we stop
 * rather than overwrite (until real-time collaboration lands).
 */
/** Anything whose content can be saved: the Docs editor, or a spreadsheet's Yjs document. */
export interface SaveSource {
    getJSON: () => unknown;
    /** Its thumbnail, when only the editor can work it out (spreadsheets, whose formulas need the engine). */
    getPreview?: () => unknown;
    /** Calls back on every change; returns the unsubscribe function. */
    subscribe: (onChange: () => void) => () => void;
}

export function useAutosave(source: SaveSource | null, saveUrl: string, initialVersion: number): SaveState {
    const [state, setState] = useState<SaveState>('saved');
    const version = useRef(initialVersion);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const inFlight = useRef(false);
    const dirtyAgain = useRef(false);
    const conflicted = useRef(false);

    const save = useCallback(async () => {
        if (!source || conflicted.current) return;
        if (inFlight.current) {
            dirtyAgain.current = true;
            return;
        }

        inFlight.current = true;
        dirtyAgain.current = false;
        setState('saving');

        try {
            const result = await requestJson<{ version: number }>('PUT', saveUrl, {
                content: source.getJSON(),
                version: version.current,
                ...(source.getPreview ? { preview: source.getPreview() } : {}),
            });
            version.current = result.version;
            setState(dirtyAgain.current ? 'unsaved' : 'saved');
        } catch (error) {
            if (error instanceof HttpError && error.status === 409) {
                conflicted.current = true;
                setState('conflict');
            } else {
                setState('offline');
                timer.current = setTimeout(save, RETRY_MS);
            }
        } finally {
            inFlight.current = false;
            if (dirtyAgain.current) save();
        }
    }, [source, saveUrl]);

    useEffect(() => {
        if (!source) return;

        const onUpdate = () => {
            setState('unsaved');
            clearTimeout(timer.current);
            timer.current = setTimeout(save, DEBOUNCE_MS);
        };
        const unsubscribe = source.subscribe(onUpdate);

        return () => {
            unsubscribe();
            clearTimeout(timer.current);
        };
    }, [source, save]);

    useEffect(() => {
        if (state === 'saved') return;
        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [state]);

    return state;
}
