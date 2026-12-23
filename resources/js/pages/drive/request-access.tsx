import { Button } from '@/components/ui/button';
import AppLayout from '@/layouts/app-layout';
import { type SharedData } from '@/types';
import { Head, router, usePage } from '@inertiajs/react';
import { Lock } from 'lucide-react';
import { useState } from 'react';

/** Opening something you can't: ask the owner for access (it doesn't say what it is). */
export default function RequestAccess({ itemId, canRequest, pending }: { itemId: string; canRequest: boolean; pending: boolean }) {
    const { auth, notice } = usePage<SharedData>().props;
    const [role, setRole] = useState('viewer');
    const [message, setMessage] = useState('');
    const [sending, setSending] = useState(false);
    const sent = pending || !!notice;

    return (
        <AppLayout>
            <Head title="You need access" />
            <main className="flex flex-1 items-start justify-center px-4 py-16">
                <div className="bg-background w-full max-w-md space-y-5 rounded-2xl border p-8 shadow-sm">
                    <Lock className="text-muted-foreground size-10" />
                    <div>
                        <h1 className="text-2xl font-normal">{sent ? 'Request sent' : 'You need access'}</h1>
                        <p className="text-muted-foreground mt-1 text-sm">
                            {sent
                                ? 'The owner has been asked. You’ll get an email when it’s shared with you.'
                                : canRequest
                                  ? 'Ask for access, or switch to an account that has it.'
                                  : 'This belongs to another organization. Ask its owner to share it with you, or switch to an account that has access.'}
                        </p>
                    </div>
                    {!sent && canRequest && (
                        <form
                            className="space-y-3"
                            onSubmit={(event) => {
                                event.preventDefault();
                                setSending(true);
                                router.post(
                                    route('drive.access-requests.store', itemId),
                                    { role, message },
                                    { preserveScroll: true, onFinish: () => setSending(false) },
                                );
                            }}
                        >
                            <label className="block text-sm">
                                <span className="mb-1 block font-medium">Access to ask for</span>
                                <select
                                    className="border-input h-9 w-full rounded-md border bg-transparent px-2 text-sm"
                                    value={role}
                                    onChange={(event) => setRole(event.target.value)}
                                >
                                    <option value="viewer">Viewer</option>
                                    <option value="commenter">Commenter</option>
                                    <option value="editor">Editor</option>
                                </select>
                            </label>
                            <label className="block text-sm">
                                <span className="mb-1 block font-medium">Message (optional)</span>
                                <textarea
                                    className="border-input w-full rounded-md border bg-transparent px-3 py-2 text-sm"
                                    rows={3}
                                    maxLength={1000}
                                    value={message}
                                    onChange={(event) => setMessage(event.target.value)}
                                />
                            </label>
                            <Button disabled={sending}>Request access</Button>
                        </form>
                    )}
                    <p className="text-muted-foreground border-t pt-4 text-xs">You’re signed in as {auth.user.email}.</p>
                </div>
            </main>
        </AppLayout>
    );
}
