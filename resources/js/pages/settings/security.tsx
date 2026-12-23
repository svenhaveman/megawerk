import HeadingSmall from '@/components/heading-small';
import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import AdminLayout from '@/layouts/admin/layout';
import AppLayout from '@/layouts/app-layout';
import { type SharedData } from '@/types';
import { Head, useForm, usePage } from '@inertiajs/react';
import { type ReactNode } from 'react';

interface Settings {
    require_two_factor: boolean;
    session_hours: number;
    public_links: boolean;
    external_forwarding: boolean;
    app_passwords: boolean;
    password_min_length: number;
    breached_passwords: boolean;
    admin_networks: string[];
    meet_external: boolean;
    meet_recording: boolean;
    ai_assistants: boolean;
}

function Toggle({ label, help, checked, onChange }: { label: string; help: ReactNode; checked: boolean; onChange: (value: boolean) => void }) {
    return (
        <label className="hover:bg-muted/50 flex items-start gap-3 rounded-lg p-2">
            <input type="checkbox" className="mt-1" checked={checked} onChange={(event) => onChange(event.target.checked)} />
            <span>
                <span className="block text-sm font-medium">{label}</span>
                <span className="text-muted-foreground block text-xs">{help}</span>
            </span>
        </label>
    );
}

/** Admin console → Security: how people sign in and what may leave the organization. */
export default function Security({
    settings,
    withoutTwoFactor,
    iHaveTwoFactor,
    breachCheckAvailable,
    myAddress,
}: {
    settings: Settings;
    withoutTwoFactor: { id: number; name: string; email: string }[];
    iHaveTwoFactor: boolean;
    breachCheckAvailable: boolean;
    myAddress: string;
}) {
    const { notice } = usePage<SharedData>().props;
    const form = useForm<Settings>(settings);
    const set =
        <K extends keyof Settings>(key: K) =>
        (value: Settings[K]) =>
            form.setData((current) => ({ ...current, [key]: value }));

    return (
        <AppLayout>
            <Head title="Security" />
            <AdminLayout>
                <form
                    className="space-y-8"
                    onSubmit={(event) => {
                        event.preventDefault();
                        form.put(route('security.update'), { preserveScroll: true });
                    }}
                >
                    {notice && (
                        <p className="text-sm font-medium" role="status">
                            {notice}
                        </p>
                    )}
                    <section className="space-y-2">
                        <HeadingSmall title="Signing in" description="How people prove it's them." />
                        <Toggle
                            label="Require 2-step verification"
                            checked={form.data.require_two_factor}
                            onChange={set('require_two_factor')}
                            help={
                                withoutTwoFactor.length
                                    ? `People without it set it up the next time they use MegaWerk. Not set up yet: ${withoutTwoFactor.map((person) => person.name).join(', ')}.`
                                    : 'Everyone has set it up.'
                            }
                        />
                        {form.data.require_two_factor && !iHaveTwoFactor && (
                            <p className="text-sm text-amber-700">
                                Set up 2-step verification for yourself first (Settings → Password and security).
                            </p>
                        )}
                        <label className="flex items-center gap-3 p-2 text-sm">
                            <span className="flex-1">
                                <span className="block font-medium">Minimum password length</span>
                                <span className="text-muted-foreground block text-xs">For new passwords.</span>
                            </span>
                            <Input
                                type="number"
                                min={8}
                                max={128}
                                className="w-24"
                                value={form.data.password_min_length}
                                onChange={(event) => set('password_min_length')(Number(event.target.value))}
                            />
                        </label>
                        {breachCheckAvailable && (
                            <Toggle
                                label="Refuse known-breached passwords"
                                help="New passwords are checked against passwords leaked in data breaches (Have I Been Pwned). Only the first five characters of a scrambled form of the password leave MegaWerk."
                                checked={form.data.breached_passwords}
                                onChange={set('breached_passwords')}
                            />
                        )}
                        <label className="flex items-center gap-3 p-2 text-sm">
                            <span className="flex-1">
                                <span className="block font-medium">Sign out after (hours away)</span>
                                <span className="text-muted-foreground block text-xs">0 keeps people signed in as long as their browser does.</span>
                            </span>
                            <Input
                                type="number"
                                min={0}
                                max={8760}
                                className="w-24"
                                value={form.data.session_hours}
                                onChange={(event) => set('session_hours')(Number(event.target.value))}
                            />
                        </label>
                    </section>
                    <section className="space-y-2">
                        <HeadingSmall title="Admin console" description="Where the Admin console may be used from." />
                        <label className="block space-y-1 p-2 text-sm">
                            <span className="block font-medium">Only from these networks</span>
                            <span className="text-muted-foreground block text-xs">
                                One IP address or range (like 203.0.113.0/24) per line. Leave empty to allow it from anywhere. Your address now is{' '}
                                <code>{myAddress}</code>.
                            </span>
                            <textarea
                                className="border-input bg-background mt-1 block min-h-20 w-full max-w-md rounded-md border px-3 py-2 font-mono text-sm"
                                value={form.data.admin_networks.join('\n')}
                                placeholder={myAddress}
                                onChange={(event) => set('admin_networks')(event.target.value === '' ? [] : event.target.value.split('\n'))}
                            />
                            <InputError message={form.errors.admin_networks} />
                        </label>
                    </section>
                    <section className="space-y-2">
                        <HeadingSmall title="Sharing" description="What may leave the organization." />
                        <Toggle
                            label="Allow links for anyone"
                            help="Files and folders may be shared with anyone who has the link, without signing in. Switching this off ends the links there are."
                            checked={form.data.public_links}
                            onChange={set('public_links')}
                        />
                        <Toggle
                            label="Allow automatic forwarding outside the organization"
                            help="People may have their mail forwarded to addresses elsewhere. Forwarding within the organization always works."
                            checked={form.data.external_forwarding}
                            onChange={set('external_forwarding')}
                        />
                        <Toggle
                            label="Let people outside the organization ask to join meetings"
                            help="Guests with a meeting link can knock, and a host lets them in. Off: only people in the organization can join."
                            checked={form.data.meet_external}
                            onChange={set('meet_external')}
                        />
                        <Toggle
                            label="Let hosts record meetings"
                            help="Recordings go into the Drive of whoever starts them, and everyone in the meeting sees that it's being recorded."
                            checked={form.data.meet_recording}
                            onChange={set('meet_recording')}
                        />
                        <Toggle
                            label="Allow mail and calendar apps"
                            help="Apple Mail, Outlook, Thunderbird and phones may sign in with app passwords (IMAP, SMTP, CalDAV, CardDAV)."
                            checked={form.data.app_passwords}
                            onChange={set('app_passwords')}
                        />
                    </section>
                    <section className="space-y-2">
                        <HeadingSmall title="AI assistants" description="Apps like Claude that work with people's documents (MCP)." />
                        <Toggle
                            label="Allow AI assistants (MCP)"
                            help={
                                <>
                                    People may connect Claude and other AI assistants that search and read the documents, spreadsheets, presentations
                                    and files they can open, never more. Assistants can't change or share anything. People see and disconnect them
                                    under Settings → Connected apps; switching this off stops them at once.{' '}
                                    <a href={route('help.show', 'ai-assistants')} className="underline underline-offset-4">
                                        How it works
                                    </a>
                                </>
                            }
                            checked={form.data.ai_assistants}
                            onChange={set('ai_assistants')}
                        />
                    </section>
                    <Button disabled={form.processing}>Save</Button>
                </form>
            </AdminLayout>
        </AppLayout>
    );
}
