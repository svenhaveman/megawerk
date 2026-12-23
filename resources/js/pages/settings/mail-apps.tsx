import HeadingSmall from '@/components/heading-small';
import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AppLayout from '@/layouts/app-layout';
import SettingsLayout from '@/layouts/settings/layout';
import { Head, router, useForm } from '@inertiajs/react';
import { Check, Copy, KeyRound, Trash2 } from 'lucide-react';
import { type FormEventHandler, useState } from 'react';

interface Server {
    host: string;
    port: number;
}

interface Props {
    address: string | null;
    aliases: string[];
    servers: { imap: Server; smtp: Server } | null;
    passwords: { id: string; name: string; last_used_at: string | null; created_at: string }[];
    created: { name: string; password: string } | null;
    outsideHeld: boolean;
}

function Copyable({ value, label }: { value: string; label: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <span className="flex items-center gap-1 font-mono text-sm">
            {value}
            <button
                type="button"
                aria-label={`Copy ${label}`}
                title="Copy"
                className="text-muted-foreground hover:text-foreground rounded p-1"
                onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true))}
            >
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            </button>
        </span>
    );
}

/** Settings → Mail apps: how Apple Mail, Outlook, Thunderbird or a phone connect, and their app passwords. */
export default function MailApps({ address, aliases, servers, passwords, created, outsideHeld }: Props) {
    const form = useForm({ name: '' });
    const create: FormEventHandler = (event) => {
        event.preventDefault();
        form.post(route('mail-apps.store'), { preserveScroll: true, onSuccess: () => form.reset() });
    };

    return (
        <AppLayout>
            <Head title="Mail apps" />
            <SettingsLayout>
                <div className="space-y-6">
                    <HeadingSmall
                        title="Mail apps"
                        description="Use MegaWerk Mail in Apple Mail, Outlook, Thunderbird or your phone’s mail app. Each app signs in with its own app password."
                    />
                    {!address ? (
                        <p className="text-muted-foreground text-sm">Join or create an organization to get a mailbox first.</p>
                    ) : !servers ? (
                        <p className="text-muted-foreground text-sm">Mail apps aren’t switched on for this MegaWerk yet. Ask whoever runs it.</p>
                    ) : (
                        <dl className="grid gap-x-6 gap-y-2 rounded-xl border p-4 text-sm sm:grid-cols-[10rem_1fr]">
                            <dt className="text-muted-foreground">User name</dt>
                            <dd>
                                <Copyable value={address} label="user name" />
                                {aliases.length > 0 && <span className="text-muted-foreground text-xs">Also reaches you: {aliases.join(', ')}</span>}
                            </dd>
                            <dt className="text-muted-foreground">Incoming mail (IMAP)</dt>
                            <dd className="flex flex-wrap items-center gap-x-3">
                                <Copyable value={servers.imap.host} label="IMAP server" />
                                <span>port {servers.imap.port}, SSL/TLS</span>
                            </dd>
                            <dt className="text-muted-foreground">Outgoing mail (SMTP)</dt>
                            <dd className="flex flex-wrap items-center gap-x-3">
                                <Copyable value={servers.smtp.host} label="SMTP server" />
                                <span>port {servers.smtp.port}, SSL/TLS, sign in with the same user name and app password</span>
                            </dd>
                        </dl>
                    )}
                    {address && servers && outsideHeld && (
                        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950" role="note">
                            In the demo, mail sent from an app to people who aren’t on it is kept in Sent but not delivered, just as in the webmail.
                        </p>
                    )}
                </div>

                {address && (
                    <div className="space-y-6">
                        <HeadingSmall
                            title="App passwords"
                            description="Make one per app, so you can sign one out without the others. Your account password doesn’t work in mail apps."
                        />
                        {created && (
                            <div className="rounded-xl border border-green-600/40 bg-green-50 p-4 text-sm dark:bg-green-950" role="status">
                                <p className="mb-2">
                                    The app password for <b>{created.name}</b>. Type it into the app now: it isn’t shown again.
                                </p>
                                <Copyable value={created.password} label="app password" />
                            </div>
                        )}
                        <form onSubmit={create} className="flex items-end gap-3">
                            <div className="grid flex-1 gap-2">
                                <Label htmlFor="app-name">App name</Label>
                                <Input
                                    id="app-name"
                                    placeholder="e.g. iPhone Mail"
                                    value={form.data.name}
                                    maxLength={100}
                                    onChange={(event) => form.setData('name', event.target.value)}
                                />
                                <InputError message={form.errors.name} />
                            </div>
                            <Button disabled={form.processing || !form.data.name.trim()}>Create app password</Button>
                        </form>
                        <ul className="space-y-2">
                            {passwords.length === 0 && <li className="text-muted-foreground text-sm">No app passwords yet.</li>}
                            {passwords.map((password) => (
                                <li key={password.id} className="flex items-center gap-3 rounded-lg border px-3 py-2 text-sm">
                                    <KeyRound className="text-muted-foreground size-4 shrink-0" />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate">{password.name}</span>
                                        <span className="text-muted-foreground block text-xs">
                                            Made {new Date(password.created_at).toLocaleDateString()} ·{' '}
                                            {password.last_used_at ? `last used ${new Date(password.last_used_at).toLocaleString()}` : 'not used yet'}
                                        </span>
                                    </span>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        aria-label={`Revoke ${password.name}`}
                                        title="Revoke"
                                        onClick={() =>
                                            confirm(`Revoke the app password for ${password.name}? That app is signed out.`) &&
                                            router.delete(route('mail-apps.destroy', password.id), { preserveScroll: true })
                                        }
                                    >
                                        <Trash2 />
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </SettingsLayout>
        </AppLayout>
    );
}
