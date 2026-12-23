import { Head, useForm } from '@inertiajs/react';
import { Check, LoaderCircle, X } from 'lucide-react';
import { FormEventHandler, useEffect, useState } from 'react';

import InputError from '@/components/input-error';
import TextLink from '@/components/text-link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AuthLayout from '@/layouts/auth-layout';
import { requestJson } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { type Demo } from '@/types';

type RegisterForm = {
    organization: string;
    team: string;
    name: string;
    mailbox: string;
    email: string;
    password: string;
    password_confirmation: string;
};

interface Props {
    demo: Demo | null;
    /** Several organizations: the domain team addresses sit under. */
    cloudDomain: string | null;
    /** Self-hosted: the one domain everyone's address is on. */
    mailDomain: string | null;
}

/** As the server makes them: lower case, accents dropped, anything else a hyphen. */
const slug = (text: string, separator: string, max: number) =>
    text
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, separator)
        .slice(0, max)
        .replace(new RegExp(`^\\${separator}+|\\${separator}+$`, 'g'), '');

type Availability = { team: string; valid: boolean; available: boolean; suggestion: string | null };

export default function Register({ demo, cloudDomain, mailDomain }: Props) {
    const { data, setData, post, processing, errors, reset } = useForm<RegisterForm>({
        organization: '',
        team: '',
        name: '',
        mailbox: '',
        email: '',
        password: '',
        password_confirmation: '',
    });
    // The addresses follow the team's and your name until you change them yourself.
    const [teamTouched, setTeamTouched] = useState(false);
    const [mailboxTouched, setMailboxTouched] = useState(false);
    const [availability, setAvailability] = useState<Availability | null>(null);

    const domain = cloudDomain ? `${data.team || 'yourteam'}.${cloudDomain}` : mailDomain;

    useEffect(() => {
        if (!cloudDomain || !data.team) return setAvailability(null);
        const timer = window.setTimeout(() => {
            requestJson<Availability>('GET', route('register.address', { team: data.team }))
                .then(setAvailability)
                .catch(() => setAvailability(null));
        }, 300);
        return () => window.clearTimeout(timer);
    }, [cloudDomain, data.team]);
    const checked = availability?.team === data.team ? availability : null;

    const changeOrganization = (organization: string) => {
        setData((current) => ({ ...current, organization, team: !cloudDomain || teamTouched ? current.team : slug(organization, '-', 40) }));
    };
    const changeName = (name: string) => {
        setData((current) => ({ ...current, name, mailbox: mailboxTouched ? current.mailbox : slug(name.trim().split(/\s+/)[0] ?? '', '.', 64) }));
    };

    const submit: FormEventHandler = (e) => {
        e.preventDefault();
        post(route('register'), {
            onFinish: () => reset('password', 'password_confirmation'),
        });
    };

    return (
        <AuthLayout
            title={demo ? 'Try the demo' : 'Create your workspace'}
            description={
                demo
                    ? `Make up a team and look around. Everything in it is deleted after ${demo.days} days, so don’t put anything real in it.`
                    : 'Set up MegaWerk for your company or team. You can invite the others next.'
            }
        >
            <Head title="Register" />
            <form className="flex flex-col gap-6" onSubmit={submit}>
                <div className="grid gap-6">
                    <div className="grid gap-2">
                        <Label htmlFor="organization">Company or team name</Label>
                        <Input
                            id="organization"
                            type="text"
                            required
                            autoFocus
                            autoComplete="organization"
                            value={data.organization}
                            onChange={(e) => changeOrganization(e.target.value)}
                            disabled={processing}
                            placeholder="Acme B.V."
                        />
                        <InputError message={errors.organization} />
                    </div>

                    {cloudDomain && (
                        <div className="grid gap-2">
                            <Label htmlFor="team">Your team’s address</Label>
                            <AddressInput
                                id="team"
                                value={data.team}
                                onChange={(team) => (setTeamTouched(true), setData('team', team.toLowerCase()))}
                                placeholder="acme"
                                suffix={`.${cloudDomain}`}
                                disabled={processing}
                            />
                            {errors.team ? (
                                <InputError message={errors.team} />
                            ) : checked && !checked.valid ? (
                                <p className="text-destructive text-sm">Use letters, numbers and hyphens (not at the start or end).</p>
                            ) : checked && !checked.available ? (
                                <p className="text-destructive flex flex-wrap items-center gap-x-1 text-sm">
                                    <X className="size-4" /> Already taken.
                                    {checked.suggestion && (
                                        <button
                                            type="button"
                                            className="font-medium underline underline-offset-4"
                                            onClick={() => (setTeamTouched(true), setData('team', checked.suggestion!))}
                                        >
                                            Use {checked.suggestion}
                                        </button>
                                    )}
                                </p>
                            ) : checked?.available ? (
                                <p className="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400">
                                    <Check className="size-4" /> Available
                                </p>
                            ) : (
                                <p className="text-muted-foreground text-sm">Everyone you invite gets a mail address on it.</p>
                            )}
                        </div>
                    )}

                    <div className="grid gap-2">
                        <Label htmlFor="name">Your name</Label>
                        <Input
                            id="name"
                            type="text"
                            required
                            autoComplete="name"
                            value={data.name}
                            onChange={(e) => changeName(e.target.value)}
                            disabled={processing}
                            placeholder="Full name"
                        />
                        <InputError message={errors.name} />
                    </div>

                    <div className="grid gap-2">
                        <Label htmlFor="mailbox">Your new mail address</Label>
                        <AddressInput
                            id="mailbox"
                            value={data.mailbox}
                            onChange={(mailbox) => (setMailboxTouched(true), setData('mailbox', mailbox.toLowerCase()))}
                            placeholder="name"
                            suffix={`@${domain}`}
                            disabled={processing}
                        />
                        <InputError message={errors.mailbox} />
                    </div>

                    <div className="grid gap-2">
                        <Label htmlFor="email">Email you sign in with</Label>
                        <Input
                            id="email"
                            type="email"
                            required
                            autoComplete="email"
                            value={data.email}
                            onChange={(e) => setData('email', e.target.value)}
                            disabled={processing}
                            placeholder="you@example.com"
                        />
                        {errors.email ? (
                            <InputError message={errors.email} />
                        ) : (
                            <p className="text-muted-foreground text-sm">An address you already have: we send password resets here.</p>
                        )}
                    </div>

                    <div className="grid gap-2">
                        <Label htmlFor="password">Password</Label>
                        <Input
                            id="password"
                            type="password"
                            required
                            autoComplete="new-password"
                            value={data.password}
                            onChange={(e) => setData('password', e.target.value)}
                            disabled={processing}
                            placeholder="Password"
                        />
                        <InputError message={errors.password} />
                    </div>

                    <div className="grid gap-2">
                        <Label htmlFor="password_confirmation">Confirm password</Label>
                        <Input
                            id="password_confirmation"
                            type="password"
                            required
                            autoComplete="new-password"
                            value={data.password_confirmation}
                            onChange={(e) => setData('password_confirmation', e.target.value)}
                            disabled={processing}
                            placeholder="Confirm password"
                        />
                        <InputError message={errors.password_confirmation} />
                    </div>

                    {demo && (
                        <p className="bg-muted text-muted-foreground rounded-md px-3 py-2 text-sm">
                            On the demo, your new address mails with everyone else on the demo, not with the outside world.
                        </p>
                    )}

                    <Button type="submit" className="w-full" disabled={processing}>
                        {processing && <LoaderCircle className="h-4 w-4 animate-spin" />}
                        Create account
                    </Button>
                </div>

                <div className="text-muted-foreground text-center text-sm">
                    Already have an account? <TextLink href={route('login')}>Log in</TextLink>
                </div>
            </form>
        </AuthLayout>
    );
}

/** A text field with the rest of the address after it, like acme | .example.com. */
function AddressInput({
    id,
    value,
    onChange,
    placeholder,
    suffix,
    disabled,
}: {
    id: string;
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    suffix: string;
    disabled: boolean;
}) {
    return (
        <div
            className={cn(
                'border-input focus-within:border-ring focus-within:ring-ring/50 flex h-9 w-full min-w-0 items-center rounded-md border shadow-xs transition-[color,box-shadow] focus-within:ring-[3px]',
                disabled && 'opacity-50',
            )}
        >
            <input
                id={id}
                type="text"
                required
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                disabled={disabled}
                placeholder={placeholder}
                className="placeholder:text-muted-foreground h-full min-w-16 flex-1 bg-transparent px-3 text-base outline-none md:text-sm"
            />
            <span className="text-muted-foreground max-w-[60%] truncate pr-3 text-sm" title={suffix}>
                {suffix}
            </span>
        </div>
    );
}
