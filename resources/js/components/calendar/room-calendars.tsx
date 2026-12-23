import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { findRooms, type Occurrence, type RoomOption } from '@/lib/calendar';
import { requestJson } from '@/lib/drive';
import { useEffect, useState } from 'react';

export interface RoomBookings {
    id: string;
    name: string;
    bookings: { start: string; end: string; title: string }[];
}

export const ROOM_COLORS = ['#5f6368', '#795548', '#3f51b5', '#00897b', '#8e24aa'];
export const roomCalendar = (id: string) => `room:${id}`;

export const loadRoomBookings = (rooms: string[], start: Date, end: Date) =>
    requestJson<{ rooms: RoomBookings[] }>('GET', route('calendar.rooms.bookings', { rooms, start: start.toISOString(), end: end.toISOString() }));

/** A room's bookings as events in the grid, in the room's own colour; they can't be moved or opened like your own. */
export function roomOccurrences(rooms: RoomBookings[], order: string[]): Occurrence[] {
    return rooms.flatMap((room) =>
        room.bookings.map((booking, index) => ({
            id: `${room.id}:${index}`,
            key: `room:${room.id}:${booking.start}`,
            calendar_id: roomCalendar(room.id),
            title: booking.title,
            location: room.name,
            start: booking.start,
            end: booking.end,
            all_day: false,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            color: ROOM_COLORS[Math.max(0, order.indexOf(room.id)) % ROOM_COLORS.length],
            status: 'confirmed',
            busy: true,
            recurring: false,
            series_id: null,
            original_start: null,
            guests: 0,
            hidden: false,
            role: 'free_busy' as const,
            response: null,
            kind: 'event' as const,
            auto_decline: false,
            reminders: [],
        })),
    );
}

/** "Browse rooms": the organization's rooms, ticked to show their calendars beside yours. */
export function BrowseRoomsDialog({
    open,
    shown,
    start,
    end,
    onChange,
    onClose,
}: {
    open: boolean;
    shown: string[];
    start: Date;
    end: Date;
    onChange: (rooms: string[], names: Record<string, string>) => void;
    onClose: () => void;
}) {
    const [rooms, setRooms] = useState<RoomOption[] | null>(null);
    useEffect(() => {
        if (!open) return;
        findRooms(start, end).then(
            (result) => setRooms(result.rooms),
            () => setRooms([]),
        );
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="max-w-md">
                <DialogTitle>Browse rooms</DialogTitle>
                <DialogDescription>Show a room’s calendar beside yours to see when it’s booked.</DialogDescription>
                {rooms === null ? (
                    <p className="text-muted-foreground text-sm">Loading…</p>
                ) : rooms.length === 0 ? (
                    <p className="text-muted-foreground text-sm">Your organization has no rooms yet. Admins add them in the Admin console → Rooms.</p>
                ) : (
                    <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
                        {rooms.map((room) => (
                            <li key={room.id}>
                                <label className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-black/5">
                                    <Checkbox
                                        checked={shown.includes(room.id)}
                                        onCheckedChange={(on) =>
                                            onChange(
                                                on ? [...shown, room.id] : shown.filter((id) => id !== room.id),
                                                Object.fromEntries(rooms.map((each) => [each.id, each.name])),
                                            )
                                        }
                                    />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate font-medium">{room.name}</span>
                                        <span className="text-muted-foreground block truncate text-xs">
                                            {[room.building, room.floor && `floor ${room.floor}`, room.capacity && `${room.capacity} people`]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        </span>
                                    </span>
                                </label>
                            </li>
                        ))}
                    </ul>
                )}
            </DialogContent>
        </Dialog>
    );
}
