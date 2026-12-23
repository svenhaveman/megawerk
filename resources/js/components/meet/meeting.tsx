import { Activities, useActivities } from '@/components/meet/activities';
import { type BreakoutPlan, BreakoutPlanner } from '@/components/meet/breakouts';
import { requestJson } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { type Placement } from '@/pages/meet/room';
import {
    isTrackReference,
    RoomAudioRenderer,
    type TrackReferenceOrPlaceholder,
    useChat,
    useDataChannel,
    useIsMuted,
    useIsRecording,
    useIsSpeaking,
    useLocalParticipant,
    useMediaDeviceSelect,
    useParticipantAttribute,
    useParticipantInfo,
    useParticipants,
    useRoomContext,
    useTracks,
    VideoTrack,
} from '@livekit/components-react';
import { type LocalAudioTrack, type LocalVideoTrack, type Participant, Track } from 'livekit-client';
import {
    Disc,
    Hand,
    ImagePlus,
    LayoutGrid,
    Lock,
    MessageSquare,
    Mic,
    MicOff,
    MonitorUp,
    PanelsTopLeft,
    PhoneOff,
    Pin,
    Settings,
    Shapes,
    ShieldCheck,
    ShieldOff,
    ShieldPlus,
    SmilePlus,
    UserMinus,
    Users,
    Video,
    VideoOff,
    X,
} from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

export interface MeetingInfo {
    code: string;
    title: string | null;
    organization: string;
    quick_access: boolean;
    locked: boolean;
    co_hosts: number[];
    breakouts: BreakoutPlan | null;
    /** Hosts here may record (Egress and Drive on object storage, and the organization allows it). */
    can_record: boolean;
    /** The user who made the meeting: always a host. */
    creator: number | null;
    /** The demo: how long a meeting may last, in minutes (null: no limit). */
    limit_minutes: number | null;
}

interface Knock {
    id: string;
    name: string;
    user_id: number | null;
}

const REACTIONS = ['💖', '👍', '🎉', '👏', '😂', '😮', '😢', '🤔', '👎'];
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const metadataOf = (participant: Pick<Participant, 'metadata'>): { host?: boolean; guest?: boolean; user_id?: number | null } => {
    try {
        return JSON.parse(participant.metadata || '{}');
    } catch {
        return {};
    }
};

const initials = (name: string) =>
    name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join('') || '?';

// Spread out, so user-1 and user-2 don't get nearly the same colour.
/** Raise or lower your hand through MegaWerk, proving who you are with your join token (guests have no session). */
async function raiseHand(code: string, token: string, raised: boolean) {
    const xsrf = decodeURIComponent(document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/)?.[1] ?? '');
    const response = await fetch(route('meet.hand', code), {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'X-XSRF-TOKEN': xsrf,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ raised }),
    });
    if (!response.ok) throw new Error('Your hand couldn’t be raised. Try again.');
}

const hue = (text: string) => ([...text].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 3600, 7) * 137) % 360;

/** One person (or a shared screen) in the meeting: video, or their initials while the camera is off. */
function Tile({ trackRef, pinned, onPin, big }: { trackRef: TrackReferenceOrPlaceholder; pinned: boolean; onPin: () => void; big?: boolean }) {
    const participant = trackRef.participant;
    const name = participant.name || participant.identity;
    const screen = trackRef.source === Track.Source.ScreenShare;
    const speaking = useIsSpeaking(participant);
    const micMuted = useIsMuted({ participant, source: Track.Source.Microphone });
    const hand = useParticipantAttribute('hand', { participant });
    const showVideo = isTrackReference(trackRef) && !trackRef.publication.isMuted;

    return (
        <div
            className={cn(
                'group relative flex min-h-0 items-center justify-center overflow-hidden rounded-xl bg-neutral-800',
                speaking && !screen && 'ring-4 ring-sky-400',
            )}
        >
            {showVideo ? (
                <VideoTrack
                    trackRef={trackRef}
                    className={cn('size-full', screen ? 'object-contain' : 'object-cover', participant.isLocal && !screen && '-scale-x-100')}
                />
            ) : (
                <span
                    className={cn(
                        'flex items-center justify-center rounded-full font-medium text-white',
                        big ? 'size-32 text-5xl' : 'size-20 text-3xl',
                    )}
                    style={{ background: `hsl(${hue(participant.identity)} 45% 45%)` }}
                >
                    {initials(name)}
                </span>
            )}
            <span className="absolute bottom-2 left-3 flex max-w-[80%] items-center gap-1.5 truncate text-sm text-white drop-shadow">
                {hand && !screen && <Hand className="size-4 shrink-0 text-amber-300" aria-label="Hand raised" />}
                {screen ? `${name} (presenting)` : participant.isLocal ? `${name} (You)` : name}
            </span>
            {!screen && micMuted && (
                <span className="absolute top-2 right-2 rounded-full bg-black/50 p-1.5" aria-label="Microphone off">
                    <MicOff className="size-4 text-white" />
                </span>
            )}
            <button
                type="button"
                onClick={onPin}
                aria-label={pinned ? `Unpin ${name}` : `Pin ${name}`}
                title={pinned ? 'Unpin' : 'Pin'}
                className="absolute top-2 left-2 rounded-full bg-black/50 p-1.5 text-white opacity-0 transition group-hover:opacity-100 focus:opacity-100"
            >
                <Pin className={cn('size-4', pinned && 'fill-white')} />
            </button>
        </div>
    );
}

