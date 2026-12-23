import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AuthLayout from '@/layouts/auth-layout';
import { Head, useForm } from '@inertiajs/react';
import { useState } from 'react';

/** After the password: the code from the authenticator app, or a recovery code. */
export default function TwoFactorChallenge() {
    const [recovery, setRecovery] = useState(false);
    const form = useForm({ code: '', recovery_code: '' });

    return (
        <AuthLayout
            title="2-step verification"
            description={recovery ? 'Type one of your recovery codes.' : 'Open your authenticator app and type the 6-digit code for MegaWerk.'}
        >
            <Head title="2-step verification" />
            <form
                className="space-y-6"
                onSubmit={(event) => {
                    event.preventDefault();
                    form.post(route('two-factor.verify'), { onFinish: () => form.reset() });
                }}
            >
                <div className="grid gap-2">
                    <Label htmlFor="code">{recovery ? 'Recovery code' : 'Code'}</Label>
                    {recovery ? (
                        <Input
                            id="code"
                            autoFocus
                            autoComplete="off"
                            value={form.data.recovery_code}
                            onChange={(event) => form.setData('recovery_code', event.target.value)}
                        />
                    ) : (
                        <Input
                            id="code"
                            autoFocus
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            placeholder="123456"
                            value={form.data.code}
                            onChange={(event) => form.setData('code', event.target.value)}
                        />
                    )}
                    <InputError message={form.errors.code ?? form.errors.recovery_code} />
                </div>
                <Button className="w-full" disabled={form.processing}>
                    Sign in
                </Button>
                <button
                    type="button"
                    className="text-muted-foreground w-full text-center text-sm underline-offset-4 hover:underline"
                    onClick={() => {
                        setRecovery(!recovery);
                        form.reset();
                    }}
                >
                    {recovery ? 'Use the code from your app' : 'Lost your phone? Use a recovery code'}
                </button>
            </form>
        </AuthLayout>
    );
}
