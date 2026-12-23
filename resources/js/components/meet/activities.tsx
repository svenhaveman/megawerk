import { useDataChannel, useLocalParticipant, useRoomContext } from '@livekit/components-react';
import { type Participant, RoomEvent } from 'livekit-client';
import { Check, ThumbsUp, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/** Polls and questions live in the call, as Meet's chat does: shared over the data channel, gone when it ends. */
export interface Poll {
    id: string;
    question: string;
    options: string[];
    /** Who voted for which option (by identity), so changing your mind counts once. */
    votes: Record<string, number>;
    open: boolean;
    showResults: boolean;
}

export interface Question {
    id: string;
    text: string;
    from: string;
    at: number;
    upvotes: string[];
    answered: boolean;
    hidden: boolean;
}

type Message =
    | { type: 'state'; polls: Poll[]; questions: Question[] }
    | { type: 'poll'; poll: Poll }
    | { type: 'vote'; poll: string; option: number }
    | { type: 'question'; question: Question }
    | { type: 'upvote'; question: string }
    | { type: 'moderate'; question: string; answered?: boolean; hidden?: boolean };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const isHost = (participant?: Participant) => {
    try {
        return !!JSON.parse(participant?.metadata || '{}').host;
    } catch {
        return false;
    }
};
const newId = () => Math.random().toString(36).slice(2, 10);

/**
 * The state of polls and questions, kept by everyone in the call. Hosts start polls and moderate questions (only
 * messages from hosts' identities, whose metadata only MegaWerk can set, are taken for those); anyone votes and asks.
 * Hosts hand the current state to people as they join.
 */
export function useActivities() {
    const room = useRoomContext();
    const { localParticipant } = useLocalParticipant();
    const [polls, setPolls] = useState<Poll[]>([]);
    const [questions, setQuestions] = useState<Question[]>([]);
    const state = useRef({ polls, questions });
    state.current = { polls, questions };

    const apply = (message: Message, from?: Participant) => {
        const sender = from?.identity ?? localParticipant.identity;
        const host = from ? isHost(from) : isHost(localParticipant);
        switch (message.type) {
            case 'state':
                if (host) {
                    setPolls(message.polls);
                    setQuestions(message.questions);
                }
                break;
            case 'poll':
                if (host) setPolls((current) => [message.poll, ...current.filter((poll) => poll.id !== message.poll.id)]);
                break;
            case 'vote':
                setPolls((current) =>
                    current.map((poll) =>
                        poll.id === message.poll && poll.open ? { ...poll, votes: { ...poll.votes, [sender]: message.option } } : poll,
                    ),
                );
                break;
            case 'question':
                // Under the name the server gave the sender, not one they made up.
                setQuestions((current) =>
                    current.some((each) => each.id === message.question.id)
                        ? current
                        : [...current, { ...message.question, from: from ? from.name || from.identity : message.question.from, upvotes: [] }],
                );
                break;
            case 'upvote':
                setQuestions((current) =>
                    current.map((each) =>
                        each.id === message.question
                            ? {
                                  ...each,
                                  upvotes: each.upvotes.includes(sender) ? each.upvotes.filter((id) => id !== sender) : [...each.upvotes, sender],
                              }
                            : each,
                    ),
                );
                break;
            case 'moderate':
                if (host)
                    setQuestions((current) =>
                        current.map((each) =>
                            each.id === message.question
                                ? { ...each, answered: message.answered ?? each.answered, hidden: message.hidden ?? each.hidden }
                                : each,
                        ),
                    );
        }
    };

    const { send: publish } = useDataChannel('activities', (received) => {
        try {
            apply(JSON.parse(decoder.decode(received.payload)) as Message, received.from);
        } catch {
            // Not ours.
        }
    });
    const send = (message: Message, to?: string[]) => {
        if (!to) apply(message);
        return publish(encoder.encode(JSON.stringify(message)), { reliable: true, destinationIdentities: to });
    };

    // Someone joins: one host (the first by identity) tells them what's going on.
    useEffect(() => {
        const welcome = (participant: Participant) => {
            const hosts = [localParticipant, ...room.remoteParticipants.values()]
                .filter((each) => isHost(each))
                .map((each) => each.identity)
                .sort();
            if (hosts[0] !== localParticipant.identity || (!state.current.polls.length && !state.current.questions.length)) return;
            void send({ type: 'state', ...state.current }, [participant.identity]);
        };
        room.on(RoomEvent.ParticipantConnected, welcome);
        return () => {
            room.off(RoomEvent.ParticipantConnected, welcome);
        };
    });

    return { polls, questions, send, me: localParticipant.identity, myName: localParticipant.name || localParticipant.identity };
}

/** The Activities panel: polls (hosts start them, everyone votes) and Q&A (everyone asks and upvotes, hosts moderate). */
export function Activities({ activities, host }: { activities: ReturnType<typeof useActivities>; host: boolean }) {
    const { polls, questions, send, me, myName } = activities;
    const [tab, setTab] = useState<'polls' | 'questions'>('polls');
    const [question, setQuestion] = useState('');
    const [options, setOptions] = useState(['', '']);
    const [asking, setAsking] = useState('');
    const visible = questions
        .filter((each) => host || !each.hidden)
        .sort((a, b) => Number(a.answered) - Number(b.answered) || b.upvotes.length - a.upvotes.length || a.at - b.at);

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="mx-4 mb-2 flex rounded-full bg-neutral-100 p-1 text-sm">
                {(['polls', 'questions'] as const).map((each) => (
                    <button
                        key={each}
                        type="button"
                        className={`flex-1 rounded-full py-1 ${tab === each ? 'bg-white font-medium shadow-sm' : ''}`}
                        onClick={() => setTab(each)}
                    >
                        {each === 'polls' ? 'Polls' : `Q&A${questions.length ? ` (${questions.length})` : ''}`}
                    </button>
                ))}
            </div>
            {tab === 'polls' ? (
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4 text-sm">
                    {host && (
                        <form
                            className="space-y-2 rounded-lg border p-3"
                            onSubmit={(event) => {
                                event.preventDefault();
                                const choices = options.map((each) => each.trim()).filter(Boolean);
                                if (!question.trim() || choices.length < 2) return;
                                void send({
                                    type: 'poll',
                                    poll: { id: newId(), question: question.trim(), options: choices, votes: {}, open: true, showResults: false },
                                });
                                setQuestion('');
                                setOptions(['', '']);
                            }}
                        >
                            <input
                                aria-label="Poll question"
                                placeholder="Ask a question"
                                className="w-full rounded-md border px-2 py-1.5"
                                value={question}
                                maxLength={300}
                                onChange={(event) => setQuestion(event.target.value)}
                            />
                            {options.map((option, index) => (
                                <input
                                    key={index}
                                    aria-label={`Option ${index + 1}`}
                                    placeholder={`Option ${index + 1}`}
                                    className="w-full rounded-md border px-2 py-1.5"
                                    value={option}
                                    maxLength={100}
                                    onChange={(event) => setOptions(options.map((each, at) => (at === index ? event.target.value : each)))}
                                />
                            ))}
                            <div className="flex items-center justify-between">
                                {options.length < 10 && (
                                    <button type="button" className="text-sky-700 hover:underline" onClick={() => setOptions([...options, ''])}>
                                        Add an option
                                    </button>
                                )}
                                <button
                                    type="submit"
                                    className="ml-auto rounded-full bg-sky-700 px-4 py-1 text-white disabled:bg-neutral-300"
                                    disabled={!question.trim() || options.filter((each) => each.trim()).length < 2}
                                >
                                    Launch
                                </button>
                            </div>
                        </form>
                    )}
                    {polls.length === 0 && <p className="text-neutral-500">{host ? 'Start a poll for everyone in the call.' : 'No polls yet.'}</p>}
                    {polls.map((poll) => {
                        const counts = poll.options.map((_, index) => Object.values(poll.votes).filter((vote) => vote === index).length);
                        const total = Object.keys(poll.votes).length;
                        const mine = poll.votes[me];
                        const results = host || poll.showResults || !poll.open;
                        return (
                            <section key={poll.id} className="space-y-2 rounded-lg border p-3" aria-label={`Poll: ${poll.question}`}>
                                <p className="font-medium">{poll.question}</p>
                                {poll.options.map((option, index) => (
                                    <button
                                        key={index}
                                        type="button"
                                        disabled={!poll.open}
                                        onClick={() => void send({ type: 'vote', poll: poll.id, option: index })}
                                        className={`relative block w-full overflow-hidden rounded-md border px-3 py-1.5 text-left ${mine === index ? 'border-sky-600' : ''}`}
                                    >
                                        {results && (
                                            <span
                                                className="absolute inset-y-0 left-0 bg-sky-100"
                                                style={{ width: total ? `${(counts[index] / total) * 100}%` : 0 }}
                                            />
                                        )}
                                        <span className="relative flex justify-between gap-2">
                                            <span>
                                                {mine === index && <Check className="mr-1 inline size-3.5" />}
                                                {option}
                                            </span>
                                            {results && <span className="text-neutral-500">{counts[index]}</span>}
                                        </span>
                                    </button>
                                ))}
                                <p className="text-xs text-neutral-500">
                                    {total} {total === 1 ? 'vote' : 'votes'}
                                    {!poll.open && ' · Closed'}
                                </p>
                                {host && (
                                    <div className="flex gap-3 text-xs">
                                        <button
                                            type="button"
                                            className="text-sky-700 hover:underline"
                                            onClick={() => void send({ type: 'poll', poll: { ...poll, open: !poll.open } })}
                                        >
                                            {poll.open ? 'End the poll' : 'Reopen'}
                                        </button>
                                        <button
                                            type="button"
                                            className="text-sky-700 hover:underline"
                                            onClick={() => void send({ type: 'poll', poll: { ...poll, showResults: !poll.showResults } })}
                                        >
                                            {poll.showResults ? 'Hide results from everyone' : 'Show results to everyone'}
                                        </button>
                                    </div>
                                )}
                            </section>
                        );
                    })}
                </div>
            ) : (
                <>
                    <ul className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-3 text-sm">
                        {visible.length === 0 && <li className="text-neutral-500">No questions yet. Ask the first.</li>}
                        {visible.map((each) => (
                            <li key={each.id} className={`rounded-lg border p-3 ${each.hidden ? 'opacity-50' : ''}`}>
                                <p className="text-xs text-neutral-500">
                                    {each.from}
                                    {each.answered && ' · Answered'}
                                    {each.hidden && ' · Hidden'}
                                </p>
                                <p className="break-words whitespace-pre-wrap">{each.text}</p>
                                <div className="mt-2 flex items-center gap-3 text-xs">
                                    <button
                                        type="button"
                                        aria-pressed={each.upvotes.includes(me)}
                                        aria-label={`Upvote: ${each.text}`}
                                        className={`flex items-center gap-1 rounded-full border px-2 py-0.5 ${each.upvotes.includes(me) ? 'border-sky-600 text-sky-700' : ''}`}
                                        onClick={() => void send({ type: 'upvote', question: each.id })}
                                    >
                                        <ThumbsUp className="size-3" /> {each.upvotes.length}
                                    </button>
                                    {host && (
                                        <>
                                            <button
                                                type="button"
                                                className="text-sky-700 hover:underline"
                                                onClick={() => void send({ type: 'moderate', question: each.id, answered: !each.answered })}
                                            >
                                                {each.answered ? 'Not answered' : 'Mark answered'}
                                            </button>
                                            <button
                                                type="button"
                                                aria-label={each.hidden ? 'Show the question' : 'Hide the question'}
                                                className="ml-auto rounded p-0.5 hover:bg-neutral-100"
                                                onClick={() => void send({ type: 'moderate', question: each.id, hidden: !each.hidden })}
                                            >
                                                <Trash2 className="size-3.5" />
                                            </button>
                                        </>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                    <form
                        className="m-3 flex items-center gap-2 rounded-full bg-neutral-100 px-4 py-2"
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (!asking.trim()) return;
                            void send({
                                type: 'question',
                                question: {
                                    id: newId(),
                                    text: asking.trim(),
                                    from: myName,
                                    at: Date.now(),
                                    upvotes: [],
                                    answered: false,
                                    hidden: false,
                                },
                            });
                            setAsking('');
                        }}
                    >
                        <input
                            aria-label="Ask a question"
                            placeholder="Ask a question"
                            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
                            value={asking}
                            maxLength={500}
                            onChange={(event) => setAsking(event.target.value)}
                        />
                        <button type="submit" className="text-sm font-medium text-sky-700 disabled:text-neutral-400" disabled={!asking.trim()}>
                            Post
                        </button>
                    </form>
                </>
            )}
        </div>
    );
}
