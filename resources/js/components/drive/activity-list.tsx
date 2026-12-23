import { ItemIcon } from '@/components/drive/item-icon';
import { Button } from '@/components/ui/button';
import { type DriveItem, requestJson } from '@/lib/drive';
import { useEffect, useState } from 'react';

export interface Activity {
    id: string;
    action: string;
    details: Record<string, string | boolean | null> | null;
    created_at: string;
    actor: string | null;
    item: Pick<DriveItem, 'id' | 'name' | 'type' | 'mime_type'>;
}

const ROLES: Record<string, string> = { viewer: 'viewer', commenter: 'commenter', editor: 'editor' };

/** "renamed Plan to Plan 2026", "shared Budget with Ada as editor", … */
export function describe(activity: Activity): { verb: string; extra?: string } {
    const details = activity.details ?? {};
    const role = ROLES[String(details.role)] ?? String(details.role ?? '');
    switch (activity.action) {
        case 'created':
            return { verb: 'created' };
        case 'uploaded':
            return { verb: 'uploaded' };
        case 'edited':
            return { verb: 'edited' };
        case 'renamed':
            return { verb: 'renamed', extra: `from “${details.from}”` };
        case 'moved':
            return {
                verb: 'moved',
                extra: `from ${details.from ? `“${details.from}”` : 'My Drive'} to ${details.to ? `“${details.to}”` : 'My Drive'}`,
            };
        case 'trashed':
            return { verb: 'moved to the trash' };
        case 'restored':
            return { verb: 'restored from the trash' };
        case 'shared':
            return { verb: 'shared', extra: `with ${details.name} as ${role}` };
        case 'role':
            return { verb: 'changed access to', extra: `${details.name} is now ${role}` };
        case 'unshared':
            return { verb: 'removed access to', extra: `for ${details.name}` };
        case 'left':
            return { verb: 'removed their own access to' };
        case 'link':
            return details.role
                ? { verb: 'shared', extra: `with anyone in the organization with the link as ${role}` }
                : { verb: 'turned off the organization link for' };
        case 'public_link':
            return details.on ? { verb: 'shared', extra: 'with anyone who has the link' } : { verb: 'stopped sharing publicly' };
        case 'new_version':
            return { verb: 'uploaded a new version of' };
        case 'version_restored':
            return { verb: 'restored an earlier version of' };
        default:
            return { verb: activity.action };
    }
}

const dayOf = (iso: string) => {
    const date = new Date(iso);
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return 'Today';
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'long',
        year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
    });
};

/** The activity tab: what happened to an item (or everything in a folder, or all of your Drive), newest first, by day. */
export function ActivityList({ itemId, version }: { itemId: string | null; version?: string }) {
    const [activities, setActivities] = useState<Activity[] | null>(null);
    const [more, setMore] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = (before?: string) =>
        requestJson<{ activities: Activity[]; more: boolean }>('GET', route('drive.activity', { item: itemId ?? undefined, before })).then(
            (page) => {
                setActivities((current) => (before ? [...(current ?? []), ...page.activities] : page.activities));
                setMore(page.more);
            },
            (reason) => setError((reason as Error).message),
        );

    useEffect(() => {
        setActivities(null);
        setError(null);
        load();
    }, [itemId, version]); // eslint-disable-line react-hooks/exhaustive-deps

    if (error) return <p className="text-sm text-red-600">{error}</p>;
    if (!activities) return <p className="text-muted-foreground text-sm">Loading…</p>;
    if (activities.length === 0) return <p className="text-muted-foreground text-sm">No activity yet.</p>;

    return (
        <ol className="space-y-4" aria-label="Activity">
            {activities.map((activity, index) => {
                const day = dayOf(activity.created_at);
                const { verb, extra } = describe(activity);
                return (
                    <li key={activity.id}>
                        {(index === 0 || dayOf(activities[index - 1].created_at) !== day) && (
                            <h3 className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">{day}</h3>
                        )}
                        <p className="text-sm">
                            <span className="font-medium">{activity.actor ?? 'Someone'}</span> {verb}
                        </p>
                        <p className="mt-1 flex items-center gap-2 text-sm">
                            <ItemIcon item={activity.item} className="size-4" />
                            <span className="min-w-0 truncate">{activity.item.name}</span>
                        </p>
                        {extra && <p className="text-muted-foreground mt-0.5 text-xs">{extra}</p>}
                        <p className="text-muted-foreground mt-0.5 text-xs">
                            {new Date(activity.created_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                        </p>
                    </li>
                );
            })}
            {more && (
                <li>
                    <Button variant="outline" size="sm" onClick={() => load(activities.at(-1)?.id)}>
                        Show more
                    </Button>
                </li>
            )}
        </ol>
    );
}
