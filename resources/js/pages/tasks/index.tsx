import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import AppLayout from '@/layouts/app-layout';
import { requestJson } from '@/lib/drive';
import { arrange, describeRepeat, dueLabel, overdue, positionBetween, type RepeatRule, type Task, type TaskList, type TaskOrder } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { Head } from '@inertiajs/react';
import {
    CalendarClock,
    Check,
    ChevronDown,
    ChevronRight,
    Circle,
    CircleCheck,
    GripVertical,
    IndentIncrease,
    ListTodo,
    MoreVertical,
    Plus,
    Repeat,
    Search,
    Star,
    Trash2,
    X,
} from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

type View = { kind: 'list'; id: string } | { kind: 'starred' };

const ORDERS: Record<TaskOrder, string> = { mine: 'My order', date: 'Date', starred: 'Starred first', title: 'Title' };

const storedOrder = (listId: string): TaskOrder => {
    try {
        const value = localStorage.getItem(`tasks.order.${listId}`);
        return value && value in ORDERS ? (value as TaskOrder) : 'mine';
    } catch {
        return 'mine';
    }
};

export default function TasksIndex({ lists: initialLists }: { lists: TaskList[] }) {
    const [lists, setLists] = useState(initialLists);
    const [view, setView] = useState<View>(() => {
        const wanted = new URLSearchParams(window.location.search).get('list');
        if (wanted === 'starred') return { kind: 'starred' };
        return { kind: 'list', id: initialLists.find((list) => list.id === wanted)?.id ?? initialLists[0].id };
    });
    const [openId, setOpenId] = useState<string | null>(null);
    const [focusId, setFocusId] = useState<string | null>(null);
    const [showCompleted, setShowCompleted] = useState(false);
    const [order, setOrderState] = useState<TaskOrder>('mine');
    const [listDialog, setListDialog] = useState<{ id: string | null; name: string } | null>(null);
    const [search, setSearch] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [dragging, setDragging] = useState<string | null>(null);
    const timers = useRef(new Map<string, number>());

    const list = view.kind === 'list' ? lists.find((each) => each.id === view.id) : undefined;
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        params.set('list', view.kind === 'starred' ? 'starred' : view.id);
        window.history.replaceState(window.history.state, '', `${window.location.pathname}?${params}`);
        if (view.kind === 'list') setOrderState(storedOrder(view.id));
        setOpenId(null);
    }, [view]);

    const setOrder = (value: TaskOrder) => {
        setOrderState(value);
        try {
            if (list) localStorage.setItem(`tasks.order.${list.id}`, value);
        } catch {
            // Remembering the order is a nicety.
        }
    };

    const allTasks = useMemo(() => lists.flatMap((each) => each.tasks), [lists]);
    const byId = useMemo(() => new Map(allTasks.map((task) => [task.id, task])), [allTasks]);
    const listName = (id: string) => lists.find((each) => each.id === id)?.name ?? '';
    const query = search.trim().toLowerCase();
    const matches = (task: Task) => !query || `${task.title ?? ''} ${task.notes ?? ''}`.toLowerCase().includes(query);

    const fail = (reason: unknown) => setError(reason instanceof Error ? reason.message : 'That didn’t work. Try again.');

    /** Change tasks here at once; the server follows. */
    const local = (change: (task: Task) => Task | null) =>
        setLists((current) => current.map((each) => ({ ...each, tasks: each.tasks.map(change).filter((task): task is Task => task !== null) })));
    const update = (task: Task, changes: Partial<Task>, { debounce = false } = {}) => {
        const now = new Date().toISOString();
        local((each) => {
            if (each.id === task.id)
                return { ...each, ...changes, ...('completed' in changes ? { completed_at: changes.completed ? now : null } : {}) };
            // Done with a task: its subtasks are done too.
            if (changes.completed && each.parent_id === task.id && !each.completed) return { ...each, completed: true, completed_at: now };
            if (changes.task_list_id && each.parent_id === task.id) return { ...each, task_list_id: changes.task_list_id };
            return each;
        });
        if (changes.task_list_id) {
            // Moving to another list: the task (and its subtasks) go with it.
            setLists((current) => {
                const moving = current.flatMap((each) => each.tasks).filter((each) => each.id === task.id || each.parent_id === task.id);
                const ids = new Set(moving.map((each) => each.id));
                return current.map((each) => ({
                    ...each,
                    tasks: [...each.tasks.filter((other) => !ids.has(other.id)), ...(each.id === changes.task_list_id ? moving : [])],
                }));
            });
        }
        // What's here stays: it's newer than the server's reply while typing goes on. A repeating task, done,
        // brings back the next one (and hands it the repeat).
        const send = () =>
            requestJson<Task & { next: Task | null }>('PATCH', route('tasks.update', task.id), changes)
                .then(({ next }) => {
                    if (!next) return;
                    local((each) => (each.id === task.id ? { ...each, repeat: null } : each));
                    setLists((current) => current.map((each) => (each.id === next.task_list_id ? { ...each, tasks: [...each.tasks, next] } : each)));
                })
                .catch(fail);
        const key = `${task.id}:${Object.keys(changes).join()}`;
        window.clearTimeout(timers.current.get(key));
        if (debounce) timers.current.set(key, window.setTimeout(send, 400));
        else send();
    };

    const create = async (attributes: Partial<Task> & { task_list_id: string }, focus = true) => {
        try {
            const task = await requestJson<Task>('POST', route('tasks.store'), attributes);
            setLists((current) => current.map((each) => (each.id === task.task_list_id ? { ...each, tasks: [...each.tasks, task] } : each)));
            if (focus) setFocusId(task.id);
            return task;
        } catch (reason) {
            fail(reason);
        }
    };

    const remove = (task: Task) => {
        local((each) => (each.id === task.id || each.parent_id === task.id ? null : each));
        if (openId === task.id) setOpenId(null);
        requestJson('DELETE', route('tasks.destroy', task.id)).catch(fail);
    };

    const addTask = () => {
        if (view.kind === 'starred') create({ task_list_id: lists[0].id, starred: true });
        else create({ task_list_id: view.id, ...(order === 'starred' ? { starred: true } : {}) });
    };

    /** Enter in a title: a new task just below. */
    const addBelow = (task: Task) => {
        const siblings = (list?.tasks ?? allTasks).filter((each) => each.parent_id === task.parent_id && each.task_list_id === task.task_list_id);
        const next = siblings.filter((each) => each.position > task.position).sort((a, b) => a.position - b.position)[0];
        create({
            task_list_id: task.task_list_id,
            parent_id: task.parent_id,
            position: positionBetween(task.position, next?.position),
            starred: view.kind === 'starred' || undefined,
        });
    };

    /** Tab: the task becomes a subtask of the one above; Shift+Tab: back to a task of its own. */
    const indent = (task: Task, out: boolean) => {
        const tasks = lists.find((each) => each.id === task.task_list_id)?.tasks ?? [];
        if (out) {
            const parent = byId.get(task.parent_id ?? '');
            if (!parent) return;
            const after = tasks.filter((each) => !each.parent_id && each.position > parent.position).sort((a, b) => a.position - b.position)[0];
            update(task, { parent_id: null, position: positionBetween(parent.position, after?.position) });
            setFocusId(task.id);
            return;
        }
        if (task.parent_id || tasks.some((each) => each.parent_id === task.id)) return;
        const rows = arrange(
            tasks.filter((each) => !each.completed),
            order,
        );
        const index = rows.findIndex((row) => row.task.id === task.id);
        const above = rows[index - 1];
        if (!above) return;
        const last = above.subtasks.at(-1);
        update(task, { parent_id: above.task.id, position: positionBetween(last?.position, undefined) });
        setFocusId(task.id);
    };

    /** Dropping a dragged task onto another: it goes just before it, at the same level. */
    const drop = (target: Task | null, parentId: string | null = null) => {
        const task = byId.get(dragging ?? '');
        setDragging(null);
        if (!task || !list || task.id === target?.id) return;
        const parent = target ? target.parent_id : parentId;
        if (parent && (parent === task.id || list.tasks.some((each) => each.parent_id === task.id))) return;
        const siblings = list.tasks
            .filter((each) => each.parent_id === parent && each.id !== task.id && !each.completed)
            .sort((a, b) => a.position - b.position);
        const index = target ? siblings.findIndex((each) => each.id === target.id) : siblings.length;
        update(task, { parent_id: parent, position: positionBetween(siblings[index - 1]?.position, siblings[index]?.position) });
    };

    const saveList = async (event: FormEvent) => {
        event.preventDefault();
        if (!listDialog?.name.trim()) return;
        try {
            if (listDialog.id) {
                await requestJson('PATCH', route('tasks.lists.update', listDialog.id), { name: listDialog.name });
                setLists((current) => current.map((each) => (each.id === listDialog.id ? { ...each, name: listDialog.name.trim() } : each)));
            } else {
                const created = await requestJson<{ id: string; name: string }>('POST', route('tasks.lists.store'), { name: listDialog.name });
                setLists((current) => [...current, { ...created, tasks: [] }]);
                setView({ kind: 'list', id: created.id });
            }
            setListDialog(null);
        } catch (reason) {
            fail(reason);
        }
    };

    const deleteList = async (target: TaskList) => {
        const open = target.tasks.filter((task) => !task.completed).length;
        if (!confirm(`Delete “${target.name}”${open ? ` and its ${open} open task${open === 1 ? '' : 's'}` : ''}?`)) return;
        try {
            await requestJson('DELETE', route('tasks.lists.destroy', target.id));
            const rest = lists.filter((each) => each.id !== target.id);
            setLists(rest);
            setView({ kind: 'list', id: rest[0].id });
        } catch (reason) {
            fail(reason);
        }
    };

    const clearCompleted = async (target: TaskList) => {
        const done = target.tasks.filter((task) => task.completed).length;
        if (!done || !confirm(`Delete ${done} completed task${done === 1 ? '' : 's'}?`)) return;
        setLists((current) =>
            current.map((each) => (each.id === target.id ? { ...each, tasks: each.tasks.filter((task) => !task.completed) } : each)),
        );
        requestJson('DELETE', route('tasks.lists.clear', target.id)).catch(fail);
    };

    const shownTasks = view.kind === 'starred' ? allTasks.filter((task) => task.starred) : (list?.tasks ?? []);
    const open = shownTasks.filter((task) => !task.completed);
    const rows = arrange(open, view.kind === 'starred' ? 'date' : order)
        .map(({ task, subtasks }) => ({ task, subtasks: subtasks.filter(matches), visible: matches(task) }))
        .filter((row) => row.visible || row.subtasks.length);
    // A starred subtask of an unstarred task shows on its own in Starred.
    const looseStarred = view.kind === 'starred' ? open.filter((task) => task.parent_id && !byId.get(task.parent_id)?.starred && matches(task)) : [];
    const completed = shownTasks
        .filter((task) => task.completed && matches(task))
        .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''));
    const openTask = openId ? byId.get(openId) : undefined;
    const title = view.kind === 'starred' ? 'Starred' : (list?.name ?? 'Tasks');

    const row = (task: Task, depth: 0 | 1, draggable: boolean) => (
        <TaskRow
            key={task.id}
            task={task}
            depth={depth}
            open={openId === task.id}
            focus={focusId === task.id}
            onFocused={() => setFocusId(null)}
            listName={view.kind === 'starred' ? listName(task.task_list_id) : null}
            draggable={draggable}
            dragging={dragging === task.id}
            onDragStart={() => setDragging(task.id)}
            onDragEnd={() => setDragging(null)}
            onDrop={() => drop(task)}
            onOpen={() => setOpenId(openId === task.id ? null : task.id)}
            onUpdate={(changes, debounce) => update(task, changes, { debounce })}
            onEnter={() => addBelow(task)}
            onIndent={(out) => indent(task, out)}
            onRemove={() => remove(task)}
        />
    );

    const searchBox = (
        <div className="relative max-w-3xl">
            <Search className="text-muted-foreground absolute top-1/2 left-4 size-4 -translate-y-1/2" />
            <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search tasks"
                className="bg-muted h-11 rounded-full pl-11"
            />
        </div>
    );

    return (
        <AppLayout app="tasks" search={searchBox}>
            <Head title={title} />
            <div className="flex min-w-0 flex-1 flex-col gap-4 px-4 pb-4 md:flex-row md:gap-2 md:pl-2">
                <aside className="flex w-full shrink-0 flex-col gap-1 md:w-60 md:pl-2">
                    <Button
                        size="lg"
                        variant="outline"
                        className="bg-background hover:bg-background mb-3 h-14 w-fit rounded-2xl border-none px-5 text-base shadow-md hover:shadow-lg"
                        onClick={addTask}
                    >
                        <Plus className="size-5" /> Create task
                    </Button>
                    <NavButton
                        active={view.kind === 'starred'}
                        onClick={() => setView({ kind: 'starred' })}
                        icon={<Star />}
                        count={allTasks.filter((task) => task.starred && !task.completed).length}
                    >
                        Starred
                    </NavButton>
                    <div className="mt-4 flex items-center justify-between px-4">
                        <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Lists</p>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="size-7"
                            aria-label="Create list"
                            onClick={() => setListDialog({ id: null, name: '' })}
                        >
                            <Plus />
                        </Button>
                    </div>
                    {lists.map((each) => (
                        <NavButton
                            key={each.id}
                            active={view.kind === 'list' && view.id === each.id}
                            onClick={() => setView({ kind: 'list', id: each.id })}
                            icon={<ListTodo />}
                            count={each.tasks.filter((task) => !task.completed).length}
                        >
                            {each.name}
                        </NavButton>
                    ))}
                </aside>

                <section className="bg-background flex min-w-0 flex-1 flex-col rounded-2xl p-4 lg:flex-row lg:gap-4" aria-label={title}>
                    <div className="mx-auto w-full max-w-2xl min-w-0 flex-1">
                        <div className="mb-2 flex min-h-10 items-center gap-2">
                            <h1 className="flex-1 truncate text-xl font-normal">{title}</h1>
                            {list && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button variant="ghost" size="icon" aria-label="List options">
                                            <MoreVertical />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-56">
                                        <DropdownMenuLabel>Sort by</DropdownMenuLabel>
                                        <DropdownMenuRadioGroup value={order} onValueChange={(value) => setOrder(value as TaskOrder)}>
                                            {Object.entries(ORDERS).map(([value, label]) => (
                                                <DropdownMenuRadioItem key={value} value={value}>
                                                    {label}
                                                </DropdownMenuRadioItem>
                                            ))}
                                        </DropdownMenuRadioGroup>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem onSelect={() => setListDialog({ id: list.id, name: list.name })}>
                                            Rename list
                                        </DropdownMenuItem>
                                        <DropdownMenuItem disabled={lists.length <= 1} onSelect={() => deleteList(list)}>
                                            Delete list
                                        </DropdownMenuItem>
                                        <DropdownMenuItem disabled={!list.tasks.some((task) => task.completed)} onSelect={() => clearCompleted(list)}>
                                            Delete all completed tasks
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
                        </div>

                        {error && (
                            <div
                                role="alert"
                                className="bg-destructive/10 text-destructive mb-2 flex items-center gap-2 rounded-lg px-3 py-2 text-sm"
                            >
                                <span className="flex-1">{error}</span>
                                <button type="button" aria-label="Dismiss" onClick={() => setError(null)}>
                                    <X className="size-4" />
                                </button>
                            </div>
                        )}

                        <button
                            type="button"
                            onClick={addTask}
                            className="text-primary hover:bg-muted mb-1 flex h-10 w-full items-center gap-3 rounded-lg px-2 text-sm font-medium"
                        >
                            <CircleCheck className="size-5" /> Add a task
                        </button>

                        <ul aria-label="Tasks" className="flex flex-col">
                            {rows.map(({ task, subtasks, visible }) => (
                                <li key={task.id}>
                                    {visible ? row(task, 0, view.kind === 'list' && order === 'mine' && !query) : null}
                                    {subtasks.length > 0 && (
                                        <ul aria-label={`Subtasks of ${task.title || 'task'}`}>
                                            {subtasks.map((subtask) => (
                                                <li key={subtask.id}>{row(subtask, 1, view.kind === 'list' && !query)}</li>
                                            ))}
                                        </ul>
                                    )}
                                </li>
                            ))}
                            {looseStarred.map((task) => (
                                <li key={task.id}>{row(task, 0, false)}</li>
                            ))}
                            {dragging && (
                                <li
                                    className="text-muted-foreground h-10 rounded-lg border border-dashed text-center text-xs leading-10"
                                    onDragOver={(event) => event.preventDefault()}
                                    onDrop={() => drop(null)}
                                >
                                    Drop here to move to the end
                                </li>
                            )}
                        </ul>

                        {rows.length === 0 && looseStarred.length === 0 && (
                            <div className="text-muted-foreground flex flex-col items-center gap-2 py-12 text-center text-sm">
                                <CircleCheck className="size-12 opacity-40" />
                                {query
                                    ? 'No tasks match your search.'
                                    : view.kind === 'starred'
                                      ? 'Star important tasks to see them here.'
                                      : completed.length
                                        ? 'All tasks complete. Nice work!'
                                        : 'No tasks yet. Add your to-dos and keep track of them here.'}
                            </div>
                        )}

                        {completed.length > 0 && (
                            <div className="mt-3 border-t pt-2">
                                <button
                                    type="button"
                                    className="hover:bg-muted flex h-10 w-full items-center gap-2 rounded-lg px-2 text-sm font-medium"
                                    aria-expanded={showCompleted}
                                    onClick={() => setShowCompleted((value) => !value)}
                                >
                                    {showCompleted ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                                    Completed ({completed.length})
                                </button>
                                {showCompleted && (
                                    <ul aria-label="Completed tasks">
                                        {completed.map((task) => (
                                            <li key={task.id} className="group hover:bg-muted/60 flex items-start gap-3 rounded-lg px-2 py-2">
                                                <button
                                                    type="button"
                                                    aria-label={`Mark “${task.title || 'task'}” not complete`}
                                                    onClick={() => update(task, { completed: false })}
                                                    className="text-primary mt-0.5"
                                                >
                                                    <Check className="size-5" />
                                                </button>
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-muted-foreground truncate text-sm line-through">
                                                        {task.title || 'Untitled task'}
                                                    </p>
                                                    {task.completed_at && (
                                                        <p className="text-muted-foreground text-xs">
                                                            Completed{' '}
                                                            {new Date(task.completed_at).toLocaleDateString(undefined, {
                                                                weekday: 'short',
                                                                day: 'numeric',
                                                                month: 'short',
                                                            })}
                                                            {view.kind === 'starred' && ` · ${listName(task.task_list_id)}`}
                                                        </p>
                                                    )}
                                                </div>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="size-8 opacity-0 group-hover:opacity-100 focus:opacity-100"
                                                    aria-label={`Delete “${task.title || 'task'}”`}
                                                    onClick={() => remove(task)}
                                                >
                                                    <Trash2 />
                                                </Button>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        )}
                    </div>

                    {openTask && (
                        <TaskDetails
                            key={openTask.id}
                            task={openTask}
                            lists={lists}
                            subtasks={allTasks.filter((task) => task.parent_id === openTask.id).sort((a, b) => a.position - b.position)}
                            onUpdate={(task, changes, debounce) => update(task, changes, { debounce })}
                            onAddSubtask={() => create({ task_list_id: openTask.task_list_id, parent_id: openTask.id })}
                            onRemove={(task) => remove(task)}
                            onClose={() => setOpenId(null)}
                            focusId={focusId}
                            onFocused={() => setFocusId(null)}
                        />
                    )}
                </section>
            </div>

            <Dialog open={listDialog !== null} onOpenChange={(value) => !value && setListDialog(null)}>
                <DialogContent className="sm:max-w-sm">
                    <form onSubmit={saveList} className="space-y-4">
                        <DialogHeader>
                            <DialogTitle>{listDialog?.id ? 'Rename list' : 'Create new list'}</DialogTitle>
                        </DialogHeader>
                        <Input
                            autoFocus
                            aria-label="List name"
                            placeholder="Enter name"
                            maxLength={255}
                            value={listDialog?.name ?? ''}
                            onChange={(event) => setListDialog((current) => current && { ...current, name: event.target.value })}
                        />
                        <DialogFooter>
                            <Button type="button" variant="ghost" onClick={() => setListDialog(null)}>
                                Cancel
                            </Button>
                            <Button disabled={!listDialog?.name.trim()}>{listDialog?.id ? 'Save' : 'Done'}</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}

function NavButton({
    active,
    onClick,
    icon,
    count,
    children,
}: {
    active: boolean;
    onClick: () => void;
    icon: ReactNode;
    count?: number;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-current={active ? 'page' : undefined}
            className={cn(
                'flex h-9 items-center gap-3 rounded-full px-4 text-left text-sm',
                active ? 'bg-primary/15 text-primary font-medium' : 'hover:bg-muted',
            )}
        >
            <span className="[&_svg]:size-4">{icon}</span>
            <span className="flex-1 truncate">{children}</span>
            {count !== undefined && count > 0 && <span className="text-xs">{count}</span>}
        </button>
    );
}

interface RowProps {
    task: Task;
    depth: 0 | 1;
    open: boolean;
    focus: boolean;
    onFocused: () => void;
    listName: string | null;
    draggable: boolean;
    dragging: boolean;
    onDragStart: () => void;
    onDragEnd: () => void;
    onDrop: () => void;
    onOpen: () => void;
    onUpdate: (changes: Partial<Task>, debounce?: boolean) => void;
    onEnter: () => void;
    onIndent: (out: boolean) => void;
    onRemove: () => void;
}

function TaskRow({
    task,
    depth,
    open,
    focus,
    onFocused,
    listName,
    draggable,
    dragging,
    onDragStart,
    onDragEnd,
    onDrop,
    onOpen,
    onUpdate,
    onEnter,
    onIndent,
    onRemove,
}: RowProps) {
    const [title, setTitle] = useState(task.title ?? '');
    const [over, setOver] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (document.activeElement !== input.current) setTitle(task.title ?? '');
    }, [task.title]);
    useEffect(() => {
        if (!focus) return;
        input.current?.focus();
        onFocused();
    }, [focus, onFocused]);
    const late = overdue(task);

    return (
        <div
            className={cn(
                'group hover:bg-muted/60 relative flex items-start gap-2 rounded-lg py-1.5 pr-1',
                depth ? 'pl-9' : 'pl-1',
                open && 'bg-primary/5',
                dragging && 'opacity-40',
                over && 'before:bg-primary before:absolute before:inset-x-0 before:top-0 before:h-0.5',
            )}
            draggable={draggable}
            onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                onDragStart();
            }}
            onDragEnd={onDragEnd}
            onDragOver={(event) => {
                if (!draggable) return;
                event.preventDefault();
                setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(event) => {
                event.preventDefault();
                setOver(false);
                onDrop();
            }}
        >
            <GripVertical
                className={cn('text-muted-foreground mt-1.5 size-4 shrink-0 cursor-grab opacity-0', draggable && 'group-hover:opacity-100')}
                aria-hidden="true"
            />
            <button
                type="button"
                className="text-muted-foreground hover:text-primary mt-1 shrink-0"
                aria-label={`Mark “${task.title || 'task'}” complete`}
                onClick={() => onUpdate({ completed: true })}
            >
                <Circle className="size-5 group-hover:hidden" />
                <Check className="hidden size-5 group-hover:block" />
            </button>
            <div className="min-w-0 flex-1">
                <input
                    ref={input}
                    value={title}
                    placeholder="Title"
                    aria-label="Task title"
                    maxLength={1024}
                    className="placeholder:text-muted-foreground w-full bg-transparent py-1 text-sm outline-none"
                    onChange={(event) => {
                        setTitle(event.target.value);
                        onUpdate({ title: event.target.value }, true);
                    }}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            onEnter();
                        } else if (event.key === 'Tab' && !event.altKey) {
                            event.preventDefault();
                            onIndent(event.shiftKey);
                        } else if (event.key === 'Backspace' && title === '' && !task.notes) {
                            event.preventDefault();
                            onRemove();
                        }
                    }}
                />
                {task.notes && (
                    <button type="button" onClick={onOpen} className="text-muted-foreground block w-full truncate text-left text-xs">
                        {task.notes}
                    </button>
                )}
                {(task.due_date || listName) && (
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                        {task.due_date && (
                            <button
                                type="button"
                                onClick={onOpen}
                                className={cn(
                                    'flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs',
                                    late ? 'border-destructive/40 text-destructive' : 'text-muted-foreground',
                                )}
                            >
                                <CalendarClock className="size-3.5" /> {dueLabel(task.due_date, task.due_time)}
                                {task.repeat && <Repeat className="size-3.5" aria-label={describeRepeat(task.repeat, task.due_date)} />}
                            </button>
                        )}
                        {listName && <span className="text-muted-foreground text-xs">{listName}</span>}
                    </div>
                )}
            </div>
            <Button
                variant="ghost"
                size="icon"
                className="size-8 shrink-0 opacity-0 group-hover:opacity-100 focus:opacity-100"
                aria-label={`Details for “${task.title || 'task'}”`}
                onClick={onOpen}
            >
                <MoreVertical />
            </Button>
            <Button
                variant="ghost"
                size="icon"
                className={cn('size-8 shrink-0', !task.starred && 'opacity-0 group-hover:opacity-100 focus:opacity-100')}
                aria-label={task.starred ? 'Remove star' : 'Add star'}
                aria-pressed={task.starred}
                onClick={() => onUpdate({ starred: !task.starred })}
            >
                <Star className={cn(task.starred && 'fill-amber-400 text-amber-500')} />
            </Button>
        </div>
    );
}

interface DetailsProps {
    task: Task;
    lists: TaskList[];
    subtasks: Task[];
    onUpdate: (task: Task, changes: Partial<Task>, debounce?: boolean) => void;
    onAddSubtask: () => void;
    onRemove: (task: Task) => void;
    onClose: () => void;
    focusId: string | null;
    onFocused: () => void;
}

/** The task's details: notes, date and time, list, subtasks. */
function TaskDetails({ task, lists, subtasks, onUpdate, onAddSubtask, onRemove, onClose, focusId, onFocused }: DetailsProps) {
    const [title, setTitle] = useState(task.title ?? '');
    const [notes, setNotes] = useState(task.notes ?? '');
    const canHaveSubtasks = !task.parent_id;

    return (
        <aside aria-label="Task details" className="mt-4 w-full shrink-0 rounded-xl border p-4 lg:mt-0 lg:w-80">
            <div className="mb-3 flex items-center gap-2">
                <p className="text-muted-foreground flex-1 text-xs font-medium tracking-wide uppercase">Details</p>
                <Button variant="ghost" size="icon" className="size-8" aria-label="Delete task" onClick={() => onRemove(task)}>
                    <Trash2 />
                </Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label="Close details" onClick={onClose}>
                    <X />
                </Button>
            </div>
            <div className="space-y-3">
                <Input
                    aria-label="Title"
                    placeholder="Title"
                    value={title}
                    maxLength={1024}
                    onChange={(event) => {
                        setTitle(event.target.value);
                        onUpdate(task, { title: event.target.value }, true);
                    }}
                />
                <textarea
                    aria-label="Details"
                    placeholder="Add details"
                    value={notes}
                    rows={4}
                    maxLength={20000}
                    className="border-input placeholder:text-muted-foreground focus-visible:ring-ring/50 w-full resize-y rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-[3px]"
                    onChange={(event) => {
                        setNotes(event.target.value);
                        onUpdate(task, { notes: event.target.value }, true);
                    }}
                />
                <div className="flex gap-2">
                    <label className="flex-1 text-xs">
                        <span className="text-muted-foreground mb-1 block">Date</span>
                        <Input
                            type="date"
                            value={task.due_date ?? ''}
                            onChange={(event) =>
                                onUpdate(task, { due_date: event.target.value || null, ...(event.target.value ? {} : { due_time: null }) })
                            }
                        />
                    </label>
                    <label className="w-28 text-xs">
                        <span className="text-muted-foreground mb-1 block">Time</span>
                        <Input
                            type="time"
                            disabled={!task.due_date}
                            value={task.due_time ?? ''}
                            onChange={(event) => onUpdate(task, { due_time: event.target.value || null })}
                        />
                    </label>
                </div>
                {task.due_date && <RepeatPicker task={task} onChange={(repeat) => onUpdate(task, { repeat })} />}
                {task.due_date && (
                    <button
                        type="button"
                        className="text-muted-foreground hover:text-foreground text-xs underline"
                        onClick={() => onUpdate(task, { due_date: null, due_time: null, repeat: null })}
                    >
                        Remove date
                    </button>
                )}
                {!task.parent_id && (
                    <label className="block text-xs">
                        <span className="text-muted-foreground mb-1 block">List</span>
                        <select
                            className="border-input h-9 w-full rounded-md border bg-transparent px-2 text-sm"
                            value={task.task_list_id}
                            onChange={(event) => onUpdate(task, { task_list_id: event.target.value })}
                        >
                            {lists.map((each) => (
                                <option key={each.id} value={each.id}>
                                    {each.name}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                {canHaveSubtasks && (
                    <div>
                        <p className="text-muted-foreground mb-1 text-xs">Subtasks</p>
                        <ul aria-label="Subtasks" className="space-y-1">
                            {subtasks.map((subtask) => (
                                <SubtaskLine
                                    key={subtask.id}
                                    task={subtask}
                                    focus={focusId === subtask.id}
                                    onFocused={onFocused}
                                    onUpdate={(changes, debounce) => onUpdate(subtask, changes, debounce)}
                                    onRemove={() => onRemove(subtask)}
                                />
                            ))}
                        </ul>
                        <Button variant="ghost" size="sm" className="text-primary mt-1 px-1" onClick={onAddSubtask}>
                            <IndentIncrease /> Add subtask
                        </Button>
                    </div>
                )}
            </div>
        </aside>
    );
}

function SubtaskLine({
    task,
    focus,
    onFocused,
    onUpdate,
    onRemove,
}: {
    task: Task;
    focus: boolean;
    onFocused: () => void;
    onUpdate: (changes: Partial<Task>, debounce?: boolean) => void;
    onRemove: () => void;
}) {
    const [title, setTitle] = useState(task.title ?? '');
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (!focus) return;
        input.current?.focus();
        onFocused();
    }, [focus, onFocused]);

    return (
        <li className="flex items-center gap-2">
            <button
                type="button"
                aria-label={task.completed ? 'Mark not complete' : 'Mark complete'}
                onClick={() => onUpdate({ completed: !task.completed })}
                className={task.completed ? 'text-primary' : 'text-muted-foreground'}
            >
                {task.completed ? <Check className="size-4" /> : <Circle className="size-4" />}
            </button>
            <input
                ref={input}
                value={title}
                placeholder="Title"
                aria-label="Subtask title"
                className={cn('min-w-0 flex-1 bg-transparent text-sm outline-none', task.completed && 'text-muted-foreground line-through')}
                onChange={(event) => {
                    setTitle(event.target.value);
                    onUpdate({ title: event.target.value }, true);
                }}
            />
            <button type="button" aria-label="Delete subtask" className="text-muted-foreground hover:text-foreground" onClick={onRemove}>
                <X className="size-4" />
            </button>
        </li>
    );
}

/** Repeat: the usual choices for the task's date, or a rule of your own. */
function RepeatPicker({ task, onChange }: { task: Task; onChange: (repeat: RepeatRule | null) => void }) {
    const [custom, setCustom] = useState(false);
    const [draft, setDraft] = useState<RepeatRule>(task.repeat ?? { freq: 'weekly', interval: 1 });
    const due = task.due_date!;
    const weekday = ((new Date(`${due}T00:00`).getDay() + 6) % 7) + 1;
    const presets: [string, RepeatRule | null][] = [
        ['Does not repeat', null],
        ['Daily', { freq: 'daily' }],
        [describeRepeat({ freq: 'weekly', weekdays: [weekday] }, due), { freq: 'weekly', weekdays: [weekday] }],
        ['Every weekday (Monday to Friday)', { freq: 'weekly', weekdays: [1, 2, 3, 4, 5] }],
        [describeRepeat({ freq: 'monthly' }, due), { freq: 'monthly' }],
        ['Yearly', { freq: 'yearly' }],
    ];
    const current = task.repeat ? presets.findIndex(([, rule]) => rule && JSON.stringify(rule) === JSON.stringify(task.repeat)) : 0;

    return (
        <div className="text-xs">
            <label className="block">
                <span className="text-muted-foreground mb-1 block">Repeat</span>
                <select
                    className="border-input h-9 w-full rounded-md border bg-transparent px-2 text-sm"
                    value={current >= 0 ? String(current) : 'custom'}
                    onChange={(event) => {
                        if (event.target.value === 'custom') {
                            setDraft(task.repeat ?? { freq: 'weekly', interval: 1, weekdays: [weekday] });
                            setCustom(true);
                        } else onChange(presets[Number(event.target.value)][1]);
                    }}
                >
                    {presets.map(([label], index) => (
                        <option key={label} value={index}>
                            {label}
                        </option>
                    ))}
                    {current < 0 && task.repeat && <option value="custom-current">{describeRepeat(task.repeat, due)}</option>}
                    <option value="custom">Custom…</option>
                </select>
            </label>
            {custom && (
                <div className="mt-2 space-y-2 rounded-md border p-2">
                    <div className="flex items-center gap-2">
                        Every
                        <Input
                            type="number"
                            min={1}
                            max={999}
                            className="h-8 w-16"
                            value={draft.interval ?? 1}
                            onChange={(event) => setDraft({ ...draft, interval: Math.max(1, Number(event.target.value) || 1) })}
                        />
                        <select
                            aria-label="Repeat every"
                            className="border-input h-8 rounded-md border bg-transparent px-2"
                            value={draft.freq}
                            onChange={(event) => setDraft({ ...draft, freq: event.target.value as RepeatRule['freq'] })}
                        >
                            <option value="daily">days</option>
                            <option value="weekly">weeks</option>
                            <option value="monthly">months</option>
                            <option value="yearly">years</option>
                        </select>
                    </div>
                    {draft.freq === 'weekly' && (
                        <div className="flex gap-1" role="group" aria-label="On">
                            {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                                const on = (draft.weekdays ?? [weekday]).includes(day);
                                return (
                                    <button
                                        key={day}
                                        type="button"
                                        aria-pressed={on}
                                        aria-label={new Date(2024, 0, day).toLocaleDateString(undefined, { weekday: 'long' })}
                                        className={cn('size-7 rounded-full', on ? 'bg-primary text-primary-foreground' : 'bg-muted')}
                                        onClick={() => {
                                            const days = draft.weekdays ?? [weekday];
                                            const next = on ? days.filter((each) => each !== day) : [...days, day].sort();
                                            setDraft({ ...draft, weekdays: next.length ? next : [day] });
                                        }}
                                    >
                                        {new Date(2024, 0, day).toLocaleDateString(undefined, { weekday: 'narrow' })}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                        Ends
                        <select
                            aria-label="Ends"
                            className="border-input h-8 rounded-md border bg-transparent px-2"
                            value={draft.until ? 'until' : draft.count ? 'count' : 'never'}
                            onChange={(event) =>
                                setDraft({
                                    ...draft,
                                    until: event.target.value === 'until' ? due : null,
                                    count: event.target.value === 'count' ? 10 : null,
                                })
                            }
                        >
                            <option value="never">Never</option>
                            <option value="until">On</option>
                            <option value="count">After</option>
                        </select>
                        {draft.until && (
                            <Input
                                type="date"
                                className="h-8 w-36"
                                value={draft.until}
                                onChange={(event) => setDraft({ ...draft, until: event.target.value || null })}
                            />
                        )}
                        {draft.count ? (
                            <>
                                <Input
                                    type="number"
                                    min={1}
                                    max={1000}
                                    className="h-8 w-16"
                                    value={draft.count}
                                    onChange={(event) => setDraft({ ...draft, count: Math.max(1, Number(event.target.value) || 1) })}
                                />
                                times
                            </>
                        ) : null}
                    </div>
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="ghost" size="sm" onClick={() => setCustom(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                                onChange(
                                    Object.fromEntries(
                                        Object.entries(draft).filter(([, value]) => value !== null && value !== undefined),
                                    ) as unknown as RepeatRule,
                                );
                                setCustom(false);
                            }}
                        >
                            Done
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}
