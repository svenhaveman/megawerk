import { Button } from '@/components/ui/button';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { requestJson } from '@/lib/drive';
import { Building2, Check, Copy, Mail, Search, UserPlus, Users } from 'lucide-react';
import { type ReactNode, useState } from 'react';

interface Details {
    email: string;
    name: string | null;
    photo: string | null;
    job_title: string | null;
    company: string | null;
    phone: string | null;
    contact: string | null;
    colleague: boolean;
    messages: number;
}

// Looked up once per address while the page is open.
const known = new Map<string, Promise<Details>>();
const lookUp = (email: string) => {
    const key = email.toLowerCase();
    if (!known.has(key)) {
        const request = requestJson<Details>('GET', route('mail.person', { email: key }));
        request.catch(() => known.delete(key));
        known.set(key, request);
    }
    return known.get(key)!;
};

/** On hovering a sender's name: who they are (from your contacts or the organization) and what to do next. */
export function SenderCard({
    person,
    avatar,
    children,
    onEmail,
    onSearch,
    onAddContact,
}: {
    person: { name: string | null; email: string };
    avatar: ReactNode;
    children: ReactNode;
    onEmail: () => void;
    onSearch: () => void;
    onAddContact: () => void;
}) {
    const [details, setDetails] = useState<Details | null>(null);
    const [copied, setCopied] = useState(false);
    const name = details?.name || person.name || person.email;
    const role = [details?.job_title, details?.company].filter(Boolean).join(', ');

    return (
        <HoverCard
            openDelay={400}
            closeDelay={150}
            onOpenChange={(open) => {
                if (open) void lookUp(person.email).then(setDetails, () => undefined);
            }}
        >
            <HoverCardTrigger asChild>{children}</HoverCardTrigger>
            <HoverCardContent align="start" className="w-80 p-0" onClick={(event) => event.stopPropagation()}>
                <div className="flex gap-3 p-4">
                    {details?.photo ? <img src={details.photo} alt="" className="size-14 shrink-0 rounded-full object-cover" /> : avatar}
                    <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{name}</p>
                        <p className="text-muted-foreground flex items-center gap-1 text-sm">
                            <span className="truncate">{person.email}</span>
                            <button
                                type="button"
                                className="hover:text-foreground shrink-0 rounded p-0.5"
                                aria-label={copied ? 'Address copied' : 'Copy address'}
                                title={copied ? 'Copied' : 'Copy address'}
                                onClick={() => void navigator.clipboard?.writeText(person.email).then(() => setCopied(true))}
                            >
                                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                            </button>
                        </p>
                        {role && <p className="text-muted-foreground truncate text-xs">{role}</p>}
                        {details?.phone && <p className="text-muted-foreground truncate text-xs">{details.phone}</p>}
                        {details && (
                            <p className="text-muted-foreground mt-1 flex items-center gap-1 text-xs">
                                {details.colleague ? (
                                    <>
                                        <Building2 className="size-3" aria-hidden /> In your organization
                                    </>
                                ) : details.contact ? (
                                    <>
                                        <Users className="size-3" aria-hidden /> In your contacts
                                    </>
                                ) : null}
                            </p>
                        )}
                    </div>
                </div>
                <div className="flex gap-1 border-t px-2 py-2">
                    <Button variant="ghost" size="sm" onClick={onEmail}>
                        <Mail className="size-4" /> Email
                    </Button>
                    <Button variant="ghost" size="sm" onClick={onSearch} title="Find mail from them">
                        <Search className="size-4" /> {details ? `Mail (${details.messages})` : 'Mail'}
                    </Button>
                    {details?.contact ? (
                        <Button variant="ghost" size="sm" asChild>
                            <a href={details.contact}>
                                <Users className="size-4" /> Contact
                            </a>
                        </Button>
                    ) : (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                onAddContact();
                                known.delete(person.email.toLowerCase());
                            }}
                        >
                            <UserPlus className="size-4" /> Add contact
                        </Button>
                    )}
                </div>
            </HoverCardContent>
        </HoverCard>
    );
}
