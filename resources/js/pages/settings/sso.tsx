import HeadingSmall from '@/components/heading-small';
import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AdminLayout from '@/layouts/admin/layout';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { type SharedData } from '@/types';
import { Head, useForm, usePage } from '@inertiajs/react';
import { Copy } from 'lucide-react';
import { type ReactNode, useState } from 'react';

interface Connection {
    protocol: 'oidc' | 'saml';
    enabled: boolean;
    enforced: boolean;
    oidc_issuer: string | null;
    oidc_client_id: string | null;
    saml_entity_id: string | null;
    saml_sso_url: string | null;
    saml_certificate: string | null;
    has_secret: boolean;
}

interface Urls {
    oidc_redirect: string;
    saml_entity_id: string;
    saml_acs: string;
}

/** A value to copy into the identity provider's setup. */
function CopyField({ label, value }: { label: string; value: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <div className="grid gap-1">
            <span className="text-muted-foreground text-xs">{label}</span>
            <div className="flex items-center gap-2">
                <code className="bg-muted min-w-0 flex-1 truncate rounded px-2 py-1.5 text-xs">{value}</code>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    aria-label={`Copy ${label}`}
                    onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true))}
                >
                    <Copy className="size-4" />
                </Button>
                {copied && <span className="text-muted-foreground text-xs">Copied</span>}
            </div>
        </div>
    );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
    return (
        <div className="grid gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            {children}
            <InputError message={error} />
        </div>
    );
}

