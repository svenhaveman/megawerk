import { requestJson } from '@/lib/drive';
import { type Participant } from 'livekit-client';
import { Shuffle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface BreakoutPlan {
    open: boolean;
    rooms: { name: string; members: string[] }[];
    names?: Record<string, string>;
}

const isHost = (participant: Participant) => {
    try {
        return !!JSON.parse(participant.metadata || '{}').host;
    } catch {
        return false;
    }
};

/**
 * Hosts' breakout rooms: how many, who goes where (shuffled, then moved by hand), open and close them, and drop in
 * on one. People move as soon as MegaWerk has the plan; closing brings everyone back.
 */
export function BreakoutPlanner({
    code,
    plan: initial,
    participants,
    onVisit,
    onError,
}: {
    code: string;
    plan: BreakoutPlan | null;
    participants: Participant[];
    onVisit: (room: number) => void;
    onError: (error: unknown) => void;
}) {
    const [plan, setPlan] = useState<BreakoutPlan>(initial ?? { open: false, rooms: [] });
    const [count, setCount] = useState(Math.max(2, initial?.rooms.length ?? 2));
    // The plan as it stands (another host may have changed it, or you've been visiting a room).
    useEffect(() => {
        requestJson<{ breakouts: BreakoutPlan | null }>('GET', route('meet.breakouts.show', code)).then(
            (result) => result.breakouts && (setPlan(result.breakouts), setCount(Math.max(1, result.breakouts.rooms.length))),
            () => undefined,
        );
    }, [code]);
    // Names of people seen in the main room, for when they've gone off to their rooms.
    const names = useRef(new Map<string, string>());
    participants.forEach((participant) => names.current.set(participant.identity, participant.name || participant.identity));
    const people = participants.filter((participant) => !isHost(participant));
    const nameOf = (identity: string) =>
        names.current.get(identity) ?? plan.names?.[identity] ?? (identity.startsWith('guest-') ? 'A guest' : 'Someone');
    const save = (next: BreakoutPlan) =>
        requestJson<{ breakouts: BreakoutPlan }>('PUT', route('meet.breakouts', code), {
            ...next,
            names: Object.fromEntries(next.rooms.flatMap((room) => room.members).map((identity) => [identity, nameOf(identity)])),
        }).then((result) => setPlan(result.breakouts), onError);
    const shuffle = () => {
        const order = [...people].sort(() => Math.random() - 0.5);
        setPlan({
            open: plan.open,
            rooms: Array.from({ length: count }, (_, index) => ({
                name: plan.rooms[index]?.name ?? `Room ${index + 1}`,
                members: order.filter((_, at) => at % count === index).map((participant) => participant.identity),
            })),
        });
    };
    const roomOf = (identity: string) => plan.rooms.findIndex((room) => room.members.includes(identity));
    const assign = (identity: string, index: number) =>
        setPlan({
            ...plan,
            rooms: plan.rooms.map((room, at) => ({
                ...room,
                members:
                    at === index ? [...room.members.filter((each) => each !== identity), identity] : room.members.filter((each) => each !== identity),
            })),
        });

    if (plan.open)
        return (
            <section className="space-y-2">
                <p className="font-medium">Breakout rooms are open</p>
                <ul className="space-y-2">
                    {plan.rooms.map((room, index) => (
                        <li key={index} className="rounded-lg border p-2">
                            <div className="flex items-center justify-between">
                                <span className="font-medium">{room.name}</span>
                                <button type="button" className="text-sky-700 hover:underline" onClick={() => onVisit(index + 1)}>
                                    Join
                                </button>
                            </div>
                            <p className="text-xs text-neutral-500">{room.members.length ? room.members.map(nameOf).join(', ') : 'Nobody'}</p>
                        </li>
                    ))}
                </ul>
                <button
                    type="button"
                    className="w-full rounded-full bg-red-600 px-3 py-1.5 text-white hover:bg-red-500"
                    onClick={() => void save({ ...plan, open: false })}
                >
                    Close the rooms
                </button>
                <p className="text-xs text-neutral-500">Closing brings everyone back to the main room.</p>
            </section>
        );

    return (
        <section className="space-y-2">
            <p className="font-medium">Breakout rooms</p>
            <div className="flex items-center gap-2">
                <label className="flex items-center gap-2">
                    Rooms
                    <input
                        type="number"
                        min={1}
                        max={20}
                        aria-label="Number of breakout rooms"
                        className="w-16 rounded-md border px-2 py-1"
                        value={count}
                        onChange={(event) => setCount(Math.min(20, Math.max(1, Number(event.target.value) || 1)))}
                    />
                </label>
                <button type="button" className="ml-auto flex items-center gap-1 text-sky-700 hover:underline" onClick={shuffle}>
                    <Shuffle className="size-4" /> Assign everyone
                </button>
            </div>
            {plan.rooms.length > 0 && (
                <ul className="space-y-1">
                    {people.map((participant) => (
                        <li key={participant.identity} className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate">{participant.name || participant.identity}</span>
                            <select
                                aria-label={`Breakout room for ${participant.name || participant.identity}`}
                                className="rounded-md border px-1 py-0.5 text-xs"
                                value={roomOf(participant.identity)}
                                onChange={(event) => assign(participant.identity, Number(event.target.value))}
                            >
                                <option value={-1}>Main room</option>
                                {plan.rooms.map((room, index) => (
                                    <option key={index} value={index}>
                                        {room.name}
                                    </option>
                                ))}
                            </select>
                        </li>
                    ))}
                </ul>
            )}
            {people.length === 0 && <p className="text-xs text-neutral-500">Nobody to send to a room yet (hosts stay in the main room).</p>}
            <button
                type="button"
                disabled={plan.rooms.length === 0}
                className="w-full rounded-full bg-sky-700 px-3 py-1.5 text-white disabled:bg-neutral-300"
                onClick={() => void save({ ...plan, open: true })}
            >
                Open the rooms
            </button>
        </section>
    );
}
