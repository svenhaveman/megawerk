import HeadingSmall from '@/components/heading-small';
import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import AdminLayout from '@/layouts/admin/layout';
import AppLayout from '@/layouts/app-layout';
import { type SharedData } from '@/types';
import { Head, router, useForm, usePage } from '@inertiajs/react';
import { Trash2, Users } from 'lucide-react';
import { useState } from 'react';

interface Group {
    id: string;
    name: string;
    address: string | null;
    description: string | null;
    members: number[];
}

interface Person {
    id: number;
    name: string;
    email: string;
}

/** Settings → Groups: a mail address that reaches a team, and a way to share files with all of them. */
export default function Groups({ groups, people, domain }: { groups: Group[]; people: Person[]; domain: string }) {
    const { notice } = usePage<SharedData>().props;
    const form = useForm({ name: '', address: '', description: '' });
    const [open, setOpen] = useState<string | null>(null);

    return (
        <AppLayout>
            <Head title="Groups" />
            <AdminLayout>
                <div className="space-y-6">
                    <HeadingSmall
                        title="Groups"
                        description="Mail to a group's address reaches everyone in it, and sharing with a group shares with each of them, as they join and leave."
                    />
                    {notice && (
                        <p className="text-sm font-medium" role="status">
                            {notice}
                        </p>
                    )}
                    <form
                        className="grid gap-3 rounded-xl border p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
                        onSubmit={(event) => {
                            event.preventDefault();
                            form.post(route('groups.store'), { preserveScroll: true, onSuccess: () => form.reset() });
                        }}
                    >
                        <label className="text-sm">
                            <span className="mb-1 block font-medium">Name</span>
                            <Input
                                value={form.data.name}
                                onChange={(event) => form.setData('name', event.target.value)}
                                placeholder="Sales team"
                                required
                            />
                            <InputError message={form.errors.name} />
                        </label>
                        <label className="text-sm">
                            <span className="mb-1 block font-medium">Address (optional)</span>
                            <span className="flex items-center gap-1">
                                <Input
                                    value={form.data.address}
                                    onChange={(event) => form.setData('address', event.target.value)}
                                    placeholder="sales"
                                />
                                <span className="text-muted-foreground whitespace-nowrap">@{domain}</span>
                            </span>
                            <InputError message={form.errors.address} />
                        </label>
                        <Button disabled={form.processing}>Create group</Button>
                    </form>

                    {groups.length === 0 ? (
                        <p className="text-muted-foreground text-sm">No groups yet.</p>
                    ) : (
                        <ul className="divide-y rounded-xl border">
                            {groups.map((group) => (
                                <li key={group.id} className="p-4">
                                    <div className="flex items-center gap-3">
                                        <Users className="text-muted-foreground size-5" />
                                        <div className="min-w-0 flex-1">
                                            <p className="font-medium">{group.name}</p>
                                            <p className="text-muted-foreground text-xs">
                                                {group.address ?? 'No address'} · {group.members.length}{' '}
                                                {group.members.length === 1 ? 'person' : 'people'}
                                            </p>
                                        </div>
                                        <Button variant="outline" size="sm" onClick={() => setOpen(open === group.id ? null : group.id)}>
                                            {open === group.id ? 'Done' : 'Members'}
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            aria-label={`Delete ${group.name}`}
                                            onClick={() =>
                                                confirm(`Delete “${group.name}”? Anything shared with it is no longer shared with its members.`) &&
                                                router.delete(route('groups.destroy', group.id), { preserveScroll: true })
                                            }
                                        >
                                            <Trash2 />
                                        </Button>
                                    </div>
                                    {open === group.id && (
                                        <ul className="mt-3 grid gap-1 sm:grid-cols-2" aria-label={`Members of ${group.name}`}>
                                            {people.map((person) => (
                                                <li key={person.id}>
                                                    <label className="flex items-center gap-2 text-sm">
                                                        <input
                                                            type="checkbox"
                                                            checked={group.members.includes(person.id)}
                                                            onChange={(event) =>
                                                                router.put(
                                                                    route('groups.members', group.id),
                                                                    {
                                                                        members: event.target.checked
                                                                            ? [...group.members, person.id]
                                                                            : group.members.filter((id) => id !== person.id),
                                                                    },
                                                                    { preserveScroll: true },
                                                                )
                                                            }
                                                        />
                                                        {person.name} <span className="text-muted-foreground truncate text-xs">{person.email}</span>
                                                    </label>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </AdminLayout>
        </AppLayout>
    );
}
