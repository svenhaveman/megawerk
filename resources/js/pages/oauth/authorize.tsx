import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import AuthLayout from '@/layouts/auth-layout';
import { cn } from '@/lib/utils';
import { Head, usePage } from '@inertiajs/react';
import { Check, ShieldAlert, X } from 'lucide-react';
import { useState } from 'react';

interface Organization {
    id: number;
    name: string;
    /** Why AI assistants can't be used there (plan, admin switch, suspension); null when they can. */
    refusal: string | null;
}

interface Props {
    /** The request itself can't go ahead (no PKCE, another server): only this is shown. */
    problem?: string;
    app?: {
        name: string;
        /** Where the app says it lives (its metadata document's host), if it says. */
        site: string | null;
        /** The host (or scheme) the person is sent back to after agreeing. */
        returnsTo: string;
        /** Whether MegaWerk fetched the app's description from its own site (a client metadata document). */
        verified: boolean;
    };
    organizations?: Organization[];
    current?: number | null;
    authToken?: string;
    csrfToken?: string;
}

/**
 * Connecting an AI assistant (MCP): which app, what it can and can't do, and for which organization. Plain forms,
 * not Inertia visits, since agreeing sends the browser on to the app.
 */
export default function Authorize({ problem, app, organizations = [], current, authToken, csrfToken }: Props) {
    const { errors } = usePage<{ errors: Record<string, string> }>().props;
    const allowed = organizations.filter((organization) => organization.refusal === null);
    const [chosen, setChosen] = useState<number | null>(allowed.find((organization) => organization.id === current)?.id ?? allowed[0]?.id ?? null);

    if (problem || !app) {
        return (
            <AuthLayout title="This app can't connect" description={problem ?? 'Something went wrong.'}>
                <Head title="Connect an app" />
                <p className="text-muted-foreground text-center text-sm">Try connecting again from the app, or ask its makers.</p>
            </AuthLayout>
        );
    }

    const deny = (
        <form method="post" action={route('passport.authorizations.deny')} className="flex-1">
            <input type="hidden" name="_token" value={csrfToken} />
            <input type="hidden" name="_method" value="DELETE" />
            <input type="hidden" name="auth_token" value={authToken} />
            <Button type="submit" variant="outline" className="w-full">
                Cancel
            </Button>
        </form>
    );

    return (
        <AuthLayout title={`Allow ${app.name} to read your MegaWerk?`} description="An AI assistant wants to search and read your documents for you.">
            <Head title="Connect an app" />

            <div className="space-y-3 rounded-xl border p-4 text-sm">
                <p className="font-medium">{app.name}</p>
                <p className="text-muted-foreground">
                    {app.site && <>From {app.site}. </>}
                    Sends you back to <span className="text-foreground font-mono">{app.returnsTo}</span>.
                </p>
                {!app.verified && (
                    <p className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                        <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                        MegaWerk can't check who made this app or that its name is real. Only continue if you just added it yourself.
                    </p>
                )}
            </div>

            <ul className="space-y-2 text-sm">
                <li className="flex gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-green-600" />
                    Search and read the documents, spreadsheets, presentations and files you can open in the organization below
                </li>
                <li className="flex gap-2">
                    <X className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                    It can't change, delete or share anything, or see your mail, calendar or contacts
                </li>
                <li className="flex gap-2">
                    <X className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                    You can disconnect it any time under Settings → Connected apps
                </li>
            </ul>

            {allowed.length === 0 ? (
                <div className="space-y-3">
                    {organizations.length === 0 ? (
                        <p className="text-sm">Join an organization first.</p>
                    ) : (
                        organizations.map((organization) => (
                            <p key={organization.id} className="rounded-lg bg-violet-50 px-3 py-2 text-sm dark:bg-violet-950/40">
                                <span className="font-medium">{organization.name}:</span> {organization.refusal}
                            </p>
                        ))
                    )}
                    <div className="flex">{deny}</div>
                </div>
            ) : (
                <div className="space-y-4">
                    <fieldset className="space-y-2">
                        <legend className="mb-2 text-sm font-medium">For which organization</legend>
                        {organizations.map((organization) => (
                            <label
                                key={organization.id}
                                className={cn(
                                    'flex items-start gap-3 rounded-lg border p-3 text-sm',
                                    organization.refusal ? 'opacity-70' : 'hover:bg-muted/50 cursor-pointer',
                                    chosen === organization.id && 'border-primary',
                                )}
                            >
                                <input
                                    type="radio"
                                    name="organization"
                                    className="mt-1"
                                    disabled={organization.refusal !== null}
                                    checked={chosen === organization.id}
                                    onChange={() => setChosen(organization.id)}
                                />
                                <span>
                                    <span className="block font-medium">{organization.name}</span>
                                    {organization.refusal && <span className="text-muted-foreground block text-xs">{organization.refusal}</span>}
                                </span>
                            </label>
                        ))}
                        <InputError message={errors.organization_id} />
                    </fieldset>
                    <div className="flex gap-3">
                        {deny}
                        <form method="post" action={route('passport.authorizations.approve')} className="flex-1">
                            <input type="hidden" name="_token" value={csrfToken} />
                            <input type="hidden" name="auth_token" value={authToken} />
                            <input type="hidden" name="organization_id" value={chosen ?? ''} />
                            <Button type="submit" className="w-full" disabled={chosen === null}>
                                Allow
                            </Button>
                        </form>
                    </div>
                </div>
            )}
        </AuthLayout>
    );
}
