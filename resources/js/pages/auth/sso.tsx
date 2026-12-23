import { type SharedData } from '@/types';
import { Head, useForm, usePage } from '@inertiajs/react';
import { LoaderCircle } from 'lucide-react';
import { type FormEventHandler } from 'react';

import InputError from '@/components/input-error';
import TextLink from '@/components/text-link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AuthLayout from '@/layouts/auth-layout';

/** Sign in through your organization's identity provider: your address says which one. */
export default function Sso() {
    const { site } = usePage<SharedData>().props;
    const { data, setData, post, processing, errors } = useForm({ email: '' });
    const submit: FormEventHandler = (event) => {
        event.preventDefault();
        post(route('sso.store'));
    };

    return (
        <AuthLayout
            title={site?.sso ? `Sign in to ${site.name}` : 'Sign in with SSO'}
            description={site?.sso ? `${site.name}’s sign-in page takes it from here` : "Your organization's sign-in page takes it from here"}
        >
            <Head title="Sign in with SSO" />
            <form className="flex flex-col gap-6" onSubmit={submit}>
                <div className="grid gap-2">
                    <Label htmlFor="email">Work email{site?.sso && <span className="text-muted-foreground font-normal"> (optional)</span>}</Label>
                    <Input
                        id="email"
                        type="email"
                        required={!site?.sso}
                        autoFocus
                        autoComplete="email"
                        value={data.email}
                        onChange={(event) => setData('email', event.target.value)}
                        placeholder="you@company.com"
                    />
                    <InputError message={errors.email} />
                </div>
                <Button type="submit" className="w-full" disabled={processing}>
                    {processing && <LoaderCircle className="h-4 w-4 animate-spin" />}
                    Continue
                </Button>
                <div className="text-muted-foreground text-center text-sm">
                    <TextLink href={route('login')}>Sign in with a password</TextLink>
                </div>
            </form>
        </AuthLayout>
    );
}
