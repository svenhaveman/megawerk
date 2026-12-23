import InputError from '@/components/input-error';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useInitials } from '@/hooks/use-initials';
import { requestJson, type Role } from '@/lib/drive';
import { type SharedData } from '@/types';
import { usePage } from '@inertiajs/react';
import { Building2, Check, Globe, Link2, Lock, UsersRound } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';

type ShareRole = Exclude<Role, 'owner'>;

interface Person {
    id: number;
    name: string;
    email: string;
}

interface Sharing {
    url: string;
    canShare: boolean;
    organization: string | null;
    owner: Person;
    people: (Person & { role: ShareRole })[];
    /** Groups it's shared with; each member has access. */
    groups: { id: string; name: string; address: string | null; role: ShareRole; count: number }[];
    linkRole: ShareRole | null;
    /** The link for anyone (no account needed), when the item has one. */
    publicUrl: string | null;
    /** Whether this item may be shared with anyone (not on the demo, or when an admin switched it off). */
    canPublish: boolean;
    members: { name: string; email: string }[];
}

const roles: { value: ShareRole; label: string }[] = [
    { value: 'viewer', label: 'Viewer' },
    { value: 'commenter', label: 'Commenter' },
    { value: 'editor', label: 'Editor' },
];

const REMOVE = 'remove';

interface Props {
    item: { id: string; name: string } | null;
    onClose: () => void;
}

