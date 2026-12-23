import HeadingSmall from '@/components/heading-small';
import InputError from '@/components/input-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import AdminLayout from '@/layouts/admin/layout';
import AppLayout from '@/layouts/app-layout';
import { Head, router, useForm } from '@inertiajs/react';
import { Check, Copy, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';

interface DnsRecord {
    type: string;
    host: string;
    value: string;
    purpose: string;
}

interface Domain {
    id: number;
    host: string;
    verified: boolean;
    routed: boolean;
    status: string | null;
    records: DnsRecord[];
    checked_at: string | null;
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

/** Where an address stands: DNS first, then (on Scaleway containers) its certificate. */
function state(domain: Domain, automatic: boolean): { label: string; ready: boolean } {
    if (!domain.verified) return { label: 'Waiting for the TXT record', ready: false };
    if (!domain.routed) return { label: 'Waiting for the CNAME record', ready: false };
    if (!automatic) return { label: 'Verified — point your reverse proxy at MegaWerk', ready: true };
    if (domain.status === 'ready') return { label: 'Live', ready: true };
    if (domain.status === 'error') return { label: 'The certificate couldn’t be set up; check again later', ready: false };
    return { label: 'Setting up the certificate', ready: false };
}

function DomainCard({ domain, automatic }: { domain: Domain; automatic: boolean }) {
    const [busy, setBusy] = useState(false);
    const { label, ready } = state(domain, automatic);
    const go = (name: string, method: 'post' | 'delete') => {
        setBusy(true);
        router[method](route(name, domain.id), {}, { preserveScroll: true, onFinish: () => setBusy(false) });
    };

    return (
        <section className="space-y-4 rounded-xl border p-4" aria-label={domain.host}>
            <div className="flex flex-wrap items-center gap-2">
                {ready && automatic ? (
                    <a href={`https://${domain.host}`} className="font-medium hover:underline" target="_blank" rel="noreferrer">
                        {domain.host}
                    </a>
                ) : (
                    <h3 className="font-medium">{domain.host}</h3>
                )}
                <Badge variant={ready ? 'secondary' : 'outline'}>{label}</Badge>
                <span className="ml-auto flex gap-2">
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => go('domains.check', 'post')}>
                        <RefreshCw className={busy ? 'animate-spin' : undefined} /> Check DNS
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${domain.host}`}
                        disabled={busy}
                        onClick={() => confirm(`Remove ${domain.host}? MegaWerk stops answering at that address.`) && go('domains.destroy', 'delete')}
                    >
                        <Trash2 />
                    </Button>
                </span>
            </div>
            <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                    <thead className="text-muted-foreground text-xs">
                        <tr>
                            <th className="py-1 pr-3 font-normal">Type</th>
                            <th className="py-1 pr-3 font-normal">Name</th>
                            <th className="py-1 pr-3 font-normal">Value</th>
                            <th className="py-1 font-normal">Found</th>
                        </tr>
                    </thead>
                    <tbody>
                        {domain.records.map((record) => {
                            const found = record.type === 'TXT' ? domain.verified : domain.routed;
                            return (
                                <tr key={record.type} className="border-t align-top">
                                    <td className="py-2 pr-3 font-mono text-xs">{record.type}</td>
                                    <td className="py-2 pr-3">
                                        <span className="flex items-center gap-1 font-mono text-xs break-all">
                                            {record.host} <CopyButton text={record.host} label={`${record.type} name`} />
                                        </span>
                                        <span className="text-muted-foreground text-xs">{record.purpose}</span>
                                    </td>
                                    <td className="py-2 pr-3">
                                        <span className="flex items-center gap-1 font-mono text-xs break-all">
                                            {record.value} <CopyButton text={record.value} label={`${record.type} value`} />
                                        </span>
                                    </td>
                                    <td className="py-2">{found ? <Check className="size-4 text-green-600" aria-label="Found" /> : '—'}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </section>
    );
}

/** Admin console → Web address: MegaWerk at the organization's own address, with SSO straight from its sign-in page. */
export default function WebAddress({ domains, automatic }: { domains: Domain[]; automatic: boolean }) {
    const form = useForm({ host: '' });

    return (
        <AppLayout>
            <Head title="Web address" />
            <AdminLayout>
                <div className="space-y-6">
                    <HeadingSmall
                        title="Web address"
                        description={
                            automatic
                                ? 'Use MegaWerk at your own address, like workspace.example.com. Publish the two DNS records; MegaWerk checks them and sets up the certificate. On it, the sign-in page shows your organization and its SSO.'
                                : 'Use MegaWerk at your own address, like workspace.example.com. Publish the two DNS records and point your reverse proxy (with a certificate) at MegaWerk for it. On it, the sign-in page shows your organization and its SSO.'
                        }
                    />
                    <form
                        className="flex items-start gap-2"
                        onSubmit={(event) => {
                            event.preventDefault();
                            form.post(route('domains.store'), { preserveScroll: true, onSuccess: () => form.reset() });
                        }}
                    >
                        <div className="flex-1">
                            <Input
                                aria-label="Address"
                                placeholder="workspace.example.com"
                                value={form.data.host}
                                onChange={(event) => form.setData('host', event.target.value)}
                            />
                            <InputError message={form.errors.host} />
                        </div>
                        <Button disabled={form.processing || !form.data.host.trim()}>Add address</Button>
                    </form>
                    {domains.map((domain) => (
                        <DomainCard key={domain.id} domain={domain} automatic={automatic} />
                    ))}
                </div>
            </AdminLayout>
        </AppLayout>
    );
}
