import { plural, type SheetCommands } from '@/components/sheets/commands';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ArrowDownAZ, ArrowUpAZ, ClipboardCopy, Eraser, MessageSquarePlus, Scissors, Trash2 } from 'lucide-react';

export interface ContextMenuState {
    kind: 'cell' | 'row' | 'col';
    x: number;
    y: number;
}

interface Props {
    menu: ContextMenuState | null;
    readOnly: boolean;
    commands: SheetCommands;
    onClose: () => void;
    onCopy: (cut: boolean) => void;
    onClear: () => void;
}

/** The right-click menu on cells and headers, opened at the pointer. */
export function SheetContextMenu({ menu, readOnly, commands, onClose, onCopy, onClear }: Props) {
    const { rows, cols, column } = commands;
    const showRows = menu?.kind !== 'col';
    const showCols = menu?.kind !== 'row';

    return (
        <DropdownMenu open={menu !== null} onOpenChange={(open) => !open && onClose()} modal={false}>
            <DropdownMenuTrigger asChild>
                <span aria-hidden className="pointer-events-none fixed size-px" style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-64">
                {!readOnly && (
                    <DropdownMenuItem onSelect={() => onCopy(true)}>
                        <Scissors /> Cut <DropdownMenuShortcut>⌘X</DropdownMenuShortcut>
                    </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => onCopy(false)}>
                    <ClipboardCopy /> Copy <DropdownMenuShortcut>⌘C</DropdownMenuShortcut>
                </DropdownMenuItem>
                {commands.canComment && menu?.kind === 'cell' && (
                    <DropdownMenuItem onSelect={commands.insertComment}>
                        <MessageSquarePlus /> Comment <DropdownMenuShortcut>⌘⌥M</DropdownMenuShortcut>
                    </DropdownMenuItem>
                )}
                {!readOnly && (
                    <DropdownMenuItem disabled>
                        Paste with ⌘V <span className="sr-only">(the browser only allows pasting from the keyboard)</span>
                    </DropdownMenuItem>
                )}

                {!readOnly && (
                    <>
                        <DropdownMenuSeparator />
                        {showRows && (
                            <>
                                <DropdownMenuItem onSelect={() => commands.insertRows('before')}>Insert {plural(rows, 'row')} above</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => commands.insertRows('after')}>Insert {plural(rows, 'row')} below</DropdownMenuItem>
                            </>
                        )}
                        {showCols && (
                            <>
                                <DropdownMenuItem onSelect={() => commands.insertCols('before')}>
                                    Insert {plural(cols, 'column')} left
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => commands.insertCols('after')}>
                                    Insert {plural(cols, 'column')} right
                                </DropdownMenuItem>
                            </>
                        )}
                        <DropdownMenuSeparator />
                        {showRows && (
                            <DropdownMenuItem onSelect={commands.deleteRows}>
                                <Trash2 /> Delete {rows === 1 ? `row ${commands.rowSpan}` : `rows ${commands.rowSpan}`}
                            </DropdownMenuItem>
                        )}
                        {showCols && (
                            <DropdownMenuItem onSelect={commands.deleteCols}>
                                <Trash2 /> Delete {cols === 1 ? `column ${commands.colSpan}` : `columns ${commands.colSpan}`}
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onSelect={onClear}>
                            <Eraser /> Delete values <DropdownMenuShortcut>Del</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        {menu?.kind === 'col' ? (
                            <>
                                <DropdownMenuItem onSelect={() => commands.sortSheet(true)}>
                                    <ArrowDownAZ /> Sort sheet A → Z
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => commands.sortSheet(false)}>
                                    <ArrowUpAZ /> Sort sheet Z → A
                                </DropdownMenuItem>
                            </>
                        ) : (
                            <>
                                <DropdownMenuItem disabled={!commands.canSortRange} onSelect={() => commands.sortRange(true)}>
                                    <ArrowDownAZ /> Sort range by column {column}, A → Z
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!commands.canSortRange} onSelect={() => commands.sortRange(false)}>
                                    <ArrowUpAZ /> Sort range by column {column}, Z → A
                                </DropdownMenuItem>
                            </>
                        )}
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
