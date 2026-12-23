import HeadingSmall from '@/components/heading-small';
import { Button } from '@/components/ui/button';
import AppLayout from '@/layouts/app-layout';
import SettingsLayout from '@/layouts/settings/layout';
import { type SharedData } from '@/types';
import { Head, router, usePage } from '@inertiajs/react';
import { Bot, Check, Copy } from 'lucide-react';
import { useState } from 'react';

interface ConnectedApp {
    id: number;
    name: string | null;
    site: string | null;
    organization: string | null;
    /** Why it doesn't work right now (the plan, the admin's switch, membership); null while it does. */
    paused: string | null;
    connected_at: string;
    last_used_at: string | null;
}

/** Settings → Connected apps: AI assistants (MCP) that can search and read your documents, and disconnecting them. */
export default function ConnectedApps({ apps, serverUrl, available }: { apps: ConnectedApp[]; serverUrl: string; available: string | null }) {
    const { notice } = usePage<SharedData>().props;
    const [copied, setCopied] = useState(false);

    return (
        <AppLayout>
            <Head title="Connected apps" />
            <SettingsLayout>
                <div className="space-y-6">
                    <HeadingSmall
                        title="Connected apps"
                        description="AI assistants such as Claude that can search and read the documents, spreadsheets, presentations and files you can open. They can't change or share anything."
                    />
                    {notice && (
                        <p className="text-sm font-medium" role="status">
                            {notice}
                        </p>
                    )}
                    <div className="space-y-2 rounded-xl border p-4 text-sm">
                        <p>
                            To connect one, add a custom connector (or MCP server) in the assistant with this address, then sign in to MegaWerk when
                            it asks:
                        </p>
                        <p className="flex items-center gap-1 font-mono">
                            {serverUrl}
                            <button
                                type="button"
                                aria-label="Copy the address"
                                title="Copy"
                                className="text-muted-foreground hover:text-foreground rounded p-1"
                                onClick={() => void navigator.clipboard.writeText(serverUrl).then(() => setCopied(true))}
                            >
                                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                            </button>
                        </p>
                        {available && <p className="text-muted-foreground">{available}</p>}
                        <a href={route('help.show', 'ai-assistants')} className="text-primary inline-block hover:underline">
                            How to connect Claude and other assistants
                        </a>
                    </div>
                    <ul className="space-y-2">
                        {apps.length === 0 && <li className="text-muted-foreground text-sm">No apps connected.</li>}
                        {apps.map((app) => (
                            <li key={app.id} className="flex items-center gap-3 rounded-lg border px-3 py-2 text-sm">
                                <Bot className="text-muted-foreground size-4 shrink-0" />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate">
                                        {app.name}
                                        {app.site && <span className="text-muted-foreground"> · {app.site}</span>}
                                    </span>
                                    <span className="text-muted-foreground block text-xs">
                                        For {app.organization} · connected {new Date(app.connected_at).toLocaleDateString()} ·{' '}
                                        {app.last_used_at ? `last used ${new Date(app.last_used_at).toLocaleString()}` : 'not used yet'}
                                    </span>
                                    {app.paused && (
                                        <span className="block text-xs text-amber-700 dark:text-amber-300">Not working now: {app.paused}</span>
                                    )}
                                </span>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                        confirm(`Disconnect ${app.name}? It can't read your MegaWerk any more until you connect it again.`) &&
                                        router.delete(route('connected-apps.destroy', app.id), { preserveScroll: true })
                                    }
                                >
                                    Disconnect
                                </Button>
                            </li>
                        ))}
                    </ul>
                </div>
            </SettingsLayout>
        </AppLayout>
    );
}
