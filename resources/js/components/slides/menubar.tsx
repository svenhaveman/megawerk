import { type Tool } from '@/components/slides/canvas';
import { type FormatChange, ShapeIcon } from '@/components/slides/toolbar';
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
import { type LayoutKey, type Transition } from '@/lib/slides/model';
import { type AlignHow } from '@/lib/slides/operations';
import { SHAPES } from '@/lib/slides/shapes';
import { LAYOUTS } from '@/lib/slides/themes';
import {
    ArrowUpRight,
    Clipboard,
    Copy,
    Download,
    Eye,
    EyeOff,
    FilePlus,
    FolderOpen,
    Hash,
    History,
    ImagePlus,
    LayoutGrid,
    MessageSquarePlus,
    Minus,
    MonitorPlay,
    MonitorSpeaker,
    PaintBucket,
    Palette,
    Pencil,
    Plus,
    Printer,
    Redo2,
    Scissors,
    Shapes,
    Share2,
    StickyNote,
    TextSearch,
    Trash2,
    Type,
    Undo2,
} from 'lucide-react';
import { type ReactNode } from 'react';

export interface SlideMenuActions {
    readOnly: boolean;
    canManage: boolean;
    hasSelection: boolean;
    textual: boolean;
    slideHidden: boolean;
    notesShown: boolean;
    gridShown: boolean;
    onNew: () => void;
    onCopy: () => void;
    onRename: () => void;
    onTrash: () => void;
    onShare: () => void;
    onNameVersion: () => void;
    onVersionHistory: () => void;
    onDownload: (format: 'pdf' | 'pptx' | 'txt') => void;
    onPrint: () => void;
    onUndo: () => void;
    onRedo: () => void;
    onCut: () => void;
    onCopyElements: () => void;
    onPaste: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
    onSelectAll: () => void;
    onSlideshow: (presenter: boolean) => void;
    onToggleNotes: () => void;
    onToggleGrid: () => void;
    onImage: () => void;
    onTool: (tool: Tool) => void;
    onComment: () => void;
    onNewSlide: (layout?: LayoutKey) => void;
    onDuplicateSlide: () => void;
    onDeleteSlide: () => void;
    onSkipSlide: () => void;
    onMoveSlide: (where: 'start' | 'up' | 'down' | 'end') => void;
    onBackground: () => void;
    onLayout: (layout: LayoutKey) => void;
    onTransition: (transition: Transition) => void;
    onTheme: () => void;
    onFindReplace: () => void;
    onSlideNumbers: () => void;
    onFormat: (change: FormatChange) => void;
    onOrder: (how: 'front' | 'forward' | 'backward' | 'back') => void;
    onAlign: (how: AlignHow) => void;
    onDistribute: (axis: 'horizontal' | 'vertical') => void;
    onCenter: (axis: 'horizontal' | 'vertical') => void;
    onRotate: (how: 'cw' | 'ccw' | 'flipX' | 'flipY') => void;
}

function Menu({ label, children }: { label: string; children: ReactNode }) {
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger className="text-foreground/85 rounded px-2 py-0.5 text-sm hover:bg-black/[0.06] data-[state=open]:bg-black/[0.08] dark:hover:bg-white/10">
                {label}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-64" onCloseAutoFocus={(event) => event.preventDefault()}>
                {children}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function Sub({ label, icon, disabled, children }: { label: string; icon?: ReactNode; disabled?: boolean; children: ReactNode }) {
    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={disabled} className="[&_svg]:text-muted-foreground gap-2 [&_svg]:size-4">
                {icon}
                {label}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-52">{children}</DropdownMenuSubContent>
        </DropdownMenuSub>
    );
}

