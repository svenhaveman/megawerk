import HeadingSmall from '@/components/heading-small';
import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useForm } from '@inertiajs/react';
import { Monitor } from 'lucide-react';

export interface Device {
    id: string;
    label: string;
    ip: string | null;
    last_active: string;
    current: boolean;
}

/** Settings → Password and security: where you're signed in, and signing out everywhere else. */
export function DeviceList({ devices }: { devices: Device[] }) {
    const form = useForm({ password: '' });

    return (
        <div className="space-y-4">
            <HeadingSmall title="Your devices" description="Where you're signed in to MegaWerk now." />
            <ul className="divide-y rounded-xl border">
                {devices.map((device) => (
                    <li key={device.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                        <Monitor className="text-muted-foreground size-5" />
                        <span className="min-w-0 flex-1">
                            <span className="block font-medium">
                                {device.label} {device.current && <span className="text-xs font-normal text-green-700">· This device</span>}
                            </span>
                            <span className="text-muted-foreground block text-xs">
                                {device.ip ?? ''} · last active{' '}
                                {new Date(device.last_active).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                            </span>
                        </span>
                    </li>
                ))}
            </ul>
            {devices.some((device) => !device.current) && (
                <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={(event) => {
                        event.preventDefault();
                        form.post(route('devices.sign-out'), { preserveScroll: true, onSuccess: () => form.reset() });
                    }}
                >
                    <Input
                        type="password"
                        placeholder="Your password"
                        aria-label="Your password"
                        className="w-56"
                        value={form.data.password}
                        onChange={(event) => form.setData('password', event.target.value)}
                    />
                    <Button variant="outline" disabled={form.processing}>
                        Sign out of other devices
                    </Button>
                    <InputError message={form.errors.password} />
                </form>
            )}
        </div>
    );
}