/** Who's in the meeting, in a grid; a shared screen or a pinned person fills the stage with the rest beside it. */
function Stage({ layout }: { layout: 'auto' | 'grid' }) {
    const tracks = useTracks(
        [
            { source: Track.Source.Camera, withPlaceholder: true },
            { source: Track.Source.ScreenShare, withPlaceholder: false },
        ],
        { onlySubscribed: false },
    );
    const [pinned, setPinned] = useState<string | null>(null);
    const key = (ref: TrackReferenceOrPlaceholder) => `${ref.participant.identity}:${ref.source}`;
    const screen = tracks.find((ref) => ref.source === Track.Source.ScreenShare);
    const focus = (pinned && tracks.find((ref) => key(ref) === pinned)) || (layout === 'auto' ? screen : undefined);
    const others = focus ? tracks.filter((ref) => key(ref) !== key(focus)) : tracks;
    const columns = Math.ceil(Math.sqrt(others.length || 1));
    const tile = (ref: TrackReferenceOrPlaceholder, big?: boolean) => (
        <Tile key={key(ref)} trackRef={ref} big={big} pinned={pinned === key(ref)} onPin={() => setPinned(pinned === key(ref) ? null : key(ref))} />
    );

    if (focus) {
        return (
            <div className="flex min-h-0 flex-1 gap-3 p-3">
                <div className="flex min-w-0 flex-1">{<div className="grid flex-1">{tile(focus, true)}</div>}</div>
                {others.length > 0 && (
                    <div className="grid w-60 shrink-0 auto-rows-[9rem] content-start gap-3 overflow-y-auto">{others.map((ref) => tile(ref))}</div>
                )}
            </div>
        );
    }

    return (
        <div className="grid min-h-0 flex-1 gap-3 p-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridAutoRows: '1fr' }}>
            {others.map((ref) => tile(ref))}
        </div>
    );
}

function RoundButton({
    label,
    onClick,
    active = true,
    danger,
    children,
    className,
}: {
    label: string;
    onClick?: () => void;
    active?: boolean;
    danger?: boolean;
    children: ReactNode;
    className?: string;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={onClick}
            className={cn(
                'flex h-11 min-w-11 items-center justify-center rounded-full px-3 text-white transition',
                danger ? 'bg-red-600 px-5 hover:bg-red-500' : active ? 'bg-neutral-700 hover:bg-neutral-600' : 'bg-red-600 hover:bg-red-500',
                className,
            )}
        >
            {children}
        </button>
    );
}