/** Admin console → Single sign-on: sign in through the organization's identity provider (Google, Microsoft Entra, Okta, Authentik, Keycloak…). */
export default function SingleSignOn({ connection, urls, signInUrl }: { connection: Connection | null; urls: Urls; signInUrl: string }) {
    const { notice } = usePage<SharedData>().props;
    const form = useForm({
        protocol: connection?.protocol ?? 'oidc',
        enabled: connection?.enabled ?? false,
        enforced: connection?.enforced ?? false,
        oidc_issuer: connection?.oidc_issuer ?? '',
        oidc_client_id: connection?.oidc_client_id ?? '',
        oidc_client_secret: '',
        saml_entity_id: connection?.saml_entity_id ?? '',
        saml_sso_url: connection?.saml_sso_url ?? '',
        saml_certificate: connection?.saml_certificate ?? '',
    });
    const { data, errors } = form;
    const set = (key: keyof typeof data, value: string | boolean) => form.setData((current) => ({ ...current, [key]: value }));

    return (
        <AppLayout>
            <Head title="Single sign-on" />
            <AdminLayout>
                <form
                    className="space-y-8"
                    onSubmit={(event) => {
                        event.preventDefault();
                        form.put(route('sso.update'), { preserveScroll: true, onSuccess: () => form.setData('oidc_client_secret', '') });
                    }}
                >
                    {notice && (
                        <p className="text-sm font-medium" role="status">
                            {notice}
                        </p>
                    )}
                    <section className="space-y-4">
                        <HeadingSmall
                            title="Single sign-on"
                            description="People sign in through your identity provider instead of with a MegaWerk password. Only members of the organization can sign in this way."
                        />
                        <div className="bg-muted inline-grid grid-cols-2 gap-1 rounded-lg p-1 text-sm" role="tablist">
                            {(
                                [
                                    ['oidc', 'OpenID Connect'],
                                    ['saml', 'SAML'],
                                ] as const
                            ).map(([value, name]) => (
                                <button
                                    key={value}
                                    type="button"
                                    role="tab"
                                    aria-selected={data.protocol === value}
                                    onClick={() => set('protocol', value)}
                                    className={cn('rounded-md px-4 py-1.5', data.protocol === value && 'bg-background font-medium shadow-sm')}
                                >
                                    {name}
                                </button>
                            ))}
                        </div>
                    </section>

                    <section className="space-y-3">
                        <HeadingSmall title="1. In your identity provider" description="Create an app for MegaWerk with these details." />
                        {data.protocol === 'oidc' ? (
                            <CopyField label="Redirect URI (sign-in callback)" value={urls.oidc_redirect} />
                        ) : (
                            <>
                                <CopyField label="Entity ID (audience) and metadata" value={urls.saml_entity_id} />
                                <CopyField label="ACS URL (reply URL)" value={urls.saml_acs} />
                                <p className="text-muted-foreground text-xs">
                                    Name ID: the person's email address. Sign the response or the assertion.
                                </p>
                            </>
                        )}
                    </section>

                    <section className="space-y-4">
                        <HeadingSmall title="2. From your identity provider" description="Paste what it gives you." />
                        {data.protocol === 'oidc' ? (
                            <>
                                <Field id="oidc-issuer" label="Issuer URL" error={errors.oidc_issuer}>
                                    <Input
                                        id="oidc-issuer"
                                        placeholder="https://accounts.google.com"
                                        value={data.oidc_issuer}
                                        onChange={(event) => set('oidc_issuer', event.target.value)}
                                    />
                                </Field>
                                <Field id="oidc-client" label="Client ID" error={errors.oidc_client_id}>
                                    <Input
                                        id="oidc-client"
                                        value={data.oidc_client_id}
                                        onChange={(event) => set('oidc_client_id', event.target.value)}
                                    />
                                </Field>
                                <Field id="oidc-secret" label="Client secret" error={errors.oidc_client_secret}>
                                    <Input
                                        id="oidc-secret"
                                        type="password"
                                        autoComplete="off"
                                        placeholder={connection?.has_secret ? 'Saved — type a new one to replace it' : ''}
                                        value={data.oidc_client_secret}
                                        onChange={(event) => set('oidc_client_secret', event.target.value)}
                                    />
                                </Field>
                            </>
                        ) : (
                            <>
                                <Field id="saml-entity" label="Identity provider entity ID (issuer)" error={errors.saml_entity_id}>
                                    <Input
                                        id="saml-entity"
                                        value={data.saml_entity_id}
                                        onChange={(event) => set('saml_entity_id', event.target.value)}
                                    />
                                </Field>
                                <Field id="saml-url" label="Sign-in URL (SSO URL)" error={errors.saml_sso_url}>
                                    <Input id="saml-url" value={data.saml_sso_url} onChange={(event) => set('saml_sso_url', event.target.value)} />
                                </Field>
                                <Field id="saml-cert" label="Signing certificate" error={errors.saml_certificate}>
                                    <textarea
                                        id="saml-cert"
                                        rows={5}
                                        placeholder="-----BEGIN CERTIFICATE-----"
                                        className="border-input bg-background w-full rounded-md border px-3 py-2 font-mono text-xs"
                                        value={data.saml_certificate}
                                        onChange={(event) => set('saml_certificate', event.target.value)}
                                    />
                                </Field>
                            </>
                        )}
                    </section>

                    <section className="space-y-2">
                        <HeadingSmall
                            title="3. Turn it on"
                            description={`People sign in at ${signInUrl}, or with “Sign in with SSO” on the sign-in page.`}
                        />
                        <label className="hover:bg-muted/50 flex items-start gap-3 rounded-lg p-2">
                            <input
                                type="checkbox"
                                className="mt-1"
                                checked={data.enabled}
                                onChange={(event) => set('enabled', event.target.checked)}
                            />
                            <span>
                                <span className="block text-sm font-medium">Allow signing in with SSO</span>
                                <span className="text-muted-foreground block text-xs">Passwords keep working too.</span>
                            </span>
                        </label>
                        <label className={cn('hover:bg-muted/50 flex items-start gap-3 rounded-lg p-2', !data.enabled && 'opacity-50')}>
                            <input
                                type="checkbox"
                                className="mt-1"
                                disabled={!data.enabled}
                                checked={data.enabled && data.enforced}
                                onChange={(event) => set('enforced', event.target.checked)}
                            />
                            <span>
                                <span className="block text-sm font-medium">Require SSO</span>
                                <span className="text-muted-foreground block text-xs">
                                    Members can't sign in with a password any more. Owners still can, in case your identity provider has trouble. Try
                                    SSO yourself before you turn this on.
                                </span>
                            </span>
                        </label>
                    </section>
                    <Button disabled={form.processing}>Save</Button>
                </form>
            </AdminLayout>
        </AppLayout>
    );
}
