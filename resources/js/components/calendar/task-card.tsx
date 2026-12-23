import { Button } from '@/components/ui/button';
import { dueLabel, type Task } from '@/lib/tasks';
import { Link } from '@inertiajs/react';
import { Check, ListTodo, StickyNote, Trash2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const WIDTH = 360;

export const TASKS_CALENDAR = 'tasks';
export const TASK_COLOR = '#2563eb';

export type DueTask = Task & { list_name: string };

/** What you see when you click a task in Calendar: when it's due, its details, and a button to mark it done. */
export function TaskCard({
    task,
    anchor,
    onComplete,
    onDelete,
    onClose,
}: {
    task: DueTask;
    anchor: DOMRect;
    onComplete: (completed: boolean) => void;
    onDelete: () => void;
    onClose: () => void;
}) {
    const card = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState({ left: 0, top: 0 });
    useEffect(() => {
        const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
        window.addEventListener('keydown', escape);
        return () => window.removeEventListener('keydown', escape);
    }, [onClose]);
    useLayoutEffect(() => {
        const height = card.current?.offsetHeight ?? 160;
        const left = anchor.right + 8 + WIDTH < window.innerWidth ? anchor.right + 8 : Math.max(8, anchor.left - WIDTH - 8);
        setPosition({ left, top: Math.max(8, Math.min(anchor.top, window.innerHeight - height - 8)) });
    }, [anchor]);

    return (
        <>
            <div className="fixed inset-0 z-40" onClick={onClose} />
            <div
                ref={card}
                role="dialog"
                aria-label={task.title || '(No title)'}
                className="bg-background fixed z-50 rounded-xl border p-2 shadow-2xl"
                style={{ ...position, width: WIDTH }}
            >
                <div className="flex justify-end gap-1">
                    <button
                        type="button"
                        aria-label="Delete task"
                        title="Delete task"
                        className="rounded-full p-2 hover:bg-black/5"
                        onClick={onDelete}
                    >
                        <Trash2 className="size-4" />
                    </button>
                    <button type="button" aria-label="Close" className="rounded-full p-2 hover:bg-black/5" onClick={onClose}>
                        <X className="size-4" />
                    </button>
                </div>
                <div className="space-y-3 px-3 pb-3">
                    <div className="flex gap-3">
                        <span className="mt-1.5 size-3.5 shrink-0 rounded" style={{ background: TASK_COLOR }} />
                        <div>
                            <h2 className={task.completed ? 'text-muted-foreground text-xl leading-tight line-through' : 'text-xl leading-tight'}>
                                {task.title || '(No title)'}
                            </h2>
                            {task.due_date && <p className="text-muted-foreground mt-1 text-sm">{dueLabel(task.due_date, task.due_time)}</p>}
                        </div>
                    </div>
                    {task.notes && (
                        <p className="flex gap-3 text-sm">
                            <StickyNote className="text-muted-foreground size-4 shrink-0" />
                            <span className="whitespace-pre-wrap">{task.notes}</span>
                        </p>
                    )}
                    <p className="text-muted-foreground flex gap-3 text-sm">
                        <ListTodo className="size-4 shrink-0" />
                        <Link href={route('tasks.index', { list: task.task_list_id })} className="hover:underline">
                            {task.list_name}
                        </Link>
                    </p>
                    <div className="flex justify-end border-t pt-3">
                        <Button variant={task.completed ? 'outline' : 'default'} className="rounded-full" onClick={() => onComplete(!task.completed)}>
                            {task.completed ? (
                                'Mark uncompleted'
                            ) : (
                                <>
                                    <Check /> Mark completed
                                </>
                            )}
                        </Button>
                    </div>
                </div>
            </div>
        </>
    );
}
