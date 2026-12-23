import HeadingSmall from '@/components/heading-small';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import AppLayout from '@/layouts/app-layout';
import PlatformLayout from '@/layouts/platform/layout';
import { formatBytes } from '@/lib/drive';
import { euros } from '@/lib/platform';
import { cn } from '@/lib/utils';
import { type SharedData } from '@/types';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { CircleAlert, TriangleAlert } from 'lucide-react';
import { useState } from 'react';

interface Point {
    date: string;
    count: number;
}

interface Props {
    totals: {
        organizations: number;
        users: number;
        storage: number;
        mail: { sent: number; received: number };
        meetings: number;
    };
    signUps: { days: Point[]; months: Point[] };
    registrationOpen: boolean;
    /** How full the demo is; null on other editions. */
    demo: { teams: number; team_limit: number; storage: number; storage_limit: number; meetings: number; meeting_limit: number } | null;
    /** Only when Scaleway sends the outgoing mail. */
    mail: MailUsage | null;
}

interface Team {
    id: number;
    name: string;
}

/** Scaleway Transactional Email, which sends the outgoing mail. */
interface MailUsage {
    source: 'scaleway' | 'app';
    fetched_at: string | null;
    unreachable: boolean;
    plan: { name: string; domain_limit: number; free_emails: number; price_per_thousand: number; upgrade: string };
    domains: { name: string; status: string; platform: boolean; organization: Team | null }[];
    domains_used: number;
    waiting: { domain: string; organization: Team | null }[];
    emails: { sent: number; beyond_free: number; cost: number };
}

const number = (value: number) => value.toLocaleString();

/** Platform console → Overview: totals, sign-ups over time, and the switch for sign-ups. */
export default function Overview({ totals, signUps, registrationOpen, demo, mail }: Props) {
    const { notice } = usePage<SharedData>().props;
    const [range, setRange] = useState<'days' | 'months'>('days');
    const tiles: [string, string][] = [
        ['Organizations', number(totals.organizations)],
        ['People', number(totals.users)],
        ['Storage used', formatBytes(totals.storage)],
        ['Mail sent', number(totals.mail.sent)],
        ['Mail received', number(totals.mail.received)],
        ['Meetings held', number(totals.meetings)],
    ];

    return (
        <AppLayout>
            <Head title="Platform console" />
            <PlatformLayout>
                <div className="max-w-4xl space-y-8">
                    {notice && (
                        <p className="text-sm font-medium" role="status">
                            {notice}
                        </p>
                    )}

                    <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4">
                        <div>
                            <h2 className="font-medium">{registrationOpen ? 'Sign-ups are open' : 'Sign-ups are paused'}</h2>
                            <p className="text-muted-foreground text-sm">
                                {registrationOpen
                                    ? 'Anyone can create a new organization.'
                                    : 'New organizations can’t sign up; people see a message instead. Invitations still work.'}
                            </p>
                        </div>
                        <Button
                            variant={registrationOpen ? 'outline' : 'default'}
                            onClick={() => router.put(route('platform.sign-ups'), { open: !registrationOpen }, { preserveScroll: true })}
                        >
                            {registrationOpen ? 'Pause sign-ups' : 'Open sign-ups'}
                        </Button>
                    </section>

                    <section className="space-y-3">
                        <HeadingSmall
                            title="Totals"
                            description="Mail and meetings over the last 30 days; each recipient’s copy of a message counts once."
                        />
                        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            {tiles.map(([label, value]) => (
                                <div key={label} className="rounded-lg border p-3">
                                    <dt className="text-muted-foreground text-xs">{label}</dt>
                                    <dd className="text-2xl font-medium tabular-nums">{value}</dd>
                                </div>
                            ))}
                        </dl>
                    </section>

                    <section className="space-y-3">
                        <div className="flex flex-wrap items-end justify-between gap-3">
                            <HeadingSmall title="Sign-ups" description="New organizations" />
                            <ToggleGroup
                                type="single"
                                variant="outline"
                                size="sm"
                                value={range}
                                onValueChange={(value) => value && setRange(value as 'days' | 'months')}
                                aria-label="Period"
                            >
                                <ToggleGroupItem value="days" className="px-3">
                                    30 days
                                </ToggleGroupItem>
                                <ToggleGroupItem value="months" className="px-3">
                                    12 months
                                </ToggleGroupItem>
                            </ToggleGroup>
                        </div>
                        <SignUpChart points={signUps[range]} range={range} />
                    </section>

                    {demo && <DemoUse demo={demo} />}

                    {mail && <OutgoingMail mail={mail} />}
                </div>
            </PlatformLayout>
        </AppLayout>
    );
}

