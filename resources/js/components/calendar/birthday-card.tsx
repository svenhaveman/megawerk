import { Link } from '@inertiajs/react';
import { Cake, UserRound, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const WIDTH = 320;

export const BIRTHDAYS_CALENDAR = 'birthdays';
export const BIRTHDAY_COLOR = '#16a34a';

export interface Birthday {
    contact_id: string;
    name: string;
    date: string;
    age: number | null;
}

/** Clicking a birthday in Calendar: whose, when, how old, and a link to the contact. */
export function BirthdayCard({ birthday, anchor, onClose }: { birthday: Birthday; anchor: DOMRect; onClose: () => void }) {
    const card = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState({ left: 0, top: 0 });
    useEffect(() => {
        const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
        window.addEventListener('keydown', escape);
        return () => window.removeEventListener('keydown', escape);
    }, [onClose]);
    useLayoutEffect(() => {
        const height = card.current?.offsetHeight ?? 140;
        const left = anchor.right + 8 + WIDTH < window.innerWidth ? anchor.right + 8 : Math.max(8, anchor.left - WIDTH - 8);
        setPosition({ left, top: Math.max(8, Math.min(anchor.top, window.innerHeight - height - 8)) });
    }, [anchor]);
    const [year, month, day] = birthday.date.split('-').map(Number);

    return (
        <>
            <div className="fixed inset-0 z-40" onClick={onClose} />
            <div
                ref={card}
                role="dialog"
                aria-label={`${birthday.name}’s birthday`}
                className="bg-background fixed z-50 rounded-xl border p-2 shadow-2xl"
                style={{ ...position, width: WIDTH }}
            >
                <div className="flex justify-end">
                    <button type="button" aria-label="Close" className="rounded-full p-2 hover:bg-black/5" onClick={onClose}>
                        <X className="size-4" />
                    </button>
                </div>
                <div className="space-y-3 px-3 pb-3">
                    <div className="flex gap-3">
                        <Cake className="mt-1 size-5 shrink-0" style={{ color: BIRTHDAY_COLOR }} />
                        <div>
                            <h2 className="text-xl leading-tight">{birthday.name}’s birthday</h2>
                            <p className="text-muted-foreground mt-1 text-sm">
                                {new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
                                {birthday.age !== null && ` · turns ${birthday.age}`}
                            </p>
                        </div>
                    </div>
                    <Link
                        href={route('contacts.index', { contact: birthday.contact_id })}
                        className="text-primary flex items-center gap-3 text-sm hover:underline"
                    >
                        <UserRound className="size-4" /> Open in Contacts
                    </Link>
                </div>
            </div>
        </>
    );
}
