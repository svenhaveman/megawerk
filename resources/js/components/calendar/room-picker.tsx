import { Button } from '@/components/ui/button';
import { type BookedRoom, findRooms, type RoomOption } from '@/lib/calendar';
import { cn } from '@/lib/utils';
import { DoorOpen, Plus, Users, X } from 'lucide-react';
import { useEffect, useState } from 'react';

/** Rooms for an event: the organization's rooms with whether each is free at the event's time. */
export function RoomPicker({
    rooms,
    start,
    end,
    eventId,
    onChange,
}: {
    rooms: BookedRoom[];
    start: Date;
    end: Date;
    eventId?: string;
    onChange: (rooms: BookedRoom[]) => void;
}) {
    const [open, setOpen] = useState(false);
    const [options, setOptions] = useState<RoomOption[] | null>(null);
    const [query, setQuery] = useState('');

    useEffect(() => {
        if (!open) return;
        let current = true;
        findRooms(start, end, eventId).then(
            ({ rooms }) => current && setOptions(rooms),
            () => current && setOptions([]),
        );
        return () => {
            current = false;
        };
    }, [open, start, end, eventId]);

    const shown = (options ?? []).filter(
        (room) => !query || `${room.name} ${room.building ?? ''} ${(room.features ?? []).join(' ')}`.toLowerCase().includes(query.toLowerCase()),
    );

    return (
        <div className="space-y-2">
            {rooms.map((room) => (
                <div key={room.id} className="flex items-center gap-2 text-sm">
                    <DoorOpen className="text-muted-foreground size-4" />
                    <span className="flex-1">
                        {room.name}
                        {room.response === 'declined' && <span className="ml-1 text-red-600">· already booked at this time</span>}
                    </span>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        aria-label={`Remove ${room.name}`}
                        onClick={() => onChange(rooms.filter((each) => each.id !== room.id))}
                    >
                        <X />
                    </Button>
                </div>
            ))}
            {!open ? (
                <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground flex items-center gap-2 text-sm"
                    onClick={() => setOpen(true)}
                >
                    <Plus className="size-4" /> Add rooms
                </button>
            ) : (
                <div className="rounded-lg border">
                    <div className="flex items-center gap-2 border-b px-2 py-1.5">
                        <input
                            autoFocus
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder="Search for rooms"
                            aria-label="Search for rooms"
                            className="flex-1 bg-transparent text-sm outline-none"
                        />
                        <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Close rooms" onClick={() => setOpen(false)}>
                            <X />
                        </Button>
                    </div>
                    <ul className="max-h-48 overflow-y-auto py-1" role="listbox" aria-label="Rooms">
                        {options === null && <li className="text-muted-foreground px-3 py-2 text-sm">Finding rooms…</li>}
                        {options?.length === 0 && (
                            <li className="text-muted-foreground px-3 py-2 text-sm">
                                Your organization hasn't added rooms yet (Settings → Rooms and resources).
                            </li>
                        )}
                        {shown.map((room) => {
                            const chosen = rooms.some((each) => each.id === room.id);
                            return (
                                <li key={room.id} role="option" aria-selected={chosen}>
                                    <button
                                        type="button"
                                        disabled={chosen}
                                        className={cn(
                                            'hover:bg-muted flex w-full items-center gap-3 px-3 py-1.5 text-left text-sm disabled:opacity-50',
                                            !room.free && 'text-muted-foreground',
                                        )}
                                        onClick={() =>
                                            onChange([
                                                ...rooms,
                                                {
                                                    id: room.id,
                                                    name: room.name,
                                                    capacity: room.capacity,
                                                    building: room.building,
                                                    response: room.free ? 'accepted' : 'declined',
                                                },
                                            ])
                                        }
                                    >
                                        <span
                                            className={cn('size-2 shrink-0 rounded-full', room.free ? 'bg-emerald-500' : 'bg-red-500')}
                                            aria-hidden="true"
                                        />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate">{room.name}</span>
                                            <span className="text-muted-foreground block truncate text-xs">
                                                {[room.building, room.floor && `floor ${room.floor}`, ...(room.features ?? [])]
                                                    .filter(Boolean)
                                                    .join(' · ')}
                                            </span>
                                        </span>
                                        {room.capacity && (
                                            <span className="text-muted-foreground flex items-center gap-1 text-xs">
                                                <Users className="size-3" /> {room.capacity}
                                            </span>
                                        )}
                                        <span className={cn('text-xs', room.free ? 'text-emerald-700' : 'text-red-600')}>
                                            {room.free ? 'Free' : 'Busy'}
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
        </div>
    );
}