const label = (point: Point, range: 'days' | 'months') =>
    range === 'days'
        ? new Date(`${point.date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
        : new Date(`${point.date}-01T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

/** One bar per day or month, with the count on hover; a table for screen readers. */
function SignUpChart({ points, range }: { points: Point[]; range: 'days' | 'months' }) {
    const largest = Math.max(1, ...points.map((point) => point.count));
    const total = points.reduce((sum, point) => sum + point.count, 0);

    return (
        <figure className="rounded-xl border p-4">
            <figcaption className="text-muted-foreground mb-3 text-sm">
                <span className="text-foreground text-lg font-medium tabular-nums">{number(total)}</span>{' '}
                {range === 'days' ? 'in the last 30 days' : 'in the last 12 months'}
            </figcaption>
            <div className="flex h-40 items-end gap-0.5 border-b" aria-hidden>
                {points.map((point) => (
                    <div key={point.date} className="group relative flex h-full flex-1 items-end">
                        <div
                            className="bg-primary group-hover:bg-primary/80 w-full rounded-t-[4px]"
                            style={{ height: point.count ? `${(point.count / largest) * 100}%` : 0 }}
                        />
                        <div className="bg-popover text-popover-foreground pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md border px-2 py-1 text-xs whitespace-nowrap shadow-sm group-hover:block">
                            {label(point, range)}: <span className="font-medium tabular-nums">{point.count}</span>
                        </div>
                    </div>
                ))}
            </div>
            <div className="text-muted-foreground mt-1 flex justify-between text-xs" aria-hidden>
                <span>{label(points[0], range)}</span>
                <span>{label(points[points.length - 1], range)}</span>
            </div>
            <table className="sr-only">
                <caption>Sign-ups per {range === 'days' ? 'day' : 'month'}</caption>
                <tbody>
                    {points.map((point) => (
                        <tr key={point.date}>
                            <th scope="row">{label(point, range)}</th>
                            <td>{point.count}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </figure>
    );
}

const time = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Where the outgoing mail figures come from. */
function source(mail: MailUsage): string {
    if (mail.source === 'scaleway' && mail.unreachable && mail.fetched_at)
        return `Scaleway can’t be reached right now: this is its last answer, from ${time(mail.fetched_at)}.`;
    if (mail.source === 'scaleway' && mail.fetched_at) return `From Scaleway’s API, as of ${time(mail.fetched_at)} (refreshed every 5 minutes).`;
    return 'Scaleway can’t be reached right now, so these are MegaWerk’s own records: messages sent from its mailboxes this month, mail between teams included and its own system mail not.';
}

const STATUS: Record<string, { label: string; tone: string }> = {
    checked: { label: 'Checked', tone: 'text-emerald-700 dark:text-emerald-400' },
    unchecked: { label: 'Pending', tone: 'text-muted-foreground' },
    pending: { label: 'Pending', tone: 'text-muted-foreground' },
    autoconfiguring: { label: 'Pending', tone: 'text-muted-foreground' },
    invalid: { label: 'Failing', tone: 'text-destructive' },
    locked: { label: 'Failing', tone: 'text-destructive' },
};

function Meter({ value, of, warn, full = false }: { value: number; of: number; warn: boolean; full?: boolean }) {
    return (
        <div className="bg-muted mt-2 h-2 overflow-hidden rounded-full" role="meter" aria-valuemin={0} aria-valuemax={of} aria-valuenow={value}>
            <div
                className={cn('h-full rounded-full', full ? 'bg-destructive' : warn ? 'bg-amber-500' : 'bg-primary')}
                style={{ width: `${Math.min(1, value / Math.max(1, of)) * 100}%` }}
            />
        </div>
    );
}

/** Scaleway Transactional Email: domains against the plan's limit, and this month's emails against the free ones. */
function OutgoingMail({ mail }: { mail: MailUsage }) {
    const { plan, emails } = mail;
    const full = mail.domains_used >= plan.domain_limit;
    const nearlyFull = !full && mail.domains_used >= plan.domain_limit - 1;

    return (
        <section className="space-y-3">
            <HeadingSmall title="Outgoing mail" description={`Scaleway Transactional Email, ${plan.name} plan. ${source(mail)}`} />

            {full ? (
                <div role="alert" className="border-destructive/40 bg-destructive/5 space-y-2 rounded-xl border p-4 text-sm">
                    <p className="flex gap-2 font-medium">
                        <CircleAlert className="text-destructive mt-0.5 size-4 shrink-0" />
                        {mail.domains_used} of {plan.domain_limit} domains in use: the plan has room for no more.
                    </p>
                    <p>
                        Teams that verify a domain of their own from now on can receive mail on it, but can’t send from it until the plan is upgraded
                        ({plan.upgrade}) or a domain is removed.
                    </p>
                    {mail.waiting.length > 0 ? (
                        <div>
                            <p className="font-medium">Waiting to send:</p>
                            <ul className="list-disc pl-5">
                                {mail.waiting.map((wait) => (
                                    <li key={wait.domain}>
                                        {wait.domain}
                                        {wait.organization && (
                                            <>
                                                {' · '}
                                                <Link href={route('platform.organizations.show', wait.organization.id)} className="underline">
                                                    {wait.organization.name}
                                                </Link>
                                            </>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ) : (
                        <p className="text-muted-foreground">No team is waiting yet.</p>
                    )}
                </div>
            ) : (
                nearlyFull && (
                    <p role="status" className="flex gap-2 rounded-xl border border-amber-500/40 bg-amber-50 p-4 text-sm dark:bg-amber-950">
                        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
                        <span>
                            <span className="font-medium">
                                {mail.domains_used} of {plan.domain_limit} domains used.
                            </span>{' '}
                            The next team to verify its own domain takes the last place; after that, new teams’ domains can’t send until the plan is
                            upgraded ({plan.upgrade}).
                        </span>
                    </p>
                )
            )}

            <dl className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border p-3">
                    <dt className="text-muted-foreground text-xs">Domains</dt>
                    <dd className="text-2xl font-medium tabular-nums">
                        {mail.domains_used} <span className="text-muted-foreground text-base font-normal">of {plan.domain_limit}</span>
                    </dd>
                    <Meter value={mail.domains_used} of={plan.domain_limit} warn={nearlyFull} full={full} />
                </div>
                <div className="rounded-lg border p-3">
                    <dt className="text-muted-foreground text-xs">Emails sent this month</dt>
                    <dd className="text-2xl font-medium tabular-nums">
                        {number(emails.sent)} <span className="text-muted-foreground text-base font-normal">of {number(plan.free_emails)} free</span>
                    </dd>
                    <Meter value={emails.sent} of={plan.free_emails} warn={emails.beyond_free > 0} />
                    <p className="text-muted-foreground mt-2 text-xs">
                        {emails.beyond_free > 0
                            ? `${number(emails.beyond_free)} beyond the free emails: about ${euros(emails.cost)} so far this month (${euros(plan.price_per_thousand)} per 1,000, excl. VAT).`
                            : `Nothing to pay yet. Beyond the free emails: ${euros(plan.price_per_thousand)} per 1,000, excl. VAT.`}
                    </p>
                </div>
            </dl>

            {mail.domains.length > 0 && (
                <div className="overflow-x-auto rounded-xl border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
                            <tr>
                                <th className="px-3 py-2 font-medium">Domain</th>
                                <th className="px-3 py-2 font-medium">Status</th>
                                <th className="px-3 py-2 font-medium">Belongs to</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {mail.domains.map((domain) => {
                                const status = STATUS[domain.status] ?? { label: 'Unknown', tone: 'text-muted-foreground' };
                                return (
                                    <tr key={domain.name}>
                                        <td className="px-3 py-2">{domain.name}</td>
                                        <td className={cn('px-3 py-2', status.tone)}>{status.label}</td>
                                        <td className="px-3 py-2">
                                            {domain.platform ? (
                                                'MegaWerk (system mail)'
                                            ) : domain.organization ? (
                                                <Link href={route('platform.organizations.show', domain.organization.id)} className="hover:underline">
                                                    {domain.organization.name}
                                                </Link>
                                            ) : (
                                                <span className="text-muted-foreground">Not linked to a team</span>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}

/** The demo's limits for the server as a whole (config/demo.php). */
function DemoUse({ demo }: { demo: NonNullable<Props['demo']> }) {
    const rows: [string, string, number, number][] = [
        ['Teams', `${number(demo.teams)} of ${number(demo.team_limit)}`, demo.teams, demo.team_limit],
        ['Storage', `${formatBytes(demo.storage)} of ${formatBytes(demo.storage_limit)}`, demo.storage, demo.storage_limit],
        ['Meetings now', `${number(demo.meetings)} of ${number(demo.meeting_limit)}`, demo.meetings, demo.meeting_limit],
    ];

    return (
        <section className="space-y-3">
            <HeadingSmall title="Room in the demo" description="Sign-ups, uploads and new meetings wait when their limit is reached." />
            <dl className="grid gap-3 sm:grid-cols-3">
                {rows.map(([name, text, value, of]) => (
                    <div key={name} className="rounded-lg border p-3">
                        <dt className="text-muted-foreground text-xs">{name}</dt>
                        <dd className="font-medium tabular-nums">{text}</dd>
                        <Meter value={value} of={of} warn={value >= of * 0.8} full={value >= of} />
                    </div>
                ))}
            </dl>
        </section>
    );
}
