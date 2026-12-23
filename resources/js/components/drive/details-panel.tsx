import { ActivityList } from '@/components/drive/activity-list';
import { ItemIcon } from '@/components/drive/item-icon';
import { Button } from '@/components/ui/button';
import { formatBytes, kindOf, requestJson, type DriveItem } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { Link } from '@inertiajs/react';
import { History, Info, UserPlus, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

interface Details {
    id: string;
    name: string;
    type: DriveItem['type'];
    mime_type: string | null;
    size: number;
    link_role: string | null;
    created_at: string;
    updated_at: string;
    owner: { name: string; email: string };
    location: string;
    location_id: string | null;
    uploaded_by: string | null;
    people: number;
    versions: number;
    contents: { items: number; size: number } | null;
    role: string | null;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The details panel on the right: what the selected item is, where, whose, and who has access; and what happened to it. */
export function DetailsPanel({
    item,
    count,
    folder,
    onShare,
    onVersions,
    onClose,
}: {
    item: DriveItem | null;
    count: number;
    /** The folder being looked at, whose activity shows when nothing is selected. */
    folder: { id: string; name: string } | null;
    onShare: (item: DriveItem) => void;
    onVersions: (item: DriveItem) => void;
    onClose: () => void;
}) {
    const [details, setDetails] = useState<Details | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [tab, setTab] = useState<'details' | 'activity'>('details');

    useEffect(() => {
        setDetails(null);
        setError(null);
        if (item) requestJson<Details>('GET', route('drive.items.details', item.id)).then(setDetails, (e) => setError((e as Error).message));
    }, [item, item?.updated_at]);

    const row = (label: string, value: ReactNode) => (
        <div>
            <dt className="text-muted-foreground text-xs">{label}</dt>
            <dd className="mt-0.5 text-sm break-words">{value}</dd>
        </div>
    );

    return (
        <aside className="bg-background flex w-full shrink-0 flex-col rounded-xl border md:w-80" aria-label="Details">
            <div className="flex items-center gap-2 border-b px-4 py-3">
                {item ? <ItemIcon item={item} /> : <Info className="text-muted-foreground size-5" />}
                <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">
                    {item ? item.name : count > 1 ? `${count} items selected` : (folder?.name ?? 'My Drive')}
                </h2>
                <Button variant="ghost" size="icon" className="size-7" onClick={onClose} aria-label="Close details">
                    <X />
                </Button>
            </div>
            <div className="flex border-b px-2" role="tablist">
                {(['details', 'activity'] as const).map((each) => (
                    <button
                        key={each}
                        type="button"
                        role="tab"
                        aria-selected={tab === each}
                        onClick={() => setTab(each)}
                        className={cn(
                            '-mb-px border-b-2 px-3 py-2 text-sm capitalize',
                            tab === each ? 'border-primary text-primary font-medium' : 'text-muted-foreground border-transparent',
                        )}
                    >
                        {each}
                    </button>
                ))}
            </div>
            <div className="flex-1 overflow-y-auto p-4">
                {tab === 'activity' &&
                    (count > 1 ? (
                        <p className="text-muted-foreground text-sm">Select one item to see its activity.</p>
                    ) : (
                        <ActivityList itemId={item?.id ?? folder?.id ?? null} version={item?.updated_at} />
                    ))}
                {tab === 'details' && !item && (
                    <p className="text-muted-foreground text-sm">
                        {count > 1 ? 'Select one item to see its details.' : 'Select a file or folder to see its details.'}
                    </p>
                )}
                {tab === 'details' && error && <p className="text-sm text-red-600">{error}</p>}
                {tab === 'details' && item && details && (
                    <div className="space-y-5">
                        {/^image\/(png|jpeg|gif|webp)$/.test(details.mime_type ?? '') && (
                            <img
                                src={route('drive.items.download', { item: details.id, inline: 1 })}
                                alt=""
                                className="max-h-48 w-full rounded-lg object-contain"
                            />
                        )}
                        <section className="space-y-2">
                            <h3 className="text-sm font-medium">Who has access</h3>
                            <p className="text-muted-foreground text-sm">
                                {details.people === 0 && !details.link_role
                                    ? 'Private to the owner'
                                    : [
                                          details.people > 0 && `Shared with ${details.people} ${details.people === 1 ? 'person' : 'people'}`,
                                          details.link_role && 'anyone in the organization with the link',
                                      ]
                                          .filter(Boolean)
                                          .join(', ')}
                            </p>
                            <Button variant="outline" size="sm" onClick={() => onShare(item)}>
                                <UserPlus /> Manage access
                            </Button>
                        </section>
                        <dl className="space-y-3">
                            {row('Type', kindOf(details))}
                            {details.type !== 'folder' && row('Size', formatBytes(details.size))}
                            {details.contents &&
                                row(
                                    'Contents',
                                    `${details.contents.items} ${details.contents.items === 1 ? 'item' : 'items'} · ${formatBytes(details.contents.size)}`,
                                )}
                            {row(
                                'Location',
                                details.location_id ? (
                                    <Link className="text-primary hover:underline" href={route('drive.folder', details.location_id)}>
                                        {details.location}
                                    </Link>
                                ) : (
                                    details.location
                                ),
                            )}
                            {row('Owner', `${details.owner.name} (${details.owner.email})`)}
                            {row('Modified', when(details.updated_at))}
                            {row('Created', when(details.created_at))}
                            {details.uploaded_by && row('Uploaded by', details.uploaded_by)}
                        </dl>
                        {details.type === 'file' && (
                            <Button variant="outline" size="sm" onClick={() => onVersions(item)}>
                                <History /> Manage versions{details.versions ? ` (${details.versions + 1})` : ''}
                            </Button>
                        )}
                    </div>
                )}
            </div>
        </aside>
    );
}
