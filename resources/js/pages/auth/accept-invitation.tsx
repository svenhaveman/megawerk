import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AuthLayout from '@/layouts/auth-layout';
import { Head, Link, useForm } from '@inertiajs/react';
import { LoaderCircle } from 'lucide-react';
import { FormEventHandler } from 'react';

interface Props {
    token: string;
    organization: string;
    email: string;
    hasAccount: boolean;
    signedInAs: string | null;
    canJoin: boolean;
}

export default function AcceptInvitation({ token, organization, email, hasAccount, signedInAs, canJoin }: Props) {
    const { data, setData, post, processing, errors, reset } = useForm({ name: '', password: '', password_confirmation: '' });

    const submit: FormEventHandler = (event) => {
        event.preventDefault();
        post(route('invitations.accept', token), { onFinish: () => reset('password', 'password_confirmation') });
    };

    const title = `Join ${organization}`;

    if (canJoin) {
        return (
            <AuthLayout title={title} description={`You're signed in as ${email}.`}>
                <Head title={title} />
                <Button asChild>
                    <Link method="post" href={route('invitations.join', token)} as="button">
                        Join {organization}
                    </Link>
                </Button>
            </AuthLayout>
        );
    }

    if (signedInAs) {
        return (
            <AuthLayout title={title} description={`This invitation is for ${email}, but you're signed in as ${signedInAs}.`}>
                <Head title={title} />
                <Button asChild variant="outline">
                    <Link method="post" href={route('logout')} as="button">
                        Log out and switch account
                    </Link>
                </Button>
            </AuthLayout>
        );
    }

    if (hasAccount) {
        return (
            <AuthLayout title={title} description={`You already have an account as ${email}. Log in, then open the invitation link again.`}>
                <Head title={title} />
                <Button asChild>
                    <Link href={route('login')}>Log in</Link>
                </Button>
            </AuthLayout>
        );
    }

    return (
        <AuthLayout title={title} description={`Create your account to join ${organization}.`}>
            <Head title={title} />
            <form className="grid gap-6" onSubmit={submit}>
                <div className="grid gap-2">
                    <Label htmlFor="email">Email address</Label>
                    <Input id="email" value={email} disabled />
                </div>
                <div className="grid gap-2">
                    <Label htmlFor="name">Your name</Label>
                    <Input id="name" required autoFocus autoComplete="name" value={data.name} onChange={(e) => setData('name', e.target.value)} />
                    <InputError message={errors.name} />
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
                    />
                </div>
                <Button disabled={processing}>
                    {processing && <LoaderCircle className="size-4 animate-spin" />}
                    Join {organization}
                </Button>
            </form>
        </AuthLayout>
    );
}