export function SlideMenubar({ actions: a }: { actions: SlideMenuActions }) {
    const edit = !a.readOnly;
    const selected = edit && a.hasSelection;
    return (
        <nav className="-ml-2 flex flex-wrap items-center" aria-label="Presentation menu">
            <Menu label="File">
                <DropdownMenuItem onSelect={a.onNew}>
                    <FilePlus /> New presentation
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                    <a href={route('drive.index')}>
                        <FolderOpen /> Open from Drive
                    </a>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={a.onCopy}>
                    <Copy /> Make a copy
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={a.onShare}>
                    <Share2 /> Share
                </DropdownMenuItem>
                {edit && (
                    <Sub label="Version history" icon={<History />}>
                        <DropdownMenuItem onSelect={a.onNameVersion}>Name current version</DropdownMenuItem>
                        <DropdownMenuItem onSelect={a.onVersionHistory}>
                            See version history <DropdownMenuShortcut>⌘⌥⇧H</DropdownMenuShortcut>
                        </DropdownMenuItem>
                    </Sub>
                )}
                <DropdownMenuSeparator />
                <Sub label="Download" icon={<Download />}>
                    <DropdownMenuItem onSelect={() => a.onDownload('pptx')}>Microsoft PowerPoint (.pptx)</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => a.onDownload('pdf')}>PDF document (.pdf)</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => a.onDownload('txt')}>Plain text (.txt)</DropdownMenuItem>
                </Sub>
                {edit && (
                    <DropdownMenuItem onSelect={a.onRename}>
                        <Pencil /> Rename
                    </DropdownMenuItem>
                )}
                {a.canManage && (
                    <DropdownMenuItem onSelect={a.onTrash}>
                        <Trash2 /> Move to trash
                    </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={a.onPrint}>
                    <Printer /> Print <DropdownMenuShortcut>⌘P</DropdownMenuShortcut>
                </DropdownMenuItem>
            </Menu>
            <Menu label="Edit">
                <DropdownMenuItem disabled={!edit} onSelect={a.onUndo}>
                    <Undo2 /> Undo <DropdownMenuShortcut>⌘Z</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!edit} onSelect={a.onRedo}>
                    <Redo2 /> Redo <DropdownMenuShortcut>⌘Y</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={!selected} onSelect={a.onCut}>
                    <Scissors /> Cut <DropdownMenuShortcut>⌘X</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!a.hasSelection} onSelect={a.onCopyElements}>
                    <Copy /> Copy <DropdownMenuShortcut>⌘C</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!edit} onSelect={a.onPaste}>
                    <Clipboard /> Paste <DropdownMenuShortcut>⌘V</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={!selected} onSelect={a.onDuplicate}>
                    Duplicate <DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!selected} onSelect={a.onDelete}>
                    Delete <DropdownMenuShortcut>⌫</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={a.onSelectAll}>
                    Select all <DropdownMenuShortcut>⌘A</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={a.onFindReplace}>
                    <TextSearch /> Find and replace <DropdownMenuShortcut>⌘⇧H</DropdownMenuShortcut>
                </DropdownMenuItem>
            </Menu>
            <Menu label="View">
                <DropdownMenuItem onSelect={() => a.onSlideshow(false)}>
                    <MonitorPlay /> Slideshow <DropdownMenuShortcut>⌘↵</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => a.onSlideshow(true)}>
                    <MonitorSpeaker /> Presenter view
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={a.onToggleNotes}>
                    <StickyNote /> {a.notesShown ? 'Hide speaker notes' : 'Show speaker notes'}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={a.onToggleGrid}>
                    <LayoutGrid /> {a.gridShown ? 'Close grid view' : 'Grid view'} <DropdownMenuShortcut>⌘⌥1</DropdownMenuShortcut>
                </DropdownMenuItem>
            </Menu>
            {edit && (
                <Menu label="Insert">
                    <DropdownMenuItem onSelect={a.onImage}>
                        <ImagePlus /> Image…
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => a.onTool({ kind: 'text' })}>
                        <Type /> Text box
                    </DropdownMenuItem>
                    <Sub label="Shape" icon={<Shapes />}>
                        <div className="grid grid-cols-5 gap-1 p-1">
                            {SHAPES.map((shape) => (
                                <DropdownMenuItem
                                    key={shape.kind}
                                    title={shape.name}
                                    aria-label={shape.name}
                                    className="justify-center p-1.5"
                                    onSelect={() => a.onTool({ kind: 'shape', shape: shape.kind })}
                                >
                                    <ShapeIcon kind={shape.kind} />
                                </DropdownMenuItem>
                            ))}
                        </div>
                    </Sub>
                    <DropdownMenuItem onSelect={() => a.onTool({ kind: 'line', arrow: false })}>
                        <Minus /> Line
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => a.onTool({ kind: 'line', arrow: true })}>
                        <ArrowUpRight /> Arrow
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={a.onComment}>
                        <MessageSquarePlus /> Comment <DropdownMenuShortcut>⌘⌥M</DropdownMenuShortcut>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={a.onSlideNumbers}>
                        <Hash /> Slide numbers
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => a.onNewSlide()}>
                        <Plus /> New slide <DropdownMenuShortcut>⌘M</DropdownMenuShortcut>
                    </DropdownMenuItem>
                </Menu>
            )}
            {edit && (
                <Menu label="Slide">
                    <DropdownMenuItem onSelect={() => a.onNewSlide()}>
                        <Plus /> New slide <DropdownMenuShortcut>⌘M</DropdownMenuShortcut>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={a.onDuplicateSlide}>
                        <Copy /> Duplicate slide
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={a.onDeleteSlide}>
                        <Trash2 /> Delete slide
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={a.onSkipSlide}>
                        {a.slideHidden ? <Eye /> : <EyeOff />} {a.slideHidden ? 'Unskip slide' : 'Skip slide'}
                    </DropdownMenuItem>
                    <Sub label="Move slide">
                        <DropdownMenuItem onSelect={() => a.onMoveSlide('start')}>Move slide to beginning</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onMoveSlide('up')}>
                            Move slide up <DropdownMenuShortcut>⌘↑</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onMoveSlide('down')}>
                            Move slide down <DropdownMenuShortcut>⌘↓</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onMoveSlide('end')}>Move slide to end</DropdownMenuItem>
                    </Sub>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={a.onBackground}>
                        <PaintBucket /> Change background
                    </DropdownMenuItem>
                    <Sub label="Apply layout">
                        {LAYOUTS.map((layout) => (
                            <DropdownMenuItem key={layout.key} onSelect={() => a.onLayout(layout.key)}>
                                {layout.name}
                            </DropdownMenuItem>
                        ))}
                    </Sub>
                    <Sub label="Transition">
                        <DropdownMenuItem onSelect={() => a.onTransition('none')}>None</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onTransition('fade')}>Fade</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onTransition('slide')}>Slide from right</DropdownMenuItem>
                    </Sub>
                    <DropdownMenuItem onSelect={a.onTheme}>
                        <Palette /> Change theme
                    </DropdownMenuItem>
                </Menu>
            )}
            {edit && (
                <Menu label="Format">
                    <Sub label="Text" disabled={!a.textual}>
                        <DropdownMenuItem onSelect={() => a.onFormat({ kind: 'mark', mark: 'bold' })}>
                            Bold <DropdownMenuShortcut>⌘B</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onFormat({ kind: 'mark', mark: 'italic' })}>
                            Italic <DropdownMenuShortcut>⌘I</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onFormat({ kind: 'mark', mark: 'underline' })}>
                            Underline <DropdownMenuShortcut>⌘U</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onFormat({ kind: 'mark', mark: 'strike' })}>Strikethrough</DropdownMenuItem>
                    </Sub>
                    <Sub label="Align" disabled={!a.textual}>
                        {(['left', 'center', 'right', 'justify'] as const).map((value) => (
                            <DropdownMenuItem key={value} className="capitalize" onSelect={() => a.onFormat({ kind: 'align', value })}>
                                {value}
                            </DropdownMenuItem>
                        ))}
                    </Sub>
                    <Sub label="Bullets & numbering" disabled={!a.textual}>
                        <DropdownMenuItem onSelect={() => a.onFormat({ kind: 'list', value: 'bullet' })}>Bulleted list</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onFormat({ kind: 'list', value: 'ordered' })}>Numbered list</DropdownMenuItem>
                    </Sub>
                    <DropdownMenuItem disabled={!a.textual} onSelect={() => a.onFormat({ kind: 'clear' })}>
                        Clear formatting <DropdownMenuShortcut>⌘\</DropdownMenuShortcut>
                    </DropdownMenuItem>
                </Menu>
            )}
            {edit && (
                <Menu label="Arrange">
                    <Sub label="Order" disabled={!selected}>
                        <DropdownMenuItem onSelect={() => a.onOrder('front')}>
                            Bring to front <DropdownMenuShortcut>⌘⇧↑</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onOrder('forward')}>
                            Bring forward <DropdownMenuShortcut>⌘↑</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onOrder('backward')}>
                            Send backward <DropdownMenuShortcut>⌘↓</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onOrder('back')}>
                            Send to back <DropdownMenuShortcut>⌘⇧↓</DropdownMenuShortcut>
                        </DropdownMenuItem>
                    </Sub>
                    <Sub label="Align" disabled={!selected}>
                        {(
                            [
                                ['left', 'Left'],
                                ['center', 'Center'],
                                ['right', 'Right'],
                                ['top', 'Top'],
                                ['middle', 'Middle'],
                                ['bottom', 'Bottom'],
                            ] as const
                        ).map(([how, label]) => (
                            <DropdownMenuItem key={how} onSelect={() => a.onAlign(how)}>
                                {label}
                            </DropdownMenuItem>
                        ))}
                    </Sub>
                    <Sub label="Distribute" disabled={!selected}>
                        <DropdownMenuItem onSelect={() => a.onDistribute('horizontal')}>Horizontally</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onDistribute('vertical')}>Vertically</DropdownMenuItem>
                    </Sub>
                    <Sub label="Center on page" disabled={!selected}>
                        <DropdownMenuItem onSelect={() => a.onCenter('horizontal')}>Horizontally</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onCenter('vertical')}>Vertically</DropdownMenuItem>
                    </Sub>
                    <Sub label="Rotate" disabled={!selected}>
                        <DropdownMenuItem onSelect={() => a.onRotate('cw')}>Rotate clockwise 90°</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onRotate('ccw')}>Rotate counter-clockwise 90°</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onRotate('flipX')}>Flip horizontally</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => a.onRotate('flipY')}>Flip vertically</DropdownMenuItem>
                    </Sub>
                </Menu>
            )}
        </nav>
    );
}
