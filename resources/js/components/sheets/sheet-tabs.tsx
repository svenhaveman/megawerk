import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { palette } from '@/lib/docs/constants';
import { cn } from '@/lib/utils';
import { ChevronDown, EyeOff, List, Plus } from 'lucide-react';
import { useState } from 'react';

interface Tab {
    id: string;
    name: string;
    color: string | null;
    hidden: boolean;
}

interface Props {
    tabs: Tab[];
    active: string;
    readOnly: boolean;
    summary: string | null;
    onSelect: (id: string) => void;
    onAdd: () => void;
    onRename: (id: string, name: string) => string | null;
    onDuplicate: (id: string) => void;
    onDelete: (id: string) => void;
    onLook: (id: string, look: { color?: string | null; hidden?: boolean }) => void;
    /** Move a sheet to a position among all sheets. */
    onMove: (id: string, to: number) => void;
}

const DRAG_TYPE = 'application/x-megawerk-sheet';

/** Sheet tabs along the bottom, with the selection summary on the right. */
export function SheetTabs({ tabs, active, readOnly, summary, onSelect, onAdd, onRename, onDuplicate, onDelete, onLook, onMove }: Props) {
    const [renaming, setRenaming] = useState<{ id: string; name: string; error: string | null } | null>(null);
    const [dropTarget, setDropTarget] = useState<string | null>(null);
    const shown = tabs.filter((tab) => !tab.hidden || tab.id === active);

    const finishRename = () => {
        if (!renaming) return;
        const error = onRename(renaming.id, renaming.name);
        if (error) setRenaming({ ...renaming, error });
        else setRenaming(null);
    };

    return (
        <div className="bg-shell flex h-10 shrink-0 items-center gap-1 border-t px-2">
            {!readOnly && (
                <button
                    onClick={onAdd}
                    aria-label="Add sheet"
                    title="Add sheet"
                    className="rounded-full p-1.5 hover:bg-black/5 dark:hover:bg-white/10"
                >
                    <Plus className="size-4" />
                </button>
            )}
            <DropdownMenu>
                <DropdownMenuTrigger
                    aria-label="All sheets"
                    title="All sheets"
                    className="rounded-full p-1.5 hover:bg-black/5 dark:hover:bg-white/10"
                >
                    <List className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="top" className="min-w-56">
                    {tabs.map((tab) => (
                        <DropdownMenuItem
                            key={tab.id}
                            onSelect={() => {
                                if (tab.hidden && !readOnly) onLook(tab.id, { hidden: false });
                                onSelect(tab.id);
                            }}
                        >
                            <span className="w-4">{tab.id === active ? '✓' : ''}</span>
                            <span className={cn('flex-1 truncate', tab.hidden && 'text-muted-foreground')}>{tab.name}</span>
                            {tab.hidden && <EyeOff className="size-3.5" aria-label="Hidden" />}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
            <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto" role="tablist" aria-label="Sheets">
                {shown.map((tab) =>
                    renaming?.id === tab.id ? (
                        <input
                            key={tab.id}
                            autoFocus
                            aria-label="Sheet name"
                            title={renaming.error ?? undefined}
                            value={renaming.name}
                            onChange={(event) => setRenaming({ ...renaming, name: event.target.value, error: null })}
                            onBlur={finishRename}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') finishRename();
                                if (event.key === 'Escape') setRenaming(null);
                            }}
                            className={cn(
                                'bg-background h-8 w-32 rounded-md border px-2 text-sm outline-none',
                                renaming.error ? 'border-red-500' : 'border-primary',
                            )}
                        />
                    ) : (
                        <div
                            key={tab.id}
                            role="tab"
                            aria-selected={tab.id === active}
                            draggable={!readOnly}
                            onDragStart={(event) => event.dataTransfer.setData(DRAG_TYPE, tab.id)}
                            onDragOver={(event) => {
                                if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
                                event.preventDefault();
                                setDropTarget(tab.id);
                            }}
                            onDragLeave={() => setDropTarget(null)}
                            onDrop={(event) => {
                                const dragged = event.dataTransfer.getData(DRAG_TYPE);
                                setDropTarget(null);
                                if (dragged && dragged !== tab.id)
                                    onMove(
                                        dragged,
                                        tabs.findIndex((each) => each.id === tab.id),
                                    );
                            }}
                            style={{ boxShadow: tab.color ? `inset 0 -3px 0 ${tab.color}` : undefined }}
                            className={cn(
                                'group flex h-8 shrink-0 items-center gap-1 rounded-md pr-1 pl-3 text-sm',
                                dropTarget === tab.id && 'ring-primary ring-2',
                                tab.id === active
                                    ? 'text-primary dark:bg-primary/25 bg-[hsl(216,80%,90%)] font-medium'
                                    : 'hover:bg-black/5 dark:hover:bg-white/10',
                            )}
                        >
                            <button
                                onClick={() => onSelect(tab.id)}
                                onDoubleClick={() => !readOnly && setRenaming({ id: tab.id, name: tab.name, error: null })}
                            >
                                {tab.name}
                            </button>
                            {!readOnly && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger
                                        className="rounded p-0.5 opacity-60 hover:opacity-100"
                                        aria-label={`Options for ${tab.name}`}
                                    >
                                        <ChevronDown className="size-3.5" />
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent>
                                        <DropdownMenuItem onSelect={() => setRenaming({ id: tab.id, name: tab.name, error: null })}>
                                            Rename
                                        </DropdownMenuItem>
                                        <DropdownMenuItem onSelect={() => onDuplicate(tab.id)}>Duplicate</DropdownMenuItem>
                                        <DropdownMenuSub>
                                            <DropdownMenuSubTrigger>Change colour</DropdownMenuSubTrigger>
                                            <DropdownMenuSubContent className="p-2">
                                                <DropdownMenuItem onSelect={() => onLook(tab.id, { color: null })} className="mb-1 text-sm">
                                                    Reset
                                                </DropdownMenuItem>
                                                <div className="grid grid-cols-10 gap-[3px]">
                                                    {palette.flat().map((color) => (
                                                        <DropdownMenuItem
                                                            key={color}
                                                            aria-label={color}
                                                            onSelect={() => onLook(tab.id, { color })}
                                                            className="size-[18px] rounded-full border border-black/10 p-0 hover:scale-125"
                                                            style={{ background: color }}
                                                        />
                                                    ))}
                                                </div>
                                            </DropdownMenuSubContent>
                                        </DropdownMenuSub>
                                        <DropdownMenuItem
                                            disabled={tabs.filter((each) => !each.hidden).length === 1}
                                            onSelect={() => onLook(tab.id, { hidden: true })}
                                        >
                                            Hide sheet
                                        </DropdownMenuItem>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                            disabled={tabs[0].id === tab.id}
                                            onSelect={() => onMove(tab.id, tabs.findIndex((each) => each.id === tab.id) - 1)}
                                        >
                                            Move left
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                            disabled={tabs[tabs.length - 1].id === tab.id}
                                            onSelect={() => onMove(tab.id, tabs.findIndex((each) => each.id === tab.id) + 1)}
                                        >
                                            Move right
                                        </DropdownMenuItem>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                            disabled={tabs.length === 1}
                                            onSelect={() => confirm(`Delete “${tab.name}”?`) && onDelete(tab.id)}
                                        >
                                            Delete
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
                        </div>
                    ),
                )}
            </div>
            {renaming?.error && <span className="text-xs text-red-600">{renaming.error}</span>}
            {summary && <span className="bg-background text-muted-foreground ml-auto shrink-0 rounded-md px-3 py-1 text-sm">{summary}</span>}
        </div>
    );
}