export function ShareDialog({ item, onClose }: Props) {
    const { auth } = usePage<SharedData>().props;
    const initials = useInitials();
    const [sharing, setSharing] = useState<Sharing | null>(null);
    const [email, setEmail] = useState('');
    const [role, setRole] = useState<ShareRole>('editor');
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        setSharing(null);
        setError(null);
        setCopied(false);
        if (item) requestJson<Sharing>('GET', route('drive.sharing.show', item.id)).then(setSharing, (e) => setError(e.message));
    }, [item]);

    const run = async (request: Promise<Sharing>) => {
        setBusy(true);
        setError(null);
        try {
            setSharing(await request);
            return true;
        } catch (e) {
            setError((e as Error).message);
            return false;
        } finally {
            setBusy(false);
        }
    };

    const add = async (event: FormEvent) => {
        event.preventDefault();
        if (await run(requestJson('POST', route('drive.sharing.store', item!.id), { email, role }))) setEmail('');
    };

    const changeRole = (person: Person, value: string) =>
        value === REMOVE
            ? run(requestJson('DELETE', route('drive.sharing.destroy', [item!.id, person.id])))
            : run(requestJson('PATCH', route('drive.sharing.update', [item!.id, person.id]), { role: value }));

    const copy = async () => {
        await navigator.clipboard.writeText(sharing!.publicUrl ?? sharing!.url);
        setCopied(true);
    };

    const personRow = (person: Person, trailing: React.ReactNode) => (
        <li key={person.id} className="flex items-center gap-3 py-2">
            <Avatar className="size-9">
                <AvatarFallback className="bg-primary/15 text-primary text-sm">{initials(person.name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-medium">
                    {person.name} {person.id === auth.user.id && <span className="text-muted-foreground font-normal">(you)</span>}
                </p>
                <p className="text-muted-foreground truncate">{person.email}</p>
            </div>
            {trailing}
        </li>
    );

    const organization = sharing?.organization ?? 'your organization';

    return (
        <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="gap-5 rounded-2xl sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle className="truncate pr-6 text-xl font-normal">Share “{item?.name}”</DialogTitle>
                    <DialogDescription className="sr-only">Choose who can open this and what they can do.</DialogDescription>
                </DialogHeader>

                {!sharing ? (
                    <p className="text-muted-foreground py-6 text-center text-sm">{error ?? 'Loading…'}</p>
                ) : (
                    <>
                        {sharing.canShare && (
                            <form onSubmit={add} className="space-y-1">
                                <div className="flex gap-2">
                                    {/* Plain text: a group can be added by its name too, not only by an address. */}
                                    <Input
                                        type="text"
                                        list="share-members"
                                        required
                                        autoComplete="off"
                                        value={email}
                                        onChange={(event) => setEmail(event.target.value)}
                                        placeholder={`Add people or groups from ${organization}`}
                                        aria-label="Email address or group"
                                        className="h-10"
                                    />
                                    <datalist id="share-members">
                                        {sharing.members.map((member) => (
                                            <option key={member.email} value={member.email}>
                                                {member.name}
                                            </option>
                                        ))}
                                    </datalist>
                                    <Select value={role} onValueChange={(value) => setRole(value as ShareRole)}>
                                        <SelectTrigger className="h-10 w-32" aria-label="Role">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {roles.map((option) => (
                                                <SelectItem key={option.value} value={option.value}>
                                                    {option.label}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <Button disabled={busy || !email} className="h-10 rounded-full px-5">
                                        Share
                                    </Button>
                                </div>
                                <InputError message={error ?? undefined} />
                            </form>
                        )}

                        <section>
                            <h3 className="text-sm font-medium">People with access</h3>
                            <ul className="max-h-60 overflow-y-auto">
                                {personRow(sharing.owner, <span className="text-muted-foreground text-sm">Owner</span>)}
                                {(sharing.groups ?? []).map((group) => (
                                    <li key={group.id} className="flex items-center gap-3 py-2">
                                        <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-full">
                                            <UsersRound className="size-4" />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm">{group.name}</span>
                                            <span className="text-muted-foreground block truncate text-xs">
                                                {group.address ?? 'Group'} · {group.count} {group.count === 1 ? 'person' : 'people'}
                                            </span>
                                        </span>
                                        {sharing.canShare ? (
                                            <Select
                                                value={group.role}
                                                disabled={busy}
                                                onValueChange={(value) =>
                                                    run(
                                                        value === REMOVE
                                                            ? requestJson('DELETE', route('drive.sharing.groups.destroy', [item!.id, group.id]))
                                                            : requestJson('PATCH', route('drive.sharing.groups.update', [item!.id, group.id]), {
                                                                  role: value,
                                                              }),
                                                    )
                                                }
                                            >
                                                <SelectTrigger
                                                    className="h-8 w-auto gap-1 border-none shadow-none"
                                                    aria-label={`Role for ${group.name}`}
                                                >
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent align="end">
                                                    {roles.map((option) => (
                                                        <SelectItem key={option.value} value={option.value}>
                                                            {option.label}
                                                        </SelectItem>
                                                    ))}
                                                    <SelectSeparator />
                                                    <SelectItem value={REMOVE}>Remove access</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        ) : (
                                            <span className="text-muted-foreground text-sm capitalize">{group.role}</span>
                                        )}
                                    </li>
                                ))}
                                {sharing.people.map((person) =>
                                    personRow(
                                        person,
                                        sharing.canShare || person.id === auth.user.id ? (
                                            <Select value={person.role} onValueChange={(value) => changeRole(person, value)} disabled={busy}>
                                                <SelectTrigger
                                                    className="h-8 w-auto gap-1 border-none shadow-none"
                                                    aria-label={`Role for ${person.name}`}
                                                >
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent align="end">
                                                    {sharing.canShare &&
                                                        roles.map((option) => (
                                                            <SelectItem key={option.value} value={option.value}>
                                                                {option.label}
                                                            </SelectItem>
                                                        ))}
                                                    {!sharing.canShare && (
                                                        <SelectItem value={person.role}>
                                                            {roles.find((r) => r.value === person.role)?.label}
                                                        </SelectItem>
                                                    )}
                                                    <SelectSeparator />
                                                    <SelectItem value={REMOVE}>Remove access</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        ) : (
                                            <span className="text-muted-foreground text-sm capitalize">{person.role}</span>
                                        ),
                                    ),
                                )}
                            </ul>
                        </section>

                        <section>
                            <h3 className="mb-2 text-sm font-medium">General access</h3>
                            <div className="flex items-center gap-3">
                                <span className="bg-muted flex size-9 shrink-0 items-center justify-center rounded-full">
                                    {sharing.publicUrl ? (
                                        <Globe className="size-4" />
                                    ) : sharing.linkRole ? (
                                        <Building2 className="size-4" />
                                    ) : (
                                        <Lock className="size-4" />
                                    )}
                                </span>
                                <div className="min-w-0 flex-1">
                                    {sharing.canShare ? (
                                        <Select
                                            value={sharing.publicUrl ? 'anyone' : sharing.linkRole ? 'organization' : 'restricted'}
                                            onValueChange={(value) =>
                                                run(
                                                    requestJson('PATCH', route('drive.sharing.link', item!.id), {
                                                        link_role: value === 'restricted' ? null : (sharing.linkRole ?? 'viewer'),
                                                        public: value === 'anyone',
                                                    }),
                                                )
                                            }
                                        >
                                            <SelectTrigger
                                                className="-ml-3 h-8 w-auto gap-1 border-none font-medium shadow-none"
                                                aria-label="General access"
                                            >
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="restricted">Restricted</SelectItem>
                                                <SelectItem value="organization">{organization}</SelectItem>
                                                <SelectItem value="anyone" disabled={!sharing.canPublish && !sharing.publicUrl}>
                                                    Anyone with the link
                                                </SelectItem>
                                            </SelectContent>
                                        </Select>
                                    ) : (
                                        <p className="text-sm font-medium">
                                            {sharing.publicUrl ? 'Anyone with the link' : sharing.linkRole ? organization : 'Restricted'}
                                        </p>
                                    )}
                                    <p className="text-muted-foreground text-xs">
                                        {sharing.publicUrl
                                            ? `Anyone on the internet with the link can view${sharing.linkRole && sharing.linkRole !== 'viewer' ? `; people in ${organization} can ${sharing.linkRole === 'commenter' ? 'comment' : 'edit'}` : ''}`
                                            : sharing.linkRole
                                              ? `Anyone in ${organization} with the link can ${sharing.linkRole === 'viewer' ? 'view' : sharing.linkRole === 'commenter' ? 'comment' : 'edit'}`
                                              : 'Only people with access can open with the link'}
                                        {!sharing.canPublish && !sharing.publicUrl && sharing.canShare && (
                                            <span className="block">Sharing with anyone who has the link is switched off here.</span>
                                        )}
                                    </p>
                                </div>
                                {sharing.linkRole && sharing.canShare && (
                                    <Select
                                        value={sharing.linkRole}
                                        onValueChange={(value) =>
                                            run(requestJson('PATCH', route('drive.sharing.link', item!.id), { link_role: value }))
                                        }
                                    >
                                        <SelectTrigger className="h-8 w-auto gap-1 border-none shadow-none" aria-label="Link role">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent align="end">
                                            {roles.map((option) => (
                                                <SelectItem key={option.value} value={option.value}>
                                                    {option.label}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                )}
                            </div>
                        </section>

                        <div className="flex items-center justify-between pt-1">
                            <Button variant="outline" className="rounded-full" onClick={copy}>
                                {copied ? <Check /> : <Link2 />} {copied ? 'Link copied' : 'Copy link'}
                            </Button>
                            <Button className="rounded-full px-6" onClick={onClose}>
                                Done
                            </Button>
                        </div>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
