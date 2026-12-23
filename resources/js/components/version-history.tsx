import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { colorFor } from '@/lib/colors';
import { requestJson } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { router } from '@inertiajs/react';
import { ArrowLeft, MoreVertical } from 'lucide-react';
import { FormEvent, type ReactNode, useEffect, useMemo, useState } from 'react';

/**
 * The version history screen shared by Docs and Sheets: versions grouped by
 * day on the right, a read-only preview (with changes) on the left, and
 * restore, name and copy. Each app supplies how to preview and apply content.
 */
type App = 'docs' | 'sheets' | 'slides';

interface Version {
    id: string;
    name: string | null;
    saved_at: string;
    current: boolean;
    editors: { id: number; name: string }[];
}

const dayLabel = (iso: string) => {
    const date = new Date(iso);
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    return date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'long',
        year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    });
};

const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

const versionLabel = (version: Version) => version.name ?? `${dayLabel(version.saved_at)}, ${timeLabel(version.saved_at)}`;

interface Props<C> {
    app: App;
    documentId: string;
    /** "document" or "spreadsheet", for messages. */
    noun: string;
    currentContent: () => C;
    /** Load old content into the live editor, so it syncs to everyone. */
    applyContent: (content: C) => void;
    /** One version, optionally with changes since the version before it. */
    renderPreview: (content: C, previous: C | null) => ReactNode;
    /** Docs preview as a scrolling page; Sheets fill the space with a grid. */
    layout: 'page' | 'fill';
    onClose: () => void;
    onRestored: (label: string) => void;
}

