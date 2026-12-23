import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { requestJson } from '@/lib/drive';
import { type ForwardingAddress } from '@/lib/mail';
import { router } from '@inertiajs/react';
import { Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

const KEEP = [
    { value: 'keep', label: 'keep MegaWerk’s copy in the Inbox' },
    { value: 'read', label: 'mark MegaWerk’s copy as read' },
    { value: 'archive', label: 'archive MegaWerk’s copy' },
    { value: 'trash', label: 'delete MegaWerk’s copy' },
];

/** Mail settings → Forwarding: confirmed addresses, and forwarding every incoming message to one of them. */
export function ForwardingSettings({
    addresses,
    forwardTo,
    forwardKeep,
}: {
    addresses: ForwardingAddress[];
    forwardTo: string | null;
    forwardKeep: string;
}) {
    const [address, setAddress] = useState('');
    const [target, setTarget] = useState(forwardTo ?? '');
    const [keep, setKeep] = useState(forwardKeep);
    const [message, setMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const confirmed = addresses.filter((each) => each.verified_at);

    const add = async (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        try {
            await requestJson('POST', route('mail.forwarding.store'), { address: address.trim() });
            setMessage(`We sent a confirmation link to ${address.trim()}. Forwarding starts once it’s confirmed there.`);
            setAddress('');
            router.reload({ only: ['forwarding'] });
        } catch (failure) {
            setError((failure as Error).message);
        }
    };
    const save = async () => {
        setError(null);
        try {
            await requestJson('PUT', route('mail.settings.update'), { forward_to: target || null, forward_keep: keep });
            setMessage(target ? `Incoming mail is forwarded to ${target}.` : 'Forwarding is off.');
            router.reload({ only: ['settings'] });
        } catch (failure) {
            setError((failure as Error).message);
        }
    };

    return (
        <div className="max-h-[65vh] space-y-5 overflow-y-auto pr-1">
            <section className="space-y-2">
                <h3 className="text-sm font-medium">Forwarding addresses</h3>
                <p className="text-muted-foreground text-sm">
                    The owner of an address confirms it first. Confirmed ones can be used here and in filters.
                </p>
                <ul className="space-y-1">
                    {addresses.map((each) => (
                        <li key={each.id} className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
                            <span className="min-w-0 flex-1 truncate">{each.address}</span>
                            <span className={each.verified_at ? 'text-xs text-green-700 dark:text-green-400' : 'text-muted-foreground text-xs'}>
                                {each.verified_at ? 'Confirmed' : 'Waiting for confirmation'}
                            </span>
                            <button
                                type="button"
                                aria-label={`Remove ${each.address}`}
                                className="text-muted-foreground rounded p-1 hover:bg-black/5"
                                onClick={() =>
                                    requestJson('DELETE', route('mail.forwarding.destroy', each.id)).then(() =>
                                        router.reload({ only: ['forwarding', 'settings', 'filters'] }),
                                    )
                                }
                            >
                                <Trash2 className="size-4" />
                            </button>
                        </li>
                    ))}
                </ul>
                <form onSubmit={add} className="flex gap-2">
                    <Input
                        type="email"
                        aria-label="Forwarding address"
                        placeholder="Add a forwarding address"
                        value={address}
                        onChange={(event) => setAddress(event.target.value)}
                    />
                    <Button disabled={!address.trim()}>Add</Button>
                </form>
            </section>
            <section className="space-y-2">
                <h3 className="text-sm font-medium">Forward incoming mail</h3>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span>Forward a copy of incoming mail to</span>
                    <select
                        aria-label="Forward to"
                        className="border-input bg-background rounded-md border px-2 py-1"
                        value={target}
                        onChange={(event) => setTarget(event.target.value)}
                    >
                        <option value="">nobody (forwarding off)</option>
                        {confirmed.map((each) => (
                            <option key={each.id} value={each.address}>
                                {each.address}
                            </option>
                        ))}
                    </select>
                    <span>and</span>
                    <select
                        aria-label="MegaWerk’s copy"
                        className="border-input bg-background rounded-md border px-2 py-1"
                        value={keep}
                        disabled={!target}
                        onChange={(event) => setKeep(event.target.value)}
                    >
                        {KEEP.map((each) => (
                            <option key={each.value} value={each.value}>
                                {each.label}
                            </option>
                        ))}
                    </select>
                </div>
                <Button variant="outline" onClick={() => void save()}>
                    Save forwarding
                </Button>
            </section>
            {message && <p className="text-muted-foreground text-sm">{message}</p>}
            {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
    );
}