/** The meeting itself, once connected: the stage, the bar along the bottom, and panels for people, chat and host controls. */
export function Meeting({
    meeting: initial,
    host: startedAsHost,
    token,
    placement,
    onMove,
    onNotice,
}: {
    meeting: MeetingInfo;
    host: boolean;
    /** The join token, which also proves who you are to MegaWerk (raising your hand as a guest). */
    token: string;
    /** Where you are: the main room, or a breakout room. */
    placement: Placement;
    /** Hosts: go to breakout room n (0: back to the main room). */
    onMove: (room: number) => void;
    onNotice: (text: string) => void;
}) {
    const room = useRoomContext();
    const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
    // Hosting follows your metadata, so someone made co-host gets the controls straight away.
    const { metadata } = useParticipantInfo({ participant: localParticipant });
    const host = metadata ? !!metadataOf({ metadata }).host : startedAsHost;
    const participants = useParticipants();
    const activities = useActivities();
    const [meeting, setMeeting] = useState(initial);
    const [panel, setPanel] = useState<'people' | 'chat' | 'host' | 'settings' | 'activities' | null>(null);
    const [layout, setLayout] = useState<'auto' | 'grid'>('auto');
    const [reactionsOpen, setReactionsOpen] = useState(false);
    const [floating, setFloating] = useState<{ id: number; emoji: string; name: string }[]>([]);
    const [knocks, setKnocks] = useState<Knock[]>([]);
    const [now, setNow] = useState(() => new Date());
    const hand = useParticipantAttribute('hand', { participant: localParticipant });
    const { chatMessages, send } = useChat();
    const [draft, setDraft] = useState('');
    const [unreadChat, setUnreadChat] = useState(0);
    const [effects, setEffects] = useState<Effects>({ background: 'none', noiseSuppression: true });
    // Everyone sees when the meeting is being recorded, and is told when it starts.
    const recording = useIsRecording();
    const toldAboutRecording = useRef(false);
    useEffect(() => {
        if (recording && !toldAboutRecording.current) onNotice('This meeting is being recorded. Everyone in it can see that.');
        toldAboutRecording.current = recording;
    }, [recording]); // eslint-disable-line react-hooks/exhaustive-deps
    const toggleRecording = () =>
        requestJson(recording ? 'DELETE' : 'POST', route(recording ? 'meet.recording.stop' : 'meet.recording.start', meeting.code)).then(
            () => onNotice(recording ? 'Recording stops; it will be in your Drive, in Meet Recordings, shortly.' : 'Recording starts…'),
            fail,
        );
    const camera = localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
    const microphone = localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;

    // Background blur on whichever camera track is on (again when the camera comes back on).
    useEffect(() => {
        if (!camera) return;
        void applyBackground(camera, effects.background).catch(fail);
    }, [camera, effects.background]); // eslint-disable-line react-hooks/exhaustive-deps

    // Noise suppression: the browser's own, on the microphone track and for the next one.
    useEffect(() => {
        room.options.audioCaptureDefaults = { ...room.options.audioCaptureDefaults, noiseSuppression: effects.noiseSuppression };
        if (microphone && microphone.mediaStreamTrack.getSettings().noiseSuppression !== effects.noiseSuppression)
            void microphone.restartTrack({ ...room.options.audioCaptureDefaults }).catch(fail);
    }, [microphone, effects.noiseSuppression]); // eslint-disable-line react-hooks/exhaustive-deps
    const seenChat = useRef(0);

    useEffect(() => {
        const timer = window.setInterval(() => setNow(new Date()), 30_000);
        return () => window.clearInterval(timer);
    }, []);

    // Chat that arrives while the panel is shut.
    useEffect(() => {
        if (panel === 'chat') {
            seenChat.current = chatMessages.length;
            setUnreadChat(0);
        } else setUnreadChat(chatMessages.length - seenChat.current);
    }, [chatMessages.length, panel]);

    // Hosts hear who's asking to join.
    useEffect(() => {
        if (!host) return;
        const load = () =>
            requestJson<{ knocks: Knock[] }>('GET', route('meet.knocks', meeting.code)).then(
                (result) => setKnocks(result.knocks),
                () => undefined,
            );
        void load();
        const timer = window.setInterval(load, 3_000);
        return () => window.clearInterval(timer);
    }, [host, meeting.code]);

    const reaction = (emoji: string, name: string) => {
        const id = Date.now() + Math.random();
        setFloating((current) => [...current, { id, emoji, name }]);
        window.setTimeout(() => setFloating((current) => current.filter((each) => each.id !== id)), 3_500);
    };
    const { send: sendReaction } = useDataChannel('reactions', (message) =>
        reaction(decoder.decode(message.payload), message.from?.name || message.from?.identity || ''),
    );

    const fail = (error: unknown) => onNotice((error as Error).message);
    const answer = (knock: Knock, admit: boolean) =>
        requestJson('POST', route('meet.knocks.answer', [meeting.code, knock.id]), { admit }).then(
            () => setKnocks((current) => current.filter((each) => each.id !== knock.id)),
            fail,
        );
    const change = (changes: Partial<MeetingInfo>) =>
        requestJson<MeetingInfo>('PATCH', route('meet.update', meeting.code), changes).then(
            (updated) => setMeeting({ ...meeting, ...updated }),
            fail,
        );
    const hostAction = (name: 'meet.mute' | 'meet.remove', identity: string) =>
        requestJson('POST', route(name, [meeting.code, identity])).catch(fail);
    const raised = participants
        .filter((participant) => participant.attributes.hand)
        .sort((a, b) => Number(a.attributes.hand) - Number(b.attributes.hand));
    const sorted = useMemo(
        () => [...participants].sort((a, b) => Number(b.isLocal) - Number(a.isLocal) || (a.name || a.identity).localeCompare(b.name || b.identity)),
        [participants],
    );

    return (
        <div className="flex h-svh flex-col bg-neutral-900 text-white">
            <RoomAudioRenderer />
            {placement.room && (
                <div className="flex items-center justify-center gap-4 bg-sky-900 px-4 py-2 text-sm">
                    <span>
                        You’re in a breakout room: <b>{placement.room.name}</b>
                    </span>
                    {host && (
                        <button type="button" className="rounded-full bg-white/15 px-3 py-0.5 hover:bg-white/25" onClick={() => onMove(0)}>
                            Return to the main room
                        </button>
                    )}
                </div>
            )}
            <div className="relative flex min-h-0 flex-1">
                <Stage layout={layout} />
                {panel && (
                    <aside
                        className="m-3 ml-0 flex w-80 shrink-0 flex-col overflow-hidden rounded-xl bg-white text-neutral-900"
                        aria-label="Meeting panel"
                    >
                        <div className="flex items-center justify-between px-5 py-4">
                            <h2 className="text-lg">
                                {panel === 'people'
                                    ? 'People'
                                    : panel === 'chat'
                                      ? 'In-call messages'
                                      : panel === 'settings'
                                        ? 'Settings'
                                        : panel === 'activities'
                                          ? 'Activities'
                                          : 'Host controls'}
                            </h2>
                            <button
                                type="button"
                                aria-label="Close panel"
                                className="rounded-full p-1.5 hover:bg-neutral-100"
                                onClick={() => setPanel(null)}
                            >
                                <X className="size-5" />
                            </button>
                        </div>
                        {panel === 'people' && (
                            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
                                {host && knocks.length > 0 && (
                                    <section className="mb-3 rounded-lg border p-2">
                                        <p className="px-1 pb-1 text-xs font-medium text-neutral-500">Waiting to join</p>
                                        {knocks.map((knock) => (
                                            <div key={knock.id} className="flex items-center gap-2 px-1 py-1 text-sm">
                                                <span className="min-w-0 flex-1 truncate">{knock.name}</span>
                                                <button
                                                    type="button"
                                                    className="text-red-600 hover:underline"
                                                    onClick={() => void answer(knock, false)}
                                                >
                                                    Deny
                                                </button>
                                                <button
                                                    type="button"
                                                    className="font-medium text-sky-700 hover:underline"
                                                    onClick={() => void answer(knock, true)}
                                                >
                                                    Admit
                                                </button>
                                            </div>
                                        ))}
                                    </section>
                                )}
                                {host && (
                                    <button
                                        type="button"
                                        className="mb-2 w-full rounded-full border px-3 py-1.5 text-sm hover:bg-neutral-50"
                                        onClick={() =>
                                            void requestJson('POST', route('meet.mute-all', meeting.code)).then(
                                                () => onNotice('Everyone is muted.'),
                                                fail,
                                            )
                                        }
                                    >
                                        Mute all
                                    </button>
                                )}
                                {raised.length > 0 && (
                                    <section className="mb-3 rounded-lg border p-2">
                                        <p className="px-1 pb-1 text-xs font-medium text-neutral-500">Raised hands, in order</p>
                                        <ol>
                                            {raised.map((participant, index) => (
                                                <li key={participant.identity} className="flex items-center gap-2 px-1 py-1 text-sm">
                                                    <span className="w-4 text-xs text-neutral-500">{index + 1}</span>
                                                    <Hand className="size-4 text-amber-500" />
                                                    <span className="min-w-0 flex-1 truncate">
                                                        {participant.name || participant.identity}
                                                        {participant.isLocal && ' (You)'}
                                                    </span>
                                                    {(host || participant.isLocal) && (
                                                        <button
                                                            type="button"
                                                            className="text-xs text-sky-700 hover:underline"
                                                            onClick={() =>
                                                                void (
                                                                    participant.isLocal
                                                                        ? raiseHand(meeting.code, token, false)
                                                                        : requestJson(
                                                                              'POST',
                                                                              route('meet.lower-hand', [meeting.code, participant.identity]),
                                                                          )
                                                                ).catch(fail)
                                                            }
                                                        >
                                                            Lower hand
                                                        </button>
                                                    )}
                                                </li>
                                            ))}
                                        </ol>
                                    </section>
                                )}
                                <p className="px-1 pb-1 text-xs font-medium text-neutral-500">In the meeting ({participants.length})</p>
                                <ul>
                                    {sorted.map((participant) => {
                                        const info = metadataOf(participant);
                                        return (
                                            <li
                                                key={participant.identity}
                                                className="group flex items-center gap-3 rounded-md px-1 py-1.5 text-sm hover:bg-neutral-50"
                                            >
                                                <span
                                                    className="flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-medium text-white"
                                                    style={{ background: `hsl(${hue(participant.identity)} 45% 45%)` }}
                                                >
                                                    {initials(participant.name || participant.identity)}
                                                </span>
                                                <span className="min-w-0 flex-1">
                                                    <span className="block truncate">
                                                        {participant.name || participant.identity}
                                                        {participant.isLocal && ' (You)'}
                                                    </span>
                                                    <span className="block text-xs text-neutral-500">
                                                        {info.host ? 'Meeting host' : info.guest ? 'Guest' : ''}
                                                        {participant.attributes.hand ? ' · Hand raised' : ''}
                                                    </span>
                                                </span>
                                                {participant.isMicrophoneEnabled ? (
                                                    <Mic className="size-4 text-neutral-500" />
                                                ) : (
                                                    <MicOff className="size-4 text-neutral-400" />
                                                )}
                                                {host && !participant.isLocal && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            aria-label={`Mute ${participant.name || participant.identity}`}
                                                            title="Mute"
                                                            className="rounded-full p-1 hover:bg-neutral-200"
                                                            onClick={() => void hostAction('meet.mute', participant.identity)}
                                                        >
                                                            <MicOff className="size-4" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label={`Remove ${participant.name || participant.identity} from the meeting`}
                                                            title="Remove from the meeting"
                                                            className="rounded-full p-1 hover:bg-neutral-200"
                                                            onClick={() =>
                                                                confirm(`Remove ${participant.name || participant.identity} from the meeting?`) &&
                                                                void hostAction('meet.remove', participant.identity)
                                                            }
                                                        >
                                                            <UserMinus className="size-4" />
                                                        </button>
                                                        {info.user_id && !info.guest && info.user_id !== meeting.creator && (
                                                            <button
                                                                type="button"
                                                                aria-label={
                                                                    meeting.co_hosts.includes(info.user_id)
                                                                        ? `Remove ${participant.name} as co-host`
                                                                        : `Make ${participant.name} a co-host`
                                                                }
                                                                title={meeting.co_hosts.includes(info.user_id) ? 'Remove as co-host' : 'Make co-host'}
                                                                className="rounded-full p-1 hover:bg-neutral-200"
                                                                onClick={() =>
                                                                    void change({
                                                                        co_hosts: meeting.co_hosts.includes(info.user_id!)
                                                                            ? meeting.co_hosts.filter((id) => id !== info.user_id)
                                                                            : [...meeting.co_hosts, info.user_id!],
                                                                    })
                                                                }
                                                            >
                                                                {meeting.co_hosts.includes(info.user_id) ? (
                                                                    <ShieldOff className="size-4" />
                                                                ) : (
                                                                    <ShieldPlus className="size-4" />
                                                                )}
                                                            </button>
                                                        )}
                                                    </>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        )}
                        {panel === 'chat' && (
                            <>
                                <p className="mx-4 rounded-md bg-neutral-100 p-2 text-xs text-neutral-600">
                                    Messages can only be seen by people in the call and are deleted when the call ends.
                                </p>
                                <ul className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-3 text-sm">
                                    {chatMessages.map((message) => (
                                        <li key={message.id}>
                                            <p className="text-xs">
                                                <span className="font-medium">
                                                    {message.from?.isLocal ? 'You' : message.from?.name || message.from?.identity}
                                                </span>{' '}
                                                <span className="text-neutral-500">
                                                    {new Date(message.timestamp).toLocaleTimeString(undefined, {
                                                        hour: '2-digit',
                                                        minute: '2-digit',
                                                    })}
                                                </span>
                                            </p>
                                            <p className="break-words whitespace-pre-wrap">{message.message}</p>
                                        </li>
                                    ))}
                                </ul>
                                <form
                                    className="m-3 flex items-center gap-2 rounded-full bg-neutral-100 px-4 py-2"
                                    onSubmit={(event) => {
                                        event.preventDefault();
                                        if (!draft.trim()) return;
                                        void send(draft.trim()).then(() => setDraft(''), fail);
                                    }}
                                >
                                    <input
                                        aria-label="Send a message"
                                        placeholder="Send a message"
                                        className="min-w-0 flex-1 bg-transparent text-sm outline-none"
                                        value={draft}
                                        maxLength={2000}
                                        onChange={(event) => setDraft(event.target.value)}
                                    />
                                    <button
                                        type="submit"
                                        className="text-sm font-medium text-sky-700 disabled:text-neutral-400"
                                        disabled={!draft.trim()}
                                    >
                                        Send
                                    </button>
                                </form>
                            </>
                        )}
                        {panel === 'activities' && <Activities activities={activities} host={host} />}
                        {panel === 'settings' && <DeviceSettings effects={effects} onEffects={setEffects} onError={fail} />}
                        {panel === 'host' && (
                            <div className="space-y-4 px-5 pb-5 text-sm">
                                <label className="flex items-start justify-between gap-3">
                                    <span>
                                        <span className="block font-medium">Quick access</span>
                                        <span className="block text-xs text-neutral-500">
                                            People in {meeting.organization} join without asking. Off: everyone but the hosts asks to join.
                                        </span>
                                    </span>
                                    <input
                                        type="checkbox"
                                        className="mt-1"
                                        checked={meeting.quick_access}
                                        onChange={(event) => void change({ quick_access: event.target.checked })}
                                    />
                                </label>
                                <label className="flex items-start justify-between gap-3">
                                    <span>
                                        <span className="block font-medium">Lock the meeting</span>
                                        <span className="block text-xs text-neutral-500">Nobody new can join or ask to; the hosts still can.</span>
                                    </span>
                                    <input
                                        type="checkbox"
                                        className="mt-1"
                                        checked={meeting.locked}
                                        onChange={(event) => void change({ locked: event.target.checked })}
                                    />
                                </label>
                                <button
                                    type="button"
                                    className="w-full rounded-full border px-3 py-1.5 hover:bg-neutral-50"
                                    onClick={() =>
                                        void requestJson('POST', route('meet.mute-all', meeting.code)).then(
                                            () => onNotice('Everyone is muted.'),
                                            fail,
                                        )
                                    }
                                >
                                    Mute everyone
                                </button>
                                <hr />
                                <BreakoutPlanner
                                    code={meeting.code}
                                    plan={meeting.breakouts}
                                    participants={participants}
                                    onVisit={onMove}
                                    onError={fail}
                                />
                            </div>
                        )}
                    </aside>
                )}
                {/* Reactions float up from the bottom. */}
                <div className="pointer-events-none absolute bottom-4 left-6 flex flex-col-reverse gap-1" aria-live="polite">
                    {floating.map((each) => (
                        <span key={each.id} className="animate-in fade-in slide-in-from-bottom-8 flex items-center gap-2 duration-500">
                            <span className="text-3xl">{each.emoji}</span>
                            <span className="rounded-full bg-black/60 px-2 py-0.5 text-xs">{each.name}</span>
                        </span>
                    ))}
                </div>
                {host && knocks.length > 0 && panel !== 'people' && (
                    <div className="absolute top-4 right-4 w-80 rounded-xl bg-white p-4 text-sm text-neutral-900 shadow-xl" role="alert">
                        <p className="font-medium">
                            {knocks.length === 1 ? `${knocks[0].name} wants to join this call` : `${knocks.length} people want to join this call`}
                        </p>
                        <div className="mt-3 flex justify-end gap-3">
                            {knocks.length === 1 ? (
                                <>
                                    <button type="button" className="text-red-600 hover:underline" onClick={() => void answer(knocks[0], false)}>
                                        Deny entry
                                    </button>
                                    <button
                                        type="button"
                                        className="font-medium text-sky-700 hover:underline"
                                        onClick={() => void answer(knocks[0], true)}
                                    >
                                        Admit
                                    </button>
                                </>
                            ) : (
                                <button type="button" className="font-medium text-sky-700 hover:underline" onClick={() => setPanel('people')}>
                                    View all
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>

            <footer className="flex h-20 shrink-0 items-center gap-3 px-6">
                <span className="hidden w-64 truncate text-sm md:block">
                    {now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} | {meeting.title || meeting.code}
                    {meeting.locked && <Lock className="ml-2 inline size-3.5" aria-label="Locked" />}
                    {recording && (
                        <span className="ml-2 inline-flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-xs font-medium" role="status">
                            <span className="size-2 animate-pulse rounded-full bg-white" /> REC
                        </span>
                    )}
                </span>
                <div className="flex flex-1 items-center justify-center gap-2">
                    <RoundButton
                        label={isMicrophoneEnabled ? 'Turn off microphone' : 'Turn on microphone'}
                        active={isMicrophoneEnabled}
                        onClick={() => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled).catch(fail)}
                    >
                        {isMicrophoneEnabled ? <Mic className="size-5" /> : <MicOff className="size-5" />}
                    </RoundButton>
                    <RoundButton
                        label={isCameraEnabled ? 'Turn off camera' : 'Turn on camera'}
                        active={isCameraEnabled}
                        onClick={() => void localParticipant.setCameraEnabled(!isCameraEnabled).catch(fail)}
                    >
                        {isCameraEnabled ? <Video className="size-5" /> : <VideoOff className="size-5" />}
                    </RoundButton>
                    <div className="relative">
                        <RoundButton label="Send a reaction" onClick={() => setReactionsOpen((open) => !open)}>
                            <SmilePlus className="size-5" />
                        </RoundButton>
                        {reactionsOpen && (
                            <div className="absolute bottom-14 left-1/2 flex -translate-x-1/2 gap-1 rounded-full bg-neutral-800 p-1.5 shadow-lg">
                                {REACTIONS.map((emoji) => (
                                    <button
                                        key={emoji}
                                        type="button"
                                        aria-label={`React with ${emoji}`}
                                        className="rounded-full p-1.5 text-2xl hover:bg-neutral-700"
                                        onClick={() => {
                                            void sendReaction(encoder.encode(emoji), { reliable: true });
                                            reaction(emoji, 'You');
                                        }}
                                    >
                                        {emoji}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                    <RoundButton
                        label={isScreenShareEnabled ? 'Stop presenting' : 'Present now'}
                        className={isScreenShareEnabled ? 'bg-sky-300 text-neutral-900 hover:bg-sky-200' : undefined}
                        onClick={() => void localParticipant.setScreenShareEnabled(!isScreenShareEnabled, { audio: true }).catch(fail)}
                    >
                        <MonitorUp className="size-5" />
                    </RoundButton>
                    <RoundButton
                        label={hand ? 'Lower hand' : 'Raise hand'}
                        className={hand ? 'bg-sky-300 text-neutral-900 hover:bg-sky-200' : undefined}
                        onClick={() => void raiseHand(meeting.code, token, !hand).catch(fail)}
                    >
                        <Hand className="size-5" />
                    </RoundButton>
                    <RoundButton
                        label={layout === 'auto' ? 'Show everyone in a grid' : 'Spotlight the presenter'}
                        onClick={() => setLayout(layout === 'auto' ? 'grid' : 'auto')}
                    >
                        {layout === 'auto' ? <LayoutGrid className="size-5" /> : <PanelsTopLeft className="size-5" />}
                    </RoundButton>
                    {host && meeting.can_record && (
                        <RoundButton
                            label={recording ? 'Stop recording' : 'Record the meeting'}
                            className={recording ? 'bg-red-600 hover:bg-red-500' : undefined}
                            onClick={() => void toggleRecording()}
                        >
                            <Disc className="size-5" />
                        </RoundButton>
                    )}
                    <LeaveButton host={host} code={meeting.code} onLeave={() => void room.disconnect()} onError={fail} />
                </div>
                <div className="flex w-64 items-center justify-end gap-1">
                    <PanelButton
                        label="People"
                        count={participants.length}
                        active={panel === 'people'}
                        onClick={() => setPanel(panel === 'people' ? null : 'people')}
                    >
                        <Users className="size-5" />
                        {host && knocks.length > 0 && <span className="absolute top-1 right-1 size-2.5 rounded-full bg-sky-400" />}
                    </PanelButton>
                    <PanelButton label="Chat with everyone" active={panel === 'chat'} onClick={() => setPanel(panel === 'chat' ? null : 'chat')}>
                        <MessageSquare className="size-5" />
                        {unreadChat > 0 && <span className="absolute top-1 right-1 size-2.5 rounded-full bg-sky-400" />}
                    </PanelButton>
                    {host && (
                        <PanelButton label="Host controls" active={panel === 'host'} onClick={() => setPanel(panel === 'host' ? null : 'host')}>
                            <ShieldCheck className="size-5" />
                        </PanelButton>
                    )}
                    <PanelButton
                        label="Activities"
                        active={panel === 'activities'}
                        onClick={() => setPanel(panel === 'activities' ? null : 'activities')}
                    >
                        <Shapes className="size-5" />
                        {activities.polls.some((poll) => poll.open && poll.votes[activities.me] === undefined) && panel !== 'activities' && (
                            <span className="absolute top-1 right-1 size-2.5 rounded-full bg-sky-400" />
                        )}
                    </PanelButton>
                    <PanelButton label="Settings" active={panel === 'settings'} onClick={() => setPanel(panel === 'settings' ? null : 'settings')}>
                        <Settings className="size-5" />
                    </PanelButton>
                </div>
            </footer>
        </div>
    );
}

function PanelButton({
    label,
    count,
    active,
    onClick,
    children,
}: {
    label: string;
    count?: number;
    active: boolean;
    onClick: () => void;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            aria-pressed={active}
            title={label}
            onClick={onClick}
            className={cn('relative flex h-11 items-center gap-1 rounded-full px-3', active ? 'bg-sky-300/20 text-sky-300' : 'hover:bg-white/10')}
        >
            {children}
            {count !== undefined && <span className="text-xs">{count}</span>}
        </button>
    );
}

/** Leave; hosts may end the meeting for everyone instead. */
function LeaveButton({ host, code, onLeave, onError }: { host: boolean; code: string; onLeave: () => void; onError: (error: unknown) => void }) {
    const [open, setOpen] = useState(false);
    if (!host)
        return (
            <RoundButton label="Leave call" danger onClick={onLeave}>
                <PhoneOff className="size-5" />
            </RoundButton>
        );

    return (
        <div className="relative">
            <RoundButton label="Leave call" danger onClick={() => setOpen((value) => !value)}>
                <PhoneOff className="size-5" />
            </RoundButton>
            {open && (
                <div className="absolute bottom-14 left-1/2 w-56 -translate-x-1/2 overflow-hidden rounded-lg bg-white text-sm text-neutral-900 shadow-xl">
                    <button type="button" className="block w-full px-4 py-2.5 text-left hover:bg-neutral-100" onClick={onLeave}>
                        Just leave the call
                    </button>
                    <button
                        type="button"
                        className="block w-full px-4 py-2.5 text-left text-red-700 hover:bg-neutral-100"
                        onClick={() => void requestJson('POST', route('meet.end', code)).then(onLeave, onError)}
                    >
                        End the call for everyone
                    </button>
                </div>
            )}
        </div>
    );
}

interface Effects {
    /** 'none', 'blur-5' / 'blur-15' (radius in pixels), or 'image-…' for one of the built-in backgrounds. */
    background: string;
    noiseSuppression: boolean;
}

/** Built-in backgrounds, painted in the browser: nothing to fetch, nothing of anyone's to license. */
const BACKGROUNDS: { key: string; name: string; stops: string[] }[] = [
    { key: 'image-sky', name: 'Sky', stops: ['#cfe8ff', '#7fb6ef', '#3d7cc9'] },
    { key: 'image-dusk', name: 'Dusk', stops: ['#2b1d52', '#8a3d7a', '#f08a5d'] },
    { key: 'image-forest', name: 'Forest', stops: ['#d8ead2', '#6aa36f', '#2f5d3a'] },
    { key: 'image-paper', name: 'Paper', stops: ['#faf7f2', '#ece5d8', '#d6cbb6'] },
];

const backgroundImages = new Map<string, string>();
// Your own pictures: read on this device and used from here, never uploaded.
let ownPictures = 0;
function ownBackground(file: File): string {
    const key = `image-own-${++ownPictures}`;
    backgroundImages.set(key, URL.createObjectURL(file));
    return key;
}
function backgroundImage(key: string): string {
    const known = backgroundImages.get(key);
    if (known) return known;
    const preset = BACKGROUNDS.find((each) => each.key === key) ?? BACKGROUNDS[0];
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const context = canvas.getContext('2d')!;
    const gradient = context.createLinearGradient(0, 0, 1280, 720);
    preset.stops.forEach((colour, index) => gradient.addColorStop(index / (preset.stops.length - 1), colour));
    context.fillStyle = gradient;
    context.fillRect(0, 0, 1280, 720);
    // A soft glow, so it reads as a room rather than a flat colour.
    const glow = context.createRadialGradient(900, 200, 40, 900, 200, 700);
    glow.addColorStop(0, 'rgba(255,255,255,0.35)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = glow;
    context.fillRect(0, 0, 1280, 720);
    const url = canvas.toDataURL('image/jpeg', 0.9);
    backgroundImages.set(key, url);
    return url;
}

// The background library (and MediaPipe in it) loads only when someone picks an effect; its files come from this server.
type BackgroundMode = { mode: 'background-blur'; blurRadius: number } | { mode: 'virtual-background'; imagePath: string } | { mode: 'disabled' };
type Backgrounder = { switchTo: (options: BackgroundMode) => Promise<void> };
const backgrounders = new WeakMap<LocalVideoTrack, Backgrounder>();

const modeFor = (background: string): BackgroundMode =>
    background.startsWith('blur-')
        ? { mode: 'background-blur', blurRadius: Number(background.slice(5)) }
        : background.startsWith('image-')
          ? { mode: 'virtual-background', imagePath: backgroundImage(background) }
          : { mode: 'disabled' };

async function applyBackground(track: LocalVideoTrack, background: string) {
    const mode = modeFor(background);
    const existing = backgrounders.get(track);
    if (existing) return existing.switchTo(mode);
    if (mode.mode === 'disabled') return;
    const { BackgroundProcessor, supportsBackgroundProcessors } = await import('@livekit/track-processors');
    if (!supportsBackgroundProcessors()) throw new Error('This browser can’t change your background.');
    const processor = BackgroundProcessor({
        ...mode,
        assetPaths: { tasksVisionFileSet: '/build/mediapipe', modelAssetPath: '/build/mediapipe/selfie_segmenter.tflite' },
    });
    await track.setProcessor(processor);
    backgrounders.set(track, processor);
}

/** Which camera, microphone and speakers the meeting uses, background blur and noise suppression; all take effect at once. */
function DeviceSettings({
    effects,
    onEffects,
    onError,
}: {
    effects: Effects;
    onEffects: (effects: Effects) => void;
    onError: (error: unknown) => void;
}) {
    const kinds: [MediaDeviceKind, string][] = [
        ['audioinput', 'Microphone'],
        ['audiooutput', 'Speakers'],
        ['videoinput', 'Camera'],
    ];

    return (
        <div className="space-y-4 px-5 pb-5 text-sm">
            {kinds.map(([kind, label]) => (
                <DevicePicker key={kind} kind={kind} label={label} onError={onError} />
            ))}
            <fieldset className="space-y-2">
                <legend className="mb-1 font-medium">Background</legend>
                <div className="grid grid-cols-4 gap-2">
                    {[
                        { key: 'none', name: 'No effect', style: { background: '#e5e5e5' } },
                        { key: 'blur-5', name: 'Slightly blur', style: { background: 'linear-gradient(135deg,#bbb,#888)', filter: 'blur(1px)' } },
                        { key: 'blur-15', name: 'Blur', style: { background: 'linear-gradient(135deg,#bbb,#666)', filter: 'blur(2px)' } },
                        ...BACKGROUNDS.map((preset) => ({
                            key: preset.key,
                            name: preset.name,
                            style: { background: `linear-gradient(135deg,${preset.stops.join(',')})` },
                        })),
                    ].map((option) => (
                        <button
                            key={option.key}
                            type="button"
                            aria-label={option.name}
                            aria-pressed={effects.background === option.key}
                            title={option.name}
                            onClick={() => onEffects({ ...effects, background: option.key })}
                            className={`aspect-video overflow-hidden rounded-md border-2 ${effects.background === option.key ? 'border-sky-600' : 'border-transparent'}`}
                        >
                            <span className="block size-full" style={option.style} />
                        </button>
                    ))}
                    {effects.background.startsWith('image-own-') && (
                        <button
                            type="button"
                            aria-label="Your picture"
                            aria-pressed
                            title="Your picture"
                            className="aspect-video overflow-hidden rounded-md border-2 border-sky-600"
                        >
                            <img src={backgroundImage(effects.background)} alt="" className="size-full object-cover" />
                        </button>
                    )}
                    <label
                        className="flex aspect-video cursor-pointer items-center justify-center rounded-md border-2 border-dashed border-neutral-300 text-xs text-neutral-500 hover:bg-neutral-50"
                        title="Use your own picture"
                    >
                        <ImagePlus className="size-4" aria-hidden />
                        <span className="sr-only">Use your own picture</span>
                        <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="sr-only"
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                if (file) onEffects({ ...effects, background: ownBackground(file) });
                                event.target.value = '';
                            }}
                        />
                    </label>
                </div>
                <span className="block text-xs text-neutral-500">Done on this device; your camera image never leaves it unchanged.</span>
            </fieldset>
            <label className="flex items-start gap-2">
                <input
                    type="checkbox"
                    className="mt-1"
                    checked={effects.noiseSuppression}
                    onChange={(event) => onEffects({ ...effects, noiseSuppression: event.target.checked })}
                />
                <span>
                    <span className="block font-medium">Noise suppression</span>
                    <span className="block text-xs text-neutral-500">Filters out background noise from your microphone.</span>
                </span>
            </label>
        </div>
    );
}

function DevicePicker({ kind, label, onError }: { kind: MediaDeviceKind; label: string; onError: (error: unknown) => void }) {
    const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({ kind, requestPermissions: false, onError });

    return (
        <label className="block space-y-1">
            <span className="block font-medium">{label}</span>
            {devices.length === 0 ? (
                <span className="block text-xs text-neutral-500">None found, or not allowed in this browser.</span>
            ) : (
                <select
                    className="w-full rounded-md border px-2 py-1.5"
                    value={activeDeviceId}
                    onChange={(event) => void setActiveMediaDevice(event.target.value).catch(onError)}
                >
                    {devices.map((device, index) => (
                        <option key={device.deviceId || index} value={device.deviceId}>
                            {device.label || `${label} ${index + 1}`}
                        </option>
                    ))}
                </select>
            )}
        </label>
    );
}