export function VersionHistory<C>({ app, documentId, noun, currentContent, applyContent, renderPreview, layout, onClose, onRestored }: Props<C>) {
    const [versions, setVersions] = useState<Version[] | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const [snapshot, setSnapshot] = useState<{ id: string; content: C; previous: C | null } | null>(null);
    const [showChanges, setShowChanges] = useState(true);
    const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const fail = (e: unknown) => setError((e as Error).message);

    useEffect(() => {
        requestJson<{ versions: Version[] }>('GET', route(`${app}.versions.index`, documentId)).then(({ versions }) => {
            setVersions(versions);
            setSelected((current) => current ?? versions[0]?.id ?? null);
        }, fail);
    }, [app, documentId]);

    useEffect(() => {
        if (!selected) return;
        requestJson<{ content: C; previous: C | null }>('GET', route(`${app}.versions.show`, [documentId, selected])).then(
            (data) => setSnapshot({ id: selected, ...data }),
            fail,
        );
    }, [app, documentId, selected]);

    useEffect(() => {
        const close = (event: KeyboardEvent) => event.key === 'Escape' && !renaming && onClose();
        window.addEventListener('keydown', close);
        return () => window.removeEventListener('keydown', close);
    }, [onClose, renaming]);

    const groups = useMemo(() => {
        const byDay = new Map<string, Version[]>();
        for (const version of versions ?? []) byDay.set(dayLabel(version.saved_at), [...(byDay.get(dayLabel(version.saved_at)) ?? []), version]);
        return [...byDay.entries()];
    }, [versions]);

    const current = versions?.find((version) => version.id === selected) ?? null;

    const rename = async (event: FormEvent) => {
        event.preventDefault();
        if (!renaming) return;
        try {
            const result = await requestJson<{ versions: Version[] }>('PATCH', route(`${app}.versions.update`, [documentId, renaming.id]), {
                name: renaming.name.trim() || null,
            });
            setVersions(result.versions);
            setRenaming(null);
        } catch (e) {
            fail(e);
        }
    };

    const restore = async (version: Version) => {
        if (!snapshot || snapshot.id !== version.id) return;
        if (!confirm(`Restore the version from ${versionLabel(version)}? The current ${noun} is saved as a version first, so nothing is lost.`))
            return;
        setBusy(true);
        try {
            // Keep today's state reachable, then load the old content into the live editor so it syncs to everyone.
            await requestJson('POST', route(`${app}.versions.store`, documentId), { content: currentContent() });
            applyContent(snapshot.content);
            onRestored(versionLabel(version));
        } catch (e) {
            fail(e);
            setBusy(false);
        }
    };

    const copy = async (version: Version) => {
        try {
            const { url } = await requestJson<{ url: string }>('POST', route(`${app}.versions.copy`, [documentId, version.id]));
            router.visit(url);
        } catch (e) {
            fail(e);
        }
    };

    return (
        <div className="bg-shell fixed inset-0 z-40 flex flex-col" role="dialog" aria-label="Version history">
            <header className="bg-background flex h-16 shrink-0 items-center gap-3 border-b px-4">
                <Button variant="ghost" size="icon" className="rounded-full" onClick={onClose} aria-label={`Back to the ${noun}`}>
                    <ArrowLeft />
                </Button>
                <h1 className="min-w-0 flex-1 truncate text-lg">{current ? versionLabel(current) : 'Version history'}</h1>
                {current && !current.current && (
                    <Button className="rounded-full" disabled={busy || snapshot?.id !== current.id} onClick={() => restore(current)}>
                        Restore this version
                    </Button>
                )}
            </header>

            <div className="flex min-h-0 flex-1">
                <main className={cn('min-w-0 flex-1', layout === 'page' ? 'overflow-auto pb-16' : 'flex flex-col')}>
                    {snapshot && snapshot.id === selected ? (
                        renderPreview(snapshot.content, showChanges ? snapshot.previous : null)
                    ) : (
                        <p className="text-muted-foreground py-24 text-center text-sm">{error ?? (versions?.length === 0 ? '' : 'Loading…')}</p>
                    )}
                </main>

                <aside className="bg-background flex w-80 shrink-0 flex-col border-l">
                    <div className="border-b px-4 py-3">
                        <h2 className="font-medium">Version history</h2>
                        <label className="text-muted-foreground mt-2 flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={showChanges} onChange={(event) => setShowChanges(event.target.checked)} />
                            Show changes
                        </label>
                        {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
                    </div>
                    <div className="flex-1 overflow-y-auto py-2">
                        {versions?.length === 0 && (
                            <p className="text-muted-foreground px-4 py-6 text-sm">Versions appear here once the {noun} has been edited.</p>
                        )}
                        {groups.map(([day, items]) => (
                            <section key={day}>
                                <h3 className="text-muted-foreground px-4 pt-3 pb-1 text-xs font-medium tracking-wide uppercase">{day}</h3>
                                <ul>
                                    {items.map((version) => (
                                        <li key={version.id}>
                                            <div
                                                role="button"
                                                tabIndex={0}
                                                aria-current={version.id === selected}
                                                onClick={() => setSelected(version.id)}
                                                onKeyDown={(event) => event.key === 'Enter' && setSelected(version.id)}
                                                className={cn(
                                                    'group flex cursor-pointer items-start gap-2 px-4 py-2.5',
                                                    version.id === selected ? 'dark:bg-primary/20 bg-[hsl(216,80%,93%)]' : 'hover:bg-muted',
                                                )}
                                            >
                                                <div className="min-w-0 flex-1">
                                                    {renaming?.id === version.id ? (
                                                        <form onSubmit={rename} onClick={(event) => event.stopPropagation()}>
                                                            <Input
                                                                autoFocus
                                                                value={renaming.name}
                                                                placeholder="Name this version"
                                                                onChange={(event) => setRenaming({ ...renaming, name: event.target.value })}
                                                                onBlur={rename}
                                                                onKeyDown={(event) => event.key === 'Escape' && setRenaming(null)}
                                                                className="h-8"
                                                            />
                                                        </form>
                                                    ) : (
                                                        <p className="truncate text-sm font-medium">{version.name ?? timeLabel(version.saved_at)}</p>
                                                    )}
                                                    {version.name && <p className="text-muted-foreground text-xs">{timeLabel(version.saved_at)}</p>}
                                                    {version.current && <p className="text-muted-foreground text-xs italic">Current version</p>}
                                                    <ul className="mt-1 space-y-0.5">
                                                        {version.editors.map((editor) => (
                                                            <li key={editor.id} className="text-muted-foreground flex items-center gap-1.5 text-xs">
                                                                <span className="size-2 rounded-full" style={{ background: colorFor(editor.id) }} />
                                                                {editor.name}
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger
                                                        className="text-muted-foreground hover:bg-background rounded-full p-1 opacity-0 group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100"
                                                        aria-label={`Actions for ${versionLabel(version)}`}
                                                        onClick={(event) => event.stopPropagation()}
                                                    >
                                                        <MoreVertical className="size-4" />
                                                    </DropdownMenuTrigger>
                                                    <DropdownMenuContent align="end">
                                                        <DropdownMenuItem onSelect={() => setRenaming({ id: version.id, name: version.name ?? '' })}>
                                                            {version.name ? 'Rename version' : 'Name this version'}
                                                        </DropdownMenuItem>
                                                        {!version.current && (
                                                            <DropdownMenuItem
                                                                disabled={snapshot?.id !== version.id}
                                                                onSelect={() => restore(version)}
                                                            >
                                                                Restore this version
                                                            </DropdownMenuItem>
                                                        )}
                                                        <DropdownMenuItem onSelect={() => copy(version)}>Make a copy</DropdownMenuItem>
                                                    </DropdownMenuContent>
                                                </DropdownMenu>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ))}
                    </div>
                </aside>
            </div>
        </div>
    );
}

/** File → Version history → Name current version. */
export function NameVersionDialog({
    app,
    open,
    documentId,
    currentContent,
    onClose,
}: {
    app: App;
    open: boolean;
    documentId: string;
    currentContent: () => unknown;
    onClose: () => void;
}) {
    const [name, setName] = useState('');
    const [error, setError] = useState<string | null>(null);

    const save = async (event: FormEvent) => {
        event.preventDefault();
        try {
            await requestJson('POST', route(`${app}.versions.store`, documentId), { content: currentContent(), name: name.trim() });
            setName('');
            onClose();
        } catch (e) {
            setError((e as Error).message);
        }
    };

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-sm" aria-describedby={undefined}>
                <form onSubmit={save} className="grid gap-4">
                    <DialogHeader>
                        <DialogTitle>Name current version</DialogTitle>
                    </DialogHeader>
                    <Input
                        autoFocus
                        required
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="e.g. Sent to client"
                        maxLength={200}
                    />
                    {error && <p className="text-sm text-red-600">{error}</p>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button disabled={!name.trim()}>Save</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
