import HeadingSmall from '@/components/heading-small';
import InputError from '@/components/input-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import AdminLayout from '@/layouts/admin/layout';
import AppLayout from '@/layouts/app-layout';
import { type SharedData } from '@/types';
import { Head, router, useForm, usePage } from '@inertiajs/react';
import { Check, Copy, X } from 'lucide-react';
import { FormEventHandler, useState } from 'react';

interface Member {
    id: number;
    name: string;
    email: string;
    role: 'owner' | 'admin' | 'member';
}

interface Invitation {
    id: string;
    email: string;
    role: 'admin' | 'member';
    expires_at: string;
}

interface Props {
    organization: { id: number; name: string };
    canManage: boolean;
    members: Member[];
    invitations: Invitation[];
    invitationUrl: string | null;
    /** Not on the demo, which sends no mail to people who aren't on it. */
    mailsInvitations: boolean;
}

export default function Organization({ organization, canManage, members, invitations, invitationUrl, mailsInvitations }: Props) {
    const { auth } = usePage<SharedData>().props;
    const details = useForm({ name: organization.name });
    const invite = useForm({ email: '', role: 'member' });
    const [copied, setCopied] = useState(false);

    const saveDetails: FormEventHandler = (event) => {
        event.preventDefault();
        details.patch(route('organization.update'), { preserveScroll: true });
    };

    const sendInvite: FormEventHandler = (event) => {
        event.preventDefault();
        invite.post(route('organization.invite'), { preserveScroll: true, onSuccess: () => invite.reset('email') });
    };

    const copy = async () => {
        await navigator.clipboard.writeText(invitationUrl!);
        setCopied(true);
    };

    return (
        <AppLayout>
            <Head title="Organization" />
            <AdminLayout>
                <div className="space-y-6">
                    <HeadingSmall title="Organization" description="Your company's name as your team sees it" />
                    <form onSubmit={saveDetails} className="flex items-end gap-3">
                        <div className="grid flex-1 gap-2">
                            <Label htmlFor="org-name">Name</Label>
                            <Input
                                id="org-name"
                                value={details.data.name}
                                disabled={!canManage}
                                onChange={(e) => details.setData('name', e.target.value)}
                            />
                            <InputError message={details.errors.name} />
                        </div>
                        {canManage && <Button disabled={details.processing || !details.isDirty}>Save</Button>}
                    </form>
                </div>

                {canManage && (
                    <div className="space-y-6">
                        <HeadingSmall
                            title="Invite people"
                            description={
                                mailsInvitations
                                    ? 'They get an email with a link to join. Links expire after 14 days.'
                                    : 'You get a link to send them yourself: the demo doesn’t mail people who aren’t on it.'
                            }
                        />
                        <form onSubmit={sendInvite} className="flex flex-wrap items-start gap-3">
                            <div className="grid min-w-56 flex-1 gap-2">
                                <Input
                                    type="email"
                                    placeholder="name@company.com"
                                    aria-label="Email address"
                                    value={invite.data.email}
                                    onChange={(e) => invite.setData('email', e.target.value)}
                                    required
                                />
                                <InputError message={invite.errors.email ?? invite.errors.role} />
                            </div>
                            <Select value={invite.data.role} onValueChange={(role) => invite.setData('role', role)}>
                                <SelectTrigger className="w-32" aria-label="Role">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="member">Member</SelectItem>
                                    <SelectItem value="admin">Admin</SelectItem>
                                </SelectContent>
                            </Select>
                            <Button disabled={invite.processing}>Send invite</Button>
                        </form>
                        {invitationUrl && (
                            <div className="bg-muted/50 rounded-lg border p-3 text-sm">
                                <p className="text-muted-foreground mb-2">
                                    {mailsInvitations
                                        ? "Invitation sent. If email isn't set up yet, share this link instead. It's shown only once."
                                        : "Send them this link to join. It's shown only once."}
                                </p>
                                <div className="flex gap-2">
                                    <Input readOnly value={invitationUrl} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
                                    <Button type="button" variant="outline" onClick={copy}>
                                        {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                <div className="space-y-4">
                    <HeadingSmall title="Members" description={`${members.length} ${members.length === 1 ? 'person' : 'people'}`} />
                    <ul className="divide-y rounded-lg border">
                        {members.map((member) => (
                            <li key={member.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                                <div className="min-w-0 flex-1">
                                    <p className="truncate font-medium">
                                        {member.name} {member.id === auth.user.id && <span className="text-muted-foreground font-normal">(you)</span>}
                                    </p>
                                    <p className="text-muted-foreground truncate">{member.email}</p>
                                </div>
                                <Badge variant={member.role === 'member' ? 'outline' : 'secondary'} className="capitalize">
                                    {member.role}
                                </Badge>
                                {canManage && member.role !== 'owner' && member.id !== auth.user.id && (
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="size-8"
                                        aria-label={`Remove ${member.name}`}
                                        onClick={() =>
                                            confirm(`Remove ${member.name} from ${organization.name}?`) &&
                                            router.delete(route('organization.members.destroy', member.id), { preserveScroll: true })
                                        }
                                    >
                                        <X />
                                    </Button>
                                )}
                            </li>
                        ))}
                        {invitations.map((invitation) => (
                            <li key={invitation.id} className="text-muted-foreground flex items-center gap-3 px-4 py-3 text-sm">
                                <div className="min-w-0 flex-1">
                                    <p className="truncate">{invitation.email}</p>
                                    <p className="text-xs">Invited · expires {new Date(invitation.expires_at).toLocaleDateString()}</p>
                                </div>
                                <Badge variant="outline" className="capitalize">
                                    {invitation.role}
                                </Badge>
                                {canManage && (
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="size-8"
                                        aria-label={`Revoke invitation for ${invitation.email}`}
                                        onClick={() =>
                                            router.delete(route('organization.invitations.destroy', invitation.id), { preserveScroll: true })
                                        }
                                    >
                                        <X />
                                    </Button>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            </AdminLayout>
        </AppLayout>
    );
}
