import HeadingSmall from '@/components/heading-small';
import InputError from '@/components/input-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AdminLayout from '@/layouts/admin/layout';
import AppLayout from '@/layouts/app-layout';
import { Head, router, useForm, usePage } from '@inertiajs/react';
import { Check, CircleAlert, Copy, RefreshCw, Trash2 } from 'lucide-react';
import { type FormEventHandler, useState } from 'react';

interface DnsRecord {
    key: 'verification' | 'mx' | 'spf' | 'dkim' | 'sending' | 'dmarc';
    type: string;
    host: string;
    value: string;
    purpose: string;
    required: boolean;
}

interface Domain {
    id: string;
    domain: string;
    primary: boolean;
    verified: boolean;
    managed: boolean;
    records: DnsRecord[];
    dns: Partial<Record<DnsRecord['key'], boolean>>;
    checked_at: string | null;
    sending: { ready: boolean; error: string | null } | null;
}

function CopyButton({ text, label }: { text: string; label: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <button
            type="button"
            aria-label={`Copy ${label}`}
            title="Copy"
            className="text-muted-foreground hover:text-foreground shrink-0 rounded p-1"
            onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
        >
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        </button>
    );
}

function DomainCard({ domain, canManage }: { domain: Domain; canManage: boolean }) {
    const [busy, setBusy] = useState(false);
    const post = (name: string, method: 'post' | 'delete' = 'post') => {
        setBusy(true);
        router[method](route(name, domain.id), {}, { preserveScroll: true, onFinish: () => setBusy(false) });
    };

    return (
        <section className="space-y-4 rounded-xl border p-4" aria-label={domain.domain}>
            <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-medium">{domain.domain}</h3>
                {domain.primary && <Badge>Primary</Badge>}
                {domain.verified ? <Badge variant="secondary">Verified</Badge> : <Badge variant="outline">Waiting for DNS</Badge>}
                {canManage && !domain.managed && (
                    <span className="ml-auto flex gap-2">
                        <Button variant="outline" size="sm" disabled={busy} onClick={() => post('mail-domains.check')}>
                            <RefreshCw className={busy ? 'animate-spin' : undefined} /> Check DNS
                        </Button>
                        {domain.verified && !domain.primary && (
                            <Button
                                size="sm"
                                disabled={busy}
                                onClick={() =>
                                    confirm(
                                        `Make ${domain.domain} the primary domain? Everyone's address moves there; their current addresses keep receiving mail.`,
                                    ) && post('mail-domains.primary')
                                }
                            >
                                Make primary
                            </Button>
                        )}
                        {!domain.primary && (
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Remove ${domain.domain}`}
                                disabled={busy}
                                onClick={() =>
                                    confirm(`Remove ${domain.domain}? Addresses on it stop receiving mail.`) && post('mail-domains.destroy', 'delete')
                                }
                            >
                                <Trash2 />
                            </Button>
                        )}
                    </span>
                )}
            </div>
            {domain.managed ? (
                <p className="text-muted-foreground text-sm">Set up by MegaWerk: nothing to do.</p>
            ) : (
                <>
                    <p className="text-muted-foreground text-sm">
                        Add these records at your domain’s DNS provider, then check. Changes can take a while to show up.
                        {domain.checked_at && ` Last checked ${new Date(domain.checked_at).toLocaleString()}.`}
                    </p>
                    {domain.sending && (
                        <p className={domain.sending.error ? 'text-destructive text-sm' : 'text-muted-foreground text-sm'}>
                            {domain.sending.error ??
                                (domain.sending.ready
                                    ? 'Sending mail from this domain is set up.'
                                    : domain.verified
                                      ? 'Mail from this domain goes out once the records marked Needed are found and checked.'
                                      : 'Sending mail from this domain needs one more record, shown here once the domain is verified.')}
                        </p>
                    )}
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="text-muted-foreground text-xs">
                                <tr>
                                    <th className="py-1 pr-3 font-medium">Status</th>
                                    <th className="py-1 pr-3 font-medium">Type</th>
                                    <th className="py-1 pr-3 font-medium">Name</th>
                                    <th className="py-1 font-medium">Value</th>
                                </tr>
                            </thead>
                            <tbody>
                                {domain.records.map((record) => {
                                    const found = domain.dns[record.key];
                                    return (
                                        <tr key={record.key} className="border-t align-top">
                                            <td className="py-2 pr-3">
                                                {found ? (
                                                    <span className="flex items-center gap-1 text-green-700 dark:text-green-400">
                                                        <Check className="size-4" /> Found
                                                    </span>
                                                ) : (
                                                    <span className="text-muted-foreground flex items-center gap-1">
                                                        <CircleAlert className="size-4" /> {record.required ? 'Needed' : 'Recommended'}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="py-2 pr-3 font-mono text-xs">{record.type}</td>
                                            <td className="py-2 pr-3">
                                                <span className="flex items-start gap-1 font-mono text-xs break-all">
                                                    {record.host}
                                                    <CopyButton text={record.host} label={`${record.key} name`} />
                                                </span>
                                            </td>
                                            <td className="py-2">
                                                <span className="flex items-start gap-1 font-mono text-xs break-all">
                                                    <span className="line-clamp-3 max-w-md" title={record.value}>
                                                        {record.value}
                                                    </span>
                                                    <CopyButton text={record.value} label={`${record.key} value`} />
                                                </span>
                                                <span className="text-muted-foreground mt-0.5 block text-xs">{record.purpose}</span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </section>
    );
}

export default function MailDomains({ canManage, domains }: { canManage: boolean; domains: Domain[] }) {
    const form = useForm({ domain: '' });
    // Errors from Make primary or Remove (adding has its own, under the field).
    const actionError = (usePage().props.errors as Record<string, string>).domain;
    const add: FormEventHandler = (event) => {
        event.preventDefault();
        form.post(route('mail-domains.store'), { preserveScroll: true, onSuccess: () => form.reset() });
    };

    return (
        <AppLayout>
            <Head title="Mail domains" />
            <AdminLayout>
                <div className="space-y-6">
                    <HeadingSmall
                        title="Mail domains"
                        description="The domains your organization’s addresses are on. Add your own, publish its records, and make it primary."
                    />
                    {canManage && (
                        <form onSubmit={add} className="flex items-end gap-3">
                            <div className="grid flex-1 gap-2">
                                <Label htmlFor="new-domain">Add a domain</Label>
                                <Input
                                    id="new-domain"
                                    placeholder="example.com"
                                    value={form.data.domain}
                                    onChange={(event) => form.setData('domain', event.target.value)}
                                />
                                <InputError message={form.errors.domain} />
                            </div>
                            <Button disabled={form.processing || !form.data.domain.trim()}>Add domain</Button>
                        </form>
                    )}
                    {actionError && !form.errors.domain && <InputError message={actionError} />}
                    <div className="space-y-4">
                        {domains.map((domain) => (
                            <DomainCard key={domain.id} domain={domain} canManage={canManage} />
                        ))}
                    </div>
                </div>
            </AdminLayout>
        </AppLayout>
    );
}
