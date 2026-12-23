import { ItemIcon } from '@/components/drive/item-icon';
import { Button } from '@/components/ui/button';
import AppLayout from '@/layouts/app-layout';
import { type DriveItem } from '@/lib/drive';
import { type SharedData } from '@/types';
import { Head, router, usePage } from '@inertiajs/react';
import { useState } from 'react';

interface Props {
    request: {
        id: string;
        role: string;
        message: string | null;
        status: 'pending' | 'granted' | 'declined';
        created_at: string;
        requester: { name: string; email: string };
        item: Pick<DriveItem, 'id' | 'name' | 'type' | 'mime_type'> & { url: string };
        /** What they can do now, if anything. */
        current: string | null;
    };
}

const ROLE_NAMES: Record<string, string> = { viewer: 'Viewer', commenter: 'Commenter', editor: 'Editor' };

/** A share request: who asks for what, with Share and Decline. */
export default function AccessRequest({ request }: Props) {
    const { notice } = usePage<SharedData>().props;
    const [role, setRole] = useState(request.role);
    const respond = (action: 'share' | 'decline') =>
        router.post(route('drive.access-requests.respond', request.id), { action, role }, { preserveScroll: true });

    return (
        <AppLayout app="drive">
            <Head title="Share request" />
            <main className="flex flex-1 items-start justify-center px-4 py-12">
                <div className="bg-background w-full max-w-lg space-y-5 rounded-2xl border p-8 shadow-sm">
                    <h1 className="text-xl font-normal">Share request</h1>
                    <p className="text-sm">
                        <span className="font-medium">{request.requester.name}</span> ({request.requester.email}) is asking for{' '}
                        {ROLE_NAMES[request.role]?.toLowerCase() ?? request.role} access to
                    </p>
                    <a href={request.item.url} className="hover:bg-muted flex items-center gap-3 rounded-lg border px-3 py-2 text-sm">
                        <ItemIcon item={request.item} /> <span className="truncate">{request.item.name}</span>
                    </a>
                    {request.message && (
                        <blockquote className="bg-muted rounded-lg px-4 py-3 text-sm whitespace-pre-wrap">{request.message}</blockquote>
                    )}
                    {notice && (
                        <p className="text-sm font-medium" role="status">
                            {notice}
                        </p>
                    )}
                    {request.status === 'pending' ? (
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                aria-label="Role"
                                className="border-input h-9 rounded-md border bg-transparent px-2 text-sm"
                                value={role}
                                onChange={(event) => setRole(event.target.value)}
                            >
                                {Object.entries(ROLE_NAMES).map(([value, name]) => (
                                    <option key={value} value={value}>
                                        {name}
                                    </option>
                                ))}
                            </select>
                            <Button onClick={() => respond('share')}>Share</Button>
                            <Button variant="ghost" onClick={() => respond('decline')}>
                                Decline
                            </Button>
                        </div>
                    ) : (
                        !notice && (
                            <p className="text-muted-foreground text-sm">
                                {request.status === 'granted'
                                    ? `Shared${request.current ? ` (${ROLE_NAMES[request.current] ?? request.current})` : ''}.`
                                    : 'This request was declined.'}
                            </p>
                        )
                    )}
                </div>
            </main>
        </AppLayout>
    );
}
