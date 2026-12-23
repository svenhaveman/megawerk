import HeadingSmall from '@/components/heading-small';
import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { requestJson } from '@/lib/drive';
import { router } from '@inertiajs/react';
import { ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

/** Settings → Password and security: 2-step verification with an authenticator app, and recovery codes. */
export function TwoFactorSettings({ enabled, codesLeft, required }: { enabled: boolean; codesLeft: number; required: boolean }) {
    const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
    const [qr, setQr] = useState<string | null>(null);
    const [code, setCode] = useState('');
    const [codes, setCodes] = useState<string[] | null>(null);
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (setup) QRCode.toDataURL(setup.uri, { margin: 1, width: 192 }).then(setQr, () => setQr(null));
    }, [setup]);

    const fail = (reason: unknown) =>
        setError(
            (reason as Error & { errors?: Record<string, string[]> }).errors
                ? Object.values((reason as { errors: Record<string, string[]> }).errors)[0][0]
                : (reason as Error).message,
        );

    return (
        <div className="space-y-4" id="two-factor">
            <HeadingSmall
                title="2-step verification"
                description="After your password, a code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, 1Password, Aegis…)."
            />
            {codes ? (
                <div className="space-y-3 rounded-xl border p-4">
                    <p className="text-sm font-medium">Keep these recovery codes somewhere safe. Each works once, if you lose your phone.</p>
                    <ul className="grid grid-cols-2 gap-1 font-mono text-sm">
                        {codes.map((each) => (
                            <li key={each}>{each}</li>
                        ))}
                    </ul>
                    <Button variant="outline" onClick={() => (setCodes(null), router.reload())}>
                        I’ve saved them
                    </Button>
                </div>
            ) : enabled ? (
                <div className="space-y-3">
                    <p className="flex items-center gap-2 text-sm">
                        <ShieldCheck className="size-4 text-green-600" /> On. {codesLeft} recovery {codesLeft === 1 ? 'code' : 'codes'} left.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                        <Input
                            type="password"
                            placeholder="Your password"
                            aria-label="Your password"
                            className="w-56"
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                        />
                        <Button
                            variant="outline"
                            onClick={() =>
                                requestJson<{ recovery_codes: string[] }>('POST', route('two-factor.recovery-codes'), { password }).then(
                                    (data) => (setCodes(data.recovery_codes), setPassword('')),
                                    fail,
                                )
                            }
                        >
                            New recovery codes
                        </Button>
                        {!required && (
                            <Button
                                variant="ghost"
                                onClick={() =>
                                    router.delete(route('two-factor.destroy'), {
                                        data: { password },
                                        preserveScroll: true,
                                        onError: (errors) => setError(Object.values(errors)[0]),
                                    })
                                }
                            >
                                Turn off
                            </Button>
                        )}
                    </div>
                    {required && <p className="text-muted-foreground text-xs">Your organization requires 2-step verification.</p>}
                </div>
            ) : setup ? (
                <div className="space-y-3 rounded-xl border p-4">
                    <p className="text-sm">Scan this with your authenticator app, then type the 6-digit code it shows.</p>
                    {qr && <img src={qr} alt="QR code for your authenticator app" className="size-48 rounded-md border" />}
                    <p className="text-muted-foreground text-xs">
                        Can’t scan it? Enter this key: <code className="font-mono select-all">{setup.secret.match(/.{1,4}/g)?.join(' ')}</code>
                    </p>
                    <form
                        className="flex items-center gap-2"
                        onSubmit={(event) => {
                            event.preventDefault();
                            setError(null);
                            requestJson<{ recovery_codes: string[] }>('POST', route('two-factor.confirm'), { code }).then(
                                (data) => (setCodes(data.recovery_codes), setSetup(null)),
                                fail,
                            );
                        }}
                    >
                        <Input
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            placeholder="123456"
                            aria-label="Code"
                            className="w-32"
                            value={code}
                            onChange={(event) => setCode(event.target.value)}
                        />
                        <Button>Turn on</Button>
                    </form>
                </div>
            ) : (
                <Button onClick={() => requestJson<{ secret: string; uri: string }>('POST', route('two-factor.start')).then(setSetup, fail)}>
                    Set up 2-step verification
                </Button>
            )}
            <InputError message={error ?? undefined} />
        </div>
    );
}
