import HeadingSmall from '@/components/heading-small';
import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AdminLayout from '@/layouts/admin/layout';
import AppLayout from '@/layouts/app-layout';
import { Head, router, useForm } from '@inertiajs/react';
import { DoorOpen, Pencil, Trash2, Users } from 'lucide-react';
import { type FormEventHandler, useState } from 'react';

interface Room {
    id: string;
    name: string;
    kind: 'room' | 'equipment' | 'other';
    capacity: number | null;
    building: string | null;
    floor: string | null;
    features: string[] | null;
    description: string | null;
}

const blank = { name: '', kind: 'room' as Room['kind'], capacity: '', building: '', floor: '', features: '', description: '' };

/** Settings → Rooms and resources: what people can add to events in Calendar; rooms accept when free. */
export default function Rooms({ canManage, rooms }: { canManage: boolean; rooms: Room[] }) {
    const [editing, setEditing] = useState<string | null>(null);
    const form = useForm(blank);

    const submit: FormEventHandler = (event) => {
        event.preventDefault();
        form.transform((data) => ({
            ...data,
            capacity: data.capacity ? Number(data.capacity) : null,
            features: data.features
                .split(',')
                .map((feature) => feature.trim())
                .filter(Boolean),
        }));
        const options = { preserveScroll: true, onSuccess: () => (form.reset(), setEditing(null)) };
        if (editing) form.patch(route('rooms.update', editing), options);
        else form.post(route('rooms.store'), options);
    };

    const edit = (room: Room) => {
        setEditing(room.id);
        form.setData({
            name: room.name,
            kind: room.kind,
            capacity: room.capacity ? String(room.capacity) : '',
            building: room.building ?? '',
            floor: room.floor ?? '',
            features: (room.features ?? []).join(', '),
            description: room.description ?? '',
        });
    };

    return (
        <AppLayout>
            <Head title="Rooms and resources" />
            <AdminLayout>
                <div className="space-y-6">
                    <HeadingSmall
                        title="Rooms and resources"
                        description="Meeting rooms and things people book by adding them to an event. A room accepts when it’s free and declines when someone booked it first."
                    />
                    <ul className="space-y-2">
                        {rooms.length === 0 && <li className="text-muted-foreground text-sm">No rooms yet.</li>}
                        {rooms.map((room) => (
                            <li key={room.id} className="flex items-center gap-3 rounded-lg border px-3 py-2 text-sm">
                                <DoorOpen className="text-muted-foreground size-4 shrink-0" />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate font-medium">{room.name}</span>
                                    <span className="text-muted-foreground block truncate text-xs">
                                        {[room.building, room.floor && `floor ${room.floor}`, ...(room.features ?? [])].filter(Boolean).join(' · ') ||
                                            (room.kind === 'room' ? 'Room' : room.kind === 'equipment' ? 'Equipment' : 'Resource')}
                                    </span>
                                </span>
                                {room.capacity && (
                                    <span className="text-muted-foreground flex items-center gap-1 text-xs">
                                        <Users className="size-3.5" /> {room.capacity}
                                    </span>
                                )}
                                {canManage && (
                                    <>
                                        <Button variant="ghost" size="icon" aria-label={`Edit ${room.name}`} onClick={() => edit(room)}>
                                            <Pencil />
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            aria-label={`Delete ${room.name}`}
                                            onClick={() =>
                                                confirm(`Delete ${room.name}? It’s taken off every event it was booked for.`) &&
                                                router.delete(route('rooms.destroy', room.id), { preserveScroll: true })
                                            }
                                        >
                                            <Trash2 />
                                        </Button>
                                    </>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>

                {canManage && (
                    <form onSubmit={submit} className="space-y-4">
                        <HeadingSmall title={editing ? 'Edit room' : 'Add a room or resource'} />
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="grid gap-2">
                                <Label htmlFor="room-name">Name</Label>
                                <Input
                                    id="room-name"
                                    value={form.data.name}
                                    onChange={(event) => form.setData('name', event.target.value)}
                                    placeholder="e.g. Board room"
                                />
                                <InputError message={form.errors.name} />
                            </div>
                            <div className="grid gap-2">
                                <Label htmlFor="room-kind">Type</Label>
                                <select
                                    id="room-kind"
                                    value={form.data.kind}
                                    onChange={(event) => form.setData('kind', event.target.value as Room['kind'])}
                                    className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                                >
                                    <option value="room">Room</option>
                                    <option value="equipment">Equipment</option>
                                    <option value="other">Other</option>
                                </select>
                            </div>
                            <div className="grid gap-2">
                                <Label htmlFor="room-building">Building</Label>
                                <Input
                                    id="room-building"
                                    value={form.data.building}
                                    onChange={(event) => form.setData('building', event.target.value)}
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div className="grid gap-2">
                                    <Label htmlFor="room-floor">Floor</Label>
                                    <Input id="room-floor" value={form.data.floor} onChange={(event) => form.setData('floor', event.target.value)} />
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="room-capacity">Seats</Label>
                                    <Input
                                        id="room-capacity"
                                        type="number"
                                        min={1}
                                        value={form.data.capacity}
                                        onChange={(event) => form.setData('capacity', event.target.value)}
                                    />
                                    <InputError message={form.errors.capacity} />
                                </div>
                            </div>
                            <div className="grid gap-2 sm:col-span-2">
                                <Label htmlFor="room-features">Features</Label>
                                <Input
                                    id="room-features"
                                    value={form.data.features}
                                    onChange={(event) => form.setData('features', event.target.value)}
                                    placeholder="Screen, Whiteboard, Video conferencing"
                                />
                            </div>
                        </div>
                        <div className="flex gap-2">
                            <Button disabled={form.processing || !form.data.name.trim()}>{editing ? 'Save' : 'Add'}</Button>
                            {editing && (
                                <Button type="button" variant="ghost" onClick={() => (setEditing(null), form.reset())}>
                                    Cancel
                                </Button>
                            )}
                        </div>
                    </form>
                )}
            </AdminLayout>
        </AppLayout>
    );
}
