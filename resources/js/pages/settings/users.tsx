import HeadingSmall from '@/components/heading-small';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import AdminLayout from '@/layouts/admin/layout';
import AppLayout from '@/layouts/app-layout';
import { type SharedData } from '@/types';
import { Head, router, usePage } from '@inertiajs/react';
import { MoreVertical } from 'lucide-react';
import { useState } from 'react';

interface Person {
    id: number;
    name: string;
    email: string;
    role: 'owner' | 'admin' | 'member';
    suspended: boolean;
    last_sign_in: string | null;
    joined: string;
}

const ROLE_NAMES = { owner: 'Owner', admin: 'Admin', member: 'Member' };

/** Settings → Users: everyone in the organization, with their role, and suspend or delete. */
export default function Users({ people, me }: { people: Person[]; me: number }) {
    const { notice } = usePage<SharedData>().props;
    const [deleting, setDeleting] = useState<Person | null>(null);
    const [transferTo, setTransferTo] = useState<number>(me);
    const options = { preserveScroll: true };

    return (
        <AppLayout>
            <Head title="Users" />
            <AdminLayout>
                <div className="space-y-6">
                    <HeadingSmall title="Users" description="Everyone in your organization. Invite people from Organization." />
                    {notice && (
                        <p className="text-sm font-medium" role="status">
                            {notice}
                        </p>
                    )}
                    <div className="overflow-x-auto rounded-xl border">
                        <table className="w-full text-sm">
                            <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
                                <tr>
                                    <th className="px-3 py-2 font-medium">Person</th>
                                    <th className="px-3 py-2 font-medium">Role</th>
                                    <th className="px-3 py-2 font-medium">Status</th>
                                    <th className="px-3 py-2 font-medium">Last signed in</th>
                                    <th className="w-10" />
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {people.map((person) => {
                                    const changeable = person.role !== 'owner' && person.id !== me;
                                    return (
                                        <tr key={person.id} className={person.suspended ? 'text-muted-foreground' : ''}>
                                            <td className="px-3 py-2">
                                                {person.name}
                                                <span className="text-muted-foreground block text-xs">{person.email}</span>
                                            </td>
                                            <td className="px-3 py-2">
                                                {changeable ? (
                                                    <select
                                                        aria-label={`Role of ${person.name}`}
                                                        className="border-input h-8 rounded-md border bg-transparent px-2"
                                                        value={person.role}
                                                        onChange={(event) =>
                                                            router.put(route('users.role', person.id), { role: event.target.value }, options)
                                                        }
                                                    >
                                                        <option value="member">Member</option>
                                                        <option value="admin">Admin</option>
                                                    </select>
                                                ) : (
                                                    ROLE_NAMES[person.role]
                                                )}
                                            </td>
                                            <td className="px-3 py-2">{person.suspended ? 'Suspended' : 'Active'}</td>
                                            <td className="px-3 py-2 whitespace-nowrap">
                                                {person.last_sign_in
                                                    ? new Date(person.last_sign_in).toLocaleString(undefined, {
                                                          dateStyle: 'medium',
                                                          timeStyle: 'short',
                                                      })
                                                    : '—'}
                                            </td>
                                            <td className="px-1">
                                                {changeable && (
                                                    <DropdownMenu>
                                                        <DropdownMenuTrigger asChild>
                                                            <Button
                                                                variant="ghost"
                                                                size="icon"
                                                                className="size-8"
                                                                aria-label={`Options for ${person.name}`}
                                                            >
                                                                <MoreVertical />
                                                            </Button>
                                                        </DropdownMenuTrigger>
                                                        <DropdownMenuContent align="end">
                                                            <DropdownMenuItem
                                                                onSelect={() =>
                                                                    router.put(
                                                                        route('users.suspend', person.id),
                                                                        { suspended: !person.suspended },
                                                                        options,
                                                                    )
                                                                }
                                                            >
                                                                {person.suspended ? 'Restore' : 'Suspend'}
                                                            </DropdownMenuItem>
                                                            <DropdownMenuItem
                                                                onSelect={() => router.post(route('users.sign-out', person.id), {}, options)}
                                                            >
                                                                Sign out everywhere
                                                            </DropdownMenuItem>
                                                            <DropdownMenuItem asChild>
                                                                <a href={route('users.export', person.id)}>Download their data</a>
                                                            </DropdownMenuItem>
                                                            <DropdownMenuSeparator />
                                                            <DropdownMenuItem
                                                                className="text-red-600"
                                                                onSelect={() => {
                                                                    setTransferTo(me);
                                                                    setDeleting(person);
                                                                }}
                                                            >
                                                                Delete
                                                            </DropdownMenuItem>
                                                        </DropdownMenuContent>
                                                    </DropdownMenu>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            </AdminLayout>
            <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Delete {deleting?.name}?</DialogTitle>
                        <DialogDescription>
                            Their files and folders go to the person you choose. Their mail, calendars, contacts and tasks are deleted with their
                            account, unless they belong to another organization. Download their data first if you need it.
                        </DialogDescription>
                    </DialogHeader>
                    <label className="block text-sm">
                        <span className="mb-1 block font-medium">Give their files to</span>
                        <select
                            className="border-input h-9 w-full rounded-md border bg-transparent px-2"
                            value={transferTo}
                            onChange={(event) => setTransferTo(Number(event.target.value))}
                        >
                            {people
                                .filter((person) => person.id !== deleting?.id)
                                .map((person) => (
                                    <option key={person.id} value={person.id}>
                                        {person.name} ({person.email})
                                    </option>
                                ))}
                        </select>
                    </label>
                    <DialogFooter>
                        <Button variant="ghost" onClick={() => setDeleting(null)}>
                            Cancel
                        </Button>
                        <Button
                            variant="destructive"
                            onClick={() =>
                                deleting &&
                                router.delete(route('users.destroy', deleting.id), {
                                    data: { transfer_to: transferTo },
                                    ...options,
                                    onSuccess: () => setDeleting(null),
                                })
                            }
                        >
                            Delete
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
