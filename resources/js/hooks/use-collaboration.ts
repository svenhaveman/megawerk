import { postJson } from '@/lib/drive';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { useEffect, useState } from 'react';

export type SyncState = 'connecting' | 'saving' | 'saved' | 'offline';

export interface Collaborator {
    clientId: number;
    id: number;
    name: string;
    color: string;
}

/**
 * Connects a document to the collaboration server. Returns null for the provider when
 * no server is configured; the editor then saves over HTTP instead.
 */
export function useCollaboration(url: string | null, documentId: string, tokenUrl: string) {
    const [provider] = useState(() =>
        url
            ? new HocuspocusProvider({
                  url,
                  name: documentId,
                  // A fresh token on every (re)connect, so access changes apply within minutes.
                  token: async () => (await postJson<{ token: string }>(tokenUrl)).token,
              })
            : null,
    );
    const [state, setState] = useState<SyncState>('connecting');
    const [people, setPeople] = useState<Collaborator[]>([]);

    useEffect(() => {
        if (!provider) return;

        const updateState = () => {
            const connected = provider.configuration.websocketProvider.status === 'connected';
            setState(
                !connected ? (provider.isSynced ? 'offline' : 'connecting') : !provider.isSynced || provider.hasUnsyncedChanges ? 'saving' : 'saved',
            );
        };
        const updatePeople = () => {
            const awareness = provider.awareness!;
            const others = [...awareness.getStates().entries()]
                .filter(([clientId, state]) => clientId !== awareness.clientID && state.user)
                .map(([clientId, state]) => ({ clientId, ...state.user }) as Collaborator);
            // One avatar per person, even with several tabs open.
            setPeople(others.filter((person, index) => others.findIndex((other) => other.id === person.id) === index));
        };

        const events = { status: updateState, synced: updateState, unsyncedChanges: updateState, awarenessChange: updatePeople };
        Object.entries(events).forEach(([event, handler]) => provider.on(event, handler));
        updateState();

        return () => {
            Object.entries(events).forEach(([event, handler]) => provider.off(event, handler));
            provider.destroy();
        };
    }, [provider]);

    return { provider, state, people };
}
