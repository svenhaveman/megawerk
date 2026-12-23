import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { requestJson } from '@/lib/drive';
import { type Label, labelTree } from '@/lib/mail';
import { router } from '@inertiajs/react';
import { Pencil, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

export const LABEL_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948', '#7a7a7a'];

/** Mail settings → Labels: nested labels, their colours, and where each one shows. */
export function LabelSettings({ labels }: { labels: Label[] }) {
    const [name, setName] = useState('');
    const [parent, setParent] = useState('');
    const [error, setError] = useState<string | null>(null);
    const tree = labelTree(labels);
    const reload = () => router.reload({ only: ['labels', 'threads', 'counts'] });
    const fail = (failure: unknown) => setError((failure as Error).message);
    const update = (label: Label, changes: Record<string, unknown>) =>
        requestJson('PATCH', route('mail.labels.update', label.id), changes).then(() => (setError(null), reload()), fail);
    const create = (event: FormEvent) => {
        event.preventDefault();
        if (!name.trim()) return;
        void requestJson('POST', route('mail.labels.store'), {
            name: name.trim(),
            parent: parent || null,
            color: labels.find((each) => each.id === parent)?.color ?? LABEL_COLORS[labels.length % (LABEL_COLORS.length - 1)],
        }).then(() => (setName(''), setError(null), reload()), fail);
    };

    return (
        <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1">
            {tree.length > 0 && (
                <div className="text-muted-foreground grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-3 px-3 text-xs">
                    <span>Label</span>
                    <span className="w-32">In the label list</span>
                    <span className="w-16 text-center">On mail</span>
                    <span className="w-14" />
                </div>
            )}
            <ul className="space-y-1">
                {tree.map((label) => (
                    <li key={label.id} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-3 rounded-md border px-3 py-1.5 text-sm">
                        <span className="flex min-w-0 items-center gap-2" style={{ paddingLeft: `${label.depth}rem` }}>
                            <DropdownMenu>
                                <DropdownMenuTrigger
                                    className="size-3.5 shrink-0 rounded-full ring-offset-2 focus-visible:ring-2"
                                    style={{ background: label.color ?? '#999' }}
                                    aria-label={`Colour of ${label.name}`}
                                />
                                <DropdownMenuContent className="grid grid-cols-5 gap-1 p-2">
                                    {LABEL_COLORS.map((color) => (
                                        <DropdownMenuItem
                                            key={color}
                                            className="size-6 rounded-full p-0"
                                            style={{ background: color }}
                                            aria-label={color}
                                            onSelect={() => void update(label, { color })}
                                        />
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                            <span className="truncate" title={label.name}>
                                {label.leaf}
                            </span>
                        </span>
                        <select
                            className="border-input bg-background w-32 rounded-md border px-1 py-0.5 text-xs"
                            aria-label={`Show ${label.name} in the label list`}
                            value={label.show_in_menu}
                            onChange={(event) => void update(label, { show_in_menu: event.target.value })}
                        >
                            <option value="show">Show</option>
                            <option value="unread">Show if unread</option>
                            <option value="hide">Hide</option>
                        </select>
                        <span className="flex w-16 justify-center">
                            <input
                                type="checkbox"
                                aria-label={`Show ${label.name} on conversations in the list`}
                                checked={label.show_in_list}
                                onChange={(event) => void update(label, { show_in_list: event.target.checked })}
                            />
                        </span>
                        <span className="flex w-14 justify-end">
                            <button
                                type="button"
                                aria-label={`Rename ${label.name}`}
                                className="text-muted-foreground rounded p-1 hover:bg-black/5"
                                onClick={() => {
                                    const renamed = prompt('Label name', label.leaf)?.trim();
                                    if (renamed && renamed !== label.leaf) void update(label, { name: renamed });
                                }}
                            >
                                <Pencil className="size-4" />
                            </button>
                            <button
                                type="button"
                                aria-label={`Remove label ${label.name}`}
                                className="text-muted-foreground rounded p-1 hover:bg-black/5"
                                onClick={() =>
                                    confirm(
                                        label.hasChildren
                                            ? `Remove the label “${label.name}”? Its sub-labels move up a level, and messages keep their other labels.`
                                            : `Remove the label “${label.name}”? Messages keep their other labels.`,
                                    ) && requestJson('DELETE', route('mail.labels.destroy', label.id)).then(reload, fail)
                                }
                            >
                                <Trash2 className="size-4" />
                            </button>
                        </span>
                    </li>
                ))}
            </ul>
            <form onSubmit={create} className="flex flex-wrap gap-2">
                <Input
                    aria-label="New label"
                    placeholder="New label"
                    className="min-w-40 flex-1"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={100}
                />
                {labels.length > 0 && (
                    <select
                        aria-label="Nest under"
                        className="border-input bg-background rounded-md border px-2 text-sm"
                        value={parent}
                        onChange={(event) => setParent(event.target.value)}
                    >
                        <option value="">Not nested</option>
                        {tree.map((label) => (
                            <option key={label.id} value={label.id}>
                                {'  '.repeat(label.depth)}
                                {label.leaf}
                            </option>
                        ))}
                    </select>
                )}
                <Button disabled={!name.trim()}>Create</Button>
            </form>
            {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
    );
}
