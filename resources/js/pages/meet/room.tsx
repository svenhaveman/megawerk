import { Meeting, type MeetingInfo } from '@/components/meet/meeting';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { requestJson } from '@/lib/drive';
import { Head } from '@inertiajs/react';
import { LiveKitRoom } from '@livekit/components-react';
import { DisconnectReason } from 'livekit-client';
import { Copy, Mic, MicOff, Video, VideoOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface Props {
    meeting: MeetingInfo;
    decision: 'join' | 'knock' | 'refused';
    reason: string | null;
    host: boolean;
    me: { id: number; name: string; email: string } | null;
    configured: boolean;
}

type Stage =
    | { name: 'lobby' }
    | { name: 'waiting'; knock: string; secret: string }
    | { name: 'in'; token: string; url: string; placement?: Placement }
    | { name: 'out'; message: string };

/** Breakout rooms: whether they're open, the one you're in (null: the main room), and for hosts all of them. */
export interface Placement {
    open: boolean;
    room: { number: number; name: string } | null;
    rooms: { number: number; name: string }[];
}

/** Ask MegaWerk where you should be, proving who you are with the token for the room you're in. */
const placementFor = async (code: string, token: string, room?: number) => {
    const url = route('meet.placement', code) + (room === undefined ? '' : `?room=${room}`);
    const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (!response.ok) throw new Error('Couldn’t reach the meeting. Check your connection.');
    return (await response.json()) as Placement & { token?: string; url?: string };
};

const LEFT: Partial<Record<DisconnectReason, string>> = {
    [DisconnectReason.PARTICIPANT_REMOVED]: 'Someone has removed you from the meeting',
    [DisconnectReason.ROOM_DELETED]: 'The meeting has ended for everyone',
    [DisconnectReason.DUPLICATE_IDENTITY]: 'You joined this meeting somewhere else',
};

/** A meeting's page, open to anyone with the link: check camera and microphone, join or ask to, then the meeting. */
export default function MeetRoom({ meeting, decision, reason, host, me, configured }: Props) {
    const [stage, setStage] = useState<Stage>({ name: 'lobby' });
    // The demo: when this session ends.
    const [endsAt, setEndsAt] = useState<string | null>(null);
    const [name, setName] = useState(me?.name ?? '');
    const [mic, setMic] = useState(true);
    const [camera, setCamera] = useState(true);
    // The devices to use, picked before joining (labels only show once the browser has given permission).
    const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
    const [chosen, setChosen] = useState<Partial<Record<MediaDeviceKind, string>>>({});
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const preview = useRef<HTMLVideoElement>(null);
    const link = window.location.origin + window.location.pathname;

    // The camera preview in the lobby (the meeting opens its own once you're in).
    useEffect(() => {
        if (stage.name !== 'lobby' || !camera || !navigator.mediaDevices?.getUserMedia) return;
        let stream: MediaStream | null = null;
        let cancelled = false;
        navigator.mediaDevices.getUserMedia({ video: chosen.videoinput ? { deviceId: { exact: chosen.videoinput } } : true }).then(
            (media) => {
                if (cancelled) return media.getTracks().forEach((track) => track.stop());
                stream = media;
                if (preview.current) preview.current.srcObject = media;
                void navigator.mediaDevices.enumerateDevices().then((found) => setDevices(found.filter((device) => device.deviceId && device.label)));
            },
            () => setCamera(false),
        );
        return () => {
            cancelled = true;
            stream?.getTracks().forEach((track) => track.stop());
        };
    }, [stage.name, camera, chosen.videoinput]);

    // Waiting to be let in: ask every two seconds.
    useEffect(() => {
        if (stage.name !== 'waiting') return;
        const timer = window.setInterval(() => {
            requestJson<{ status: string; token?: string; url?: string; ends_at?: string | null }>(
                'GET',
                route('meet.knock', { knock: stage.knock, secret: stage.secret }),
            ).then(
                (result) => {
                    if (result.status === 'admitted' && result.token && result.url) {
                        setEndsAt(result.ends_at ?? null);
                        setStage({ name: 'in', token: result.token, url: result.url });
                    } else if (result.status === 'denied') setStage({ name: 'out', message: 'Someone in the call denied your request to join' });
                },
                (failure) => setStage({ name: 'out', message: (failure as Error).message }),
            );
        }, 2_000);
        return () => window.clearInterval(timer);
    }, [stage]);

    // Breakout rooms: every few seconds, are you where the hosts put you? If not, move (a new token, a new room).
    const current = useRef<string | null>(null);
    const go = (result: Placement & { token?: string; url?: string }) => {
        setStage((now) => {
            if (now.name !== 'in') return now;
            const placement = { open: result.open, room: result.room, rooms: result.rooms };
            if (!result.token || !result.url) return { ...now, placement };
            return { name: 'in', token: result.token, url: result.url, placement };
        });
        if (result.token) setNotice(result.room ? `You’re in ${result.room.name}` : 'You’re back in the main room');
    };
    const token = stage.name === 'in' ? stage.token : null;
    current.current = token;
    useEffect(() => {
        if (!token) return;
        const check = () => void placementFor(meeting.code, token).then(go, () => undefined);
        const timer = window.setInterval(check, 4_000);
        return () => window.clearInterval(timer);
    }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
    const move = (room: number) => token && placementFor(meeting.code, token, room).then(go, (failure) => setNotice((failure as Error).message));

    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(null), 5_000);
        return () => window.clearTimeout(timer);
    }, [notice]);

    const join = () => {
        setError(null);
        requestJson<{ token?: string; url?: string; knock?: string; secret?: string; ends_at?: string | null }>(
            'POST',
            route('meet.join', meeting.code),
            me ? {} : { name: name.trim() },
        ).then(
            (result) => {
                if (result.token && result.url) {
                    setEndsAt(result.ends_at ?? null);
                    setStage({ name: 'in', token: result.token, url: result.url });
                } else if (result.knock && result.secret) setStage({ name: 'waiting', knock: result.knock, secret: result.secret });
            },
            (failure) => setError((failure as Error).message),
        );
    };

    if (stage.name === 'in')
        return (
            <>
                <Head title={`${meeting.title || meeting.code} - Meet`} />
                {endsAt && <TimeLimit endsAt={endsAt} />}
                <LiveKitRoom
                    key={stage.token}
                    serverUrl={stage.url}
                    token={stage.token}
                    connect
                    audio={mic ? (chosen.audioinput ? { deviceId: chosen.audioinput } : true) : false}
                    video={camera ? (chosen.videoinput ? { deviceId: chosen.videoinput } : true) : false}
                    options={{
                        adaptiveStream: true,
                        dynacast: true,
                        ...(chosen.audiooutput ? { audioOutput: { deviceId: chosen.audiooutput } } : {}),
                    }}
                    onDisconnected={((mine) => (why?: DisconnectReason) => {
                        // A room you've moved on from (main room or breakout room) disconnecting isn't you leaving.
                        if (current.current !== mine) return;
                        const timeUp = endsAt !== null && Date.now() >= Date.parse(endsAt) - 60_000;
                        setStage({
                            name: 'out',
                            message: timeUp
                                ? `Meetings in the demo last up to ${meeting.limit_minutes} minutes. You can start it again.`
                                : (why !== undefined && LEFT[why]) || 'You left the meeting',
                        });
                    })(stage.token)}
                    onError={(failure) => setNotice(failure.message)}
                >
                    <Meeting
                        meeting={meeting}
                        host={host}
                        token={stage.token}
                        placement={stage.placement ?? { open: false, room: null, rooms: [] }}
                        onMove={(room) => void move(room)}
                        onNotice={setNotice}
                    />
                </LiveKitRoom>
                {notice && (
                    <div
                        className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-md bg-neutral-100 px-4 py-2 text-sm text-neutral-900 shadow-lg"
                        role="status"
                    >
                        {notice}
                    </div>
                )}
            </>
        );

    return (
        <div className="flex min-h-svh flex-col bg-white text-neutral-900">
            <Head title={`${meeting.title || meeting.code} - Meet`} />
            <header className="flex h-16 items-center gap-2 px-6">
                <span className="flex size-8 items-center justify-center rounded-lg bg-teal-600 text-white">
                    <Video className="size-5" />
                </span>
                <span className="text-lg">MegaWerk Meet</span>
                {me && <span className="ml-auto text-sm text-neutral-500">{me.email}</span>}
            </header>

            {stage.name === 'out' ? (
                <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
                    <h1 className="text-3xl">{stage.message}</h1>
                    <div className="flex gap-3">
                        <Button variant="outline" onClick={() => setStage({ name: 'lobby' })}>
                            Rejoin
                        </Button>
                        {me && (
                            <Button asChild>
                                <a href={route('meet.index')}>Return to home screen</a>
                            </Button>
                        )}
                    </div>
                </main>
            ) : (
                <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center gap-10 px-6 py-8 lg:flex-row">
                    <div className="relative aspect-video w-full max-w-3xl overflow-hidden rounded-xl bg-neutral-900">
                        {camera ? (
                            <video
                                ref={preview}
                                autoPlay
                                muted
                                playsInline
                                className="size-full -scale-x-100 object-cover"
                                aria-label="Your camera"
                            />
                        ) : (
                            <p className="absolute inset-0 flex items-center justify-center text-xl text-white">Camera is off</p>
                        )}
                        <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-4">
                            <button
                                type="button"
                                aria-label={mic ? 'Turn off microphone' : 'Turn on microphone'}
                                className={`flex size-12 items-center justify-center rounded-full border text-white ${mic ? 'border-white/60 hover:bg-white/10' : 'border-red-600 bg-red-600'}`}
                                onClick={() => setMic(!mic)}
                            >
                                {mic ? <Mic className="size-5" /> : <MicOff className="size-5" />}
                            </button>
                            <button
                                type="button"
                                aria-label={camera ? 'Turn off camera' : 'Turn on camera'}
                                className={`flex size-12 items-center justify-center rounded-full border text-white ${camera ? 'border-white/60 hover:bg-white/10' : 'border-red-600 bg-red-600'}`}
                                onClick={() => setCamera(!camera)}
                            >
                                {camera ? <Video className="size-5" /> : <VideoOff className="size-5" />}
                            </button>
                        </div>
                        {devices.length > 0 && (
                            <div className="absolute top-3 right-3 left-3 flex flex-wrap justify-end gap-2">
                                {(
                                    [
                                        ['audioinput', 'Microphone'],
                                        ['audiooutput', 'Speakers'],
                                        ['videoinput', 'Camera'],
                                    ] as [MediaDeviceKind, string][]
                                )
                                    .filter(([kind]) => devices.some((device) => device.kind === kind))
                                    .map(([kind, label]) => (
                                        <select
                                            key={kind}
                                            aria-label={label}
                                            className="max-w-48 rounded-full bg-black/50 px-3 py-1 text-xs text-white"
                                            value={chosen[kind] ?? ''}
                                            onChange={(event) => setChosen((current) => ({ ...current, [kind]: event.target.value || undefined }))}
                                        >
                                            <option value="">Default {label.toLowerCase()}</option>
                                            {devices
                                                .filter((device) => device.kind === kind)
                                                .map((device) => (
                                                    <option key={device.deviceId} value={device.deviceId}>
                                                        {device.label}
                                                    </option>
                                                ))}
                                        </select>
                                    ))}
                            </div>
                        )}
                    </div>

                    <section className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
                        {stage.name === 'waiting' ? (
                            <>
                                <h1 className="text-2xl">Asking to join…</h1>
                                <p className="text-sm text-neutral-600">You’ll join the call when someone lets you in.</p>
                                <Button variant="outline" onClick={() => setStage({ name: 'lobby' })}>
                                    Cancel
                                </Button>
                            </>
                        ) : decision === 'refused' ? (
                            <>
                                <h1 className="text-2xl">You can’t join this video call</h1>
                                <p className="text-sm text-neutral-600">{reason}</p>
                            </>
                        ) : (
                            <>
                                <h1 className="text-2xl">
                                    {decision === 'join' ? 'Ready to join?' : me ? 'Ask to join this call' : 'What’s your name?'}
                                </h1>
                                <p className="text-sm text-neutral-600">
                                    {meeting.title ? `${meeting.title} · ` : ''}
                                    {meeting.organization}
                                </p>
                                {!me && (
                                    <Input
                                        aria-label="Your name"
                                        placeholder="Your name"
                                        className="h-12 max-w-xs text-base"
                                        value={name}
                                        maxLength={100}
                                        onChange={(event) => setName(event.target.value)}
                                        onKeyDown={(event) => event.key === 'Enter' && name.trim() && join()}
                                    />
                                )}
                                <Button size="lg" className="rounded-full px-8" disabled={!configured || (!me && !name.trim())} onClick={join}>
                                    {decision === 'join' ? 'Join now' : 'Ask to join'}
                                </Button>
                                {!configured && <p className="text-sm text-amber-700">Meetings aren’t set up on this server yet.</p>}
                                {error && <p className="text-sm text-red-600">{error}</p>}
                                {host && (
                                    <button
                                        type="button"
                                        className="flex items-center gap-2 text-sm text-sky-700 hover:underline"
                                        onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true))}
                                    >
                                        <Copy className="size-4" /> {copied ? 'Link copied' : 'Copy joining link'}
                                    </button>
                                )}
                            </>
                        )}
                    </section>
                </main>
            )}
        </div>
    );
}

/** The demo: how long the meeting has left, more noticeable in its last five minutes. */
function TimeLimit({ endsAt }: { endsAt: string }) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 15_000);
        return () => window.clearInterval(timer);
    }, []);
    const minutes = Math.max(0, Math.ceil((Date.parse(endsAt) - now) / 60_000));
    const soon = minutes <= 5;

    return (
        <p
            role="status"
            className={`fixed top-3 left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-1.5 text-sm shadow ${soon ? 'bg-amber-400 text-amber-950' : 'bg-neutral-800/90 text-white'}`}
        >
            Demo · this meeting ends in {minutes} {minutes === 1 ? 'minute' : 'minutes'}
        </p>
    );
}
