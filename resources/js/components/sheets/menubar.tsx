import { plural, type SheetCommands } from '@/components/sheets/commands';
import { NumberFormatItems } from '@/components/sheets/number-formats';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { type CellStyle } from '@/lib/sheets/model';
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    ArrowDownAZ,
    ArrowDownUp,
    ArrowUpAZ,
    Blend,
    Bold,
    ChartColumn,
    ChevronDownSquare,
    ClipboardPaste,
    Columns3,
    Download,
    Eraser,
    FilePlus,
    FilterX,
    FolderOpen,
    Hash,
    Highlighter,
    History,
    Italic,
    Layers,
    ListFilter,
    Lock,
    MessageSquarePlus,
    Printer,
    Redo2,
    Rows3,
    Search as SearchIcon,
    ShieldCheck,
    Snowflake,
    Sparkles,
    SquareCheck,
    Strikethrough,
    Table2,
    Trash2,
    Underline,
    Undo2,
    Upload,
    WrapText,
} from 'lucide-react';
import { type ReactNode } from 'react';

interface Props {
    commands: SheetCommands;
    readOnly: boolean;
    canManage: boolean;
    onNew: () => void;
    onImportCsv: () => void;
    onDownloadCsv: () => void;
    onDownloadTsv: () => void;
    onPrint: () => void;
    exportUrl: string;
    onTrash: () => void;
    onUndo: () => void;
    onRedo: () => void;
    onClear: () => void;
    onFindReplace: () => void;
    onPasteSpecial: (mode: 'values' | 'formats') => void;
    onStyle: (patch: Partial<CellStyle>) => void;
    /** The active cell's style, to tick the current number format. */
    activeStyle: CellStyle;
    onCustomFormat: () => void;
    onClearFormat: () => void;
    onConditionalFormat: () => void;
    onAlternatingColors: () => void;
}

function Menu({ label, children }: { label: string; children: ReactNode }) {
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger className="text-foreground/85 rounded px-2 py-0.5 text-sm hover:bg-black/[0.06] data-[state=open]:bg-black/[0.08] dark:hover:bg-white/10">
                {label}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-60">
                {children}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function SheetMenubar(props: Props) {
    return (
        <nav className="-ml-2 flex flex-wrap items-center" aria-label="Spreadsheet menu">
            <Menu label="File">
                <DropdownMenuItem onSelect={props.onNew}>
                    <FilePlus /> New spreadsheet
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                    <a href={route('drive.index')}>
                        <FolderOpen /> Open from Drive
                    </a>
                </DropdownMenuItem>
                {!props.readOnly && (
                    <DropdownMenuItem onSelect={props.onImportCsv}>
                        <Upload /> Import CSV as new sheet
                    </DropdownMenuItem>
                )}
                {!props.readOnly && (
                    <DropdownMenuSub>
                        <DropdownMenuSubTrigger>
                            <History className="mr-2 size-4" /> Version history
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="min-w-60">
                            <DropdownMenuItem onSelect={props.commands.nameVersion}>Name current version</DropdownMenuItem>
                            <DropdownMenuItem onSelect={props.commands.openVersionHistory}>
                                See version history <DropdownMenuShortcut>⌘⌥⇧H</DropdownMenuShortcut>
                            </DropdownMenuItem>
                        </DropdownMenuSubContent>
                    </DropdownMenuSub>
                )}
                <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                        <Download className="mr-2 size-4" /> Download
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="min-w-64">
                        <DropdownMenuItem asChild>
                            <a href={props.exportUrl}>Microsoft Excel (.xlsx)</a>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild>
                            <a href={`${props.exportUrl}?format=ods`}>OpenDocument (.ods)</a>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={props.onPrint}>PDF (.pdf)</DropdownMenuItem>
                        <DropdownMenuItem onSelect={props.onDownloadCsv}>Comma-separated values (.csv, current sheet)</DropdownMenuItem>
                        <DropdownMenuItem onSelect={props.onDownloadTsv}>Tab-separated values (.tsv, current sheet)</DropdownMenuItem>
                    </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuItem onSelect={props.onPrint}>
                    <Printer /> Print <DropdownMenuShortcut>⌘P</DropdownMenuShortcut>
                </DropdownMenuItem>
                {props.canManage && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={props.onTrash}>
                            <Trash2 /> Move to trash
                        </DropdownMenuItem>
                    </>
                )}
            </Menu>

            {!props.readOnly && (
                <>
                    <Menu label="Edit">
                        <DropdownMenuItem onSelect={props.onUndo}>
                            <Undo2 /> Undo <DropdownMenuShortcut>⌘Z</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={props.onRedo}>
                            <Redo2 /> Redo <DropdownMenuShortcut>⌘Y</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <ClipboardPaste className="mr-2 size-4" /> Paste special
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent className="min-w-52">
                                <DropdownMenuItem onSelect={() => props.onPasteSpecial('values')}>
                                    Values only <DropdownMenuShortcut>⌘⇧V</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => props.onPasteSpecial('formats')}>
                                    Format only <DropdownMenuShortcut>⌘⌥V</DropdownMenuShortcut>
                                </DropdownMenuItem>
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuItem onSelect={props.onFindReplace}>
                            <SearchIcon /> Find and replace <DropdownMenuShortcut>⌘⇧H</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={props.onClear}>
                            <Eraser /> Delete values <DropdownMenuShortcut>Del</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={props.commands.deleteRows}>
                            <Trash2 /> Delete {props.commands.rows === 1 ? `row ${props.commands.rowSpan}` : `rows ${props.commands.rowSpan}`}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={props.commands.deleteCols}>
                            <Trash2 /> Delete {props.commands.cols === 1 ? `column ${props.commands.colSpan}` : `columns ${props.commands.colSpan}`}
                        </DropdownMenuItem>
                    </Menu>

                    <Menu label="View">
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <Snowflake className="mr-2 size-4" /> Freeze
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent className="min-w-52">
                                {[0, 1, 2].map((count) => (
                                    <DropdownMenuItem key={`r${count}`} onSelect={() => props.commands.freezeRows(count)}>
                                        <span className="w-4">{props.commands.frozenRows === count ? '✓' : ''}</span>
                                        {count === 0 ? 'No rows' : plural(count, 'row')}
                                    </DropdownMenuItem>
                                ))}
                                {props.commands.anchorRow > 2 && (
                                    <DropdownMenuItem onSelect={() => props.commands.freezeRows(props.commands.anchorRow)}>
                                        <span className="w-4">{props.commands.frozenRows === props.commands.anchorRow ? '✓' : ''}</span>
                                        Up to row {props.commands.anchorRow}
                                    </DropdownMenuItem>
                                )}
                                <DropdownMenuSeparator />
                                {[0, 1, 2].map((count) => (
                                    <DropdownMenuItem key={`c${count}`} onSelect={() => props.commands.freezeCols(count)}>
                                        <span className="w-4">{props.commands.frozenCols === count ? '✓' : ''}</span>
                                        {count === 0 ? 'No columns' : plural(count, 'column')}
                                    </DropdownMenuItem>
                                ))}
                                {props.commands.anchorCol > 2 && (
                                    <DropdownMenuItem onSelect={() => props.commands.freezeCols(props.commands.anchorCol)}>
                                        <span className="w-4">{props.commands.frozenCols === props.commands.anchorCol ? '✓' : ''}</span>
                                        Up to column {props.commands.column}
                                    </DropdownMenuItem>
                                )}
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                    </Menu>

                    <Menu label="Insert">
                        <DropdownMenuItem onSelect={() => props.commands.insertRows('before')}>
                            <Rows3 /> {plural(props.commands.rows, 'row')} above
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => props.commands.insertRows('after')}>
                            <Rows3 /> {plural(props.commands.rows, 'row')} below
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => props.commands.insertCols('before')}>
                            <Columns3 /> {plural(props.commands.cols, 'column')} left
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => props.commands.insertCols('after')}>
                            <Columns3 /> {plural(props.commands.cols, 'column')} right
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={props.commands.insertChart}>
                            <ChartColumn /> Chart
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={props.commands.insertPivot}>
                            <Table2 /> Pivot table
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={props.commands.insertCheckbox}>
                            <SquareCheck /> Checkbox
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={props.commands.insertDropdown}>
                            <ChevronDownSquare /> Dropdown
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={props.commands.insertComment}>
                            <MessageSquarePlus /> Comment <DropdownMenuShortcut>⌘⌥M</DropdownMenuShortcut>
                        </DropdownMenuItem>
                    </Menu>

                    <Menu label="Format">
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <Hash className="mr-2 size-4" /> Number
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent className="w-64">
                                <NumberFormatItems style={props.activeStyle} onStyle={props.onStyle} onCustom={props.onCustomFormat} />
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => props.onStyle({ b: true })}>
                            <Bold /> Bold <DropdownMenuShortcut>⌘B</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => props.onStyle({ i: true })}>
                            <Italic /> Italic <DropdownMenuShortcut>⌘I</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => props.onStyle({ s: true })}>
                            <Strikethrough /> Strikethrough <DropdownMenuShortcut>⌘⇧X</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => props.onStyle({ u: true })}>
                            <Underline /> Underline <DropdownMenuShortcut>⌘U</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => props.onStyle({ align: 'left' })}>
                            <AlignLeft /> Align left
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => props.onStyle({ align: 'center' })}>
                            <AlignCenter /> Align center
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => props.onStyle({ align: 'right' })}>
                            <AlignRight /> Align right
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <WrapText className="mr-2 size-4" /> Wrapping
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                <DropdownMenuItem onSelect={() => props.onStyle({ wrap: undefined })}>Overflow</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => props.onStyle({ wrap: 'wrap' })}>Wrap</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => props.onStyle({ wrap: 'clip' })}>Clip</DropdownMenuItem>
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={props.onConditionalFormat}>
                            <Highlighter /> Conditional formatting
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={props.onAlternatingColors}>
                            <Blend /> Alternating colours
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={props.onClearFormat}>
                            <Eraser /> Clear formatting <DropdownMenuShortcut>⌘\</DropdownMenuShortcut>
                        </DropdownMenuItem>
                    </Menu>

                    <Menu label="Data">
                        {props.commands.activeView ? (
                            <DropdownMenuItem onSelect={() => props.commands.openFilterView(null)}>
                                <FilterX /> Close filter view
                            </DropdownMenuItem>
                        ) : props.commands.hasFilter ? (
                            <DropdownMenuItem onSelect={props.commands.removeFilter}>
                                <FilterX /> Remove filter
                            </DropdownMenuItem>
                        ) : (
                            <DropdownMenuItem onSelect={props.commands.createFilter}>
                                <ListFilter /> Create a filter
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <Layers className="mr-2 size-4" /> Filter views
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent className="min-w-56">
                                <DropdownMenuItem onSelect={props.commands.createFilterView}>
                                    {props.commands.hasFilter && !props.commands.activeView ? 'Save as filter view' : 'Create new filter view'}
                                </DropdownMenuItem>
                                {props.commands.filterViews.length > 0 && <DropdownMenuSeparator />}
                                {props.commands.filterViews.map((view) => (
                                    <DropdownMenuItem key={view.id} onSelect={() => props.commands.openFilterView(view.id)}>
                                        <span className="w-4">{props.commands.activeView === view.id ? '✓' : ''}</span>
                                        {view.name}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuItem onSelect={props.commands.openValidation}>
                            <ShieldCheck /> Data validation
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={props.commands.openProtection}>
                            <Lock /> Protect sheets and ranges
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => props.commands.sortSheet(true)}>
                            <ArrowDownAZ /> Sort sheet by column {props.commands.column}, A → Z
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => props.commands.sortSheet(false)}>
                            <ArrowUpAZ /> Sort sheet by column {props.commands.column}, Z → A
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem disabled={!props.commands.canSortRange} onSelect={() => props.commands.sortRange(true)}>
                            <ArrowDownAZ /> Sort range by column {props.commands.column}, A → Z
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={!props.commands.canSortRange} onSelect={() => props.commands.sortRange(false)}>
                            <ArrowUpAZ /> Sort range by column {props.commands.column}, Z → A
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={!props.commands.canSortRange} onSelect={() => props.commands.openDataTool('sort')}>
                            <ArrowDownUp /> Advanced range sorting options
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => props.commands.openDataTool('split')}>
                            <Columns3 /> Split text to columns
                        </DropdownMenuItem>
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <Sparkles className="mr-2 size-4" /> Data clean-up
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                <DropdownMenuItem onSelect={() => props.commands.openDataTool('duplicates')}>Remove duplicates</DropdownMenuItem>
                                <DropdownMenuItem onSelect={props.commands.trimWhitespace}>Trim whitespace</DropdownMenuItem>
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                    </Menu>
                </>
            )}
        </nav>
    );
}
