import { ColorGrid } from '@/components/docs/color-grid';
import { Tool } from '@/components/docs/toolbar';
import { type Tool as DrawTool } from '@/components/slides/canvas';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { type Align, type LayoutKey, type SlideElement, type VAlign } from '@/lib/slides/model';
import { shapePath, SHAPES } from '@/lib/slides/shapes';
import { FONT_SIZES, FONTS, LAYOUTS } from '@/lib/slides/themes';
import { cn } from '@/lib/utils';
import {
    AlignCenter,
    AlignHorizontalJustifyCenter,
    AlignJustify,
    AlignLeft,
    AlignRight,
    AlignVerticalJustifyCenter,
    AlignVerticalJustifyEnd,
    AlignVerticalJustifyStart,
    ArrowUpRight,
    Baseline,
    Bold,
    ChevronDown,
    Highlighter,
    ImagePlus,
    Italic,
    Link,
    List,
    ListOrdered,
    MessageSquarePlus,
    Minus,
    MousePointer2,
    Paintbrush,
    PaintBucket,
    Plus,
    Redo2,
    RemoveFormatting,
    Shapes,
    Strikethrough,
    Type,
    Underline,
    Undo2,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

export interface FormatState {
    font: string;
    size: number;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    color: string;
    highlight: string | null;
    align: Align;
    valign: VAlign;
    bullet: boolean;
    ordered: boolean;
}

export type FormatChange =
    | { kind: 'mark'; mark: 'bold' | 'italic' | 'underline' | 'strike' }
    | { kind: 'font'; value: string }
    | { kind: 'size'; value: number }
    | { kind: 'color'; value: string | null }
    | { kind: 'highlight'; value: string | null }
    | { kind: 'align'; value: Align }
    | { kind: 'valign'; value: VAlign }
    | { kind: 'list'; value: 'bullet' | 'ordered' }
    | { kind: 'link' }
    | { kind: 'clear' };

interface Props {
    readOnly: boolean;
    tool: DrawTool;
    onTool: (tool: DrawTool) => void;
    onUndo: () => void;
    onRedo: () => void;
    zoom: number | 'fit';
    onZoom: (zoom: number | 'fit') => void;
    onNewSlide: (layout?: LayoutKey) => void;
    onImage: () => void;
    /** What's selected on the slide. */
    selection: SlideElement[];
    editingText: boolean;
    format: FormatState | null;
    onFormat: (change: FormatChange) => void;
    onElements: (change: Partial<SlideElement>) => void;
    onBackground: () => void;
    onLayout: (layout: LayoutKey) => void;
    onTheme: () => void;
    onTransition: () => void;
    onComment: () => void;
}

const Divider = () => <Separator orientation="vertical" className="mx-1 h-5 shrink-0" />;

function Picker({ label, value, width, children }: { label: string; value: ReactNode; width?: string; children: ReactNode }) {
    return (
        <DropdownMenu modal={false}>
            <Tooltip>
                <TooltipTrigger asChild>
                    <DropdownMenuTrigger
                        aria-label={label}
                        onMouseDown={(event) => event.preventDefault()}
                        className={cn(
                            'text-foreground/85 flex h-8 shrink-0 items-center justify-between gap-1 rounded-md px-2 text-sm hover:bg-black/[0.06] dark:hover:bg-white/10',
                            width,
                        )}
                    >
                        <span className="flex items-center gap-1 truncate">{value}</span>
                        <ChevronDown className="size-3.5 shrink-0 opacity-70" />
                    </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent className="border-none bg-neutral-800 px-2 py-1 text-xs text-white">{label}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="start" className="max-h-96 overflow-y-auto" onCloseAutoFocus={(event) => event.preventDefault()}>
                {children}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function SizeBox({ size, onSize }: { size: number; onSize: (size: number) => void }) {
    const [typed, setTyped] = useState(String(size));
    useEffect(() => setTyped(String(size)), [size]);
    const commit = () => {
        const value = Math.round(Number(typed));
        if (value >= 1 && value <= 400) onSize(value);
        else setTyped(String(size));
    };
    return (
        <div className="flex items-center">
            <Tool label="Decrease font size" onClick={() => onSize(Math.max(1, size - 1))}>
                <Minus className="size-4" />
            </Tool>
            <input
                aria-label="Font size"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                onBlur={commit}
                onKeyDown={(event) => event.key === 'Enter' && commit()}
                list="slide-font-sizes"
                className="focus:border-primary h-7 w-10 rounded border text-center text-sm outline-none"
            />
            <datalist id="slide-font-sizes">
                {FONT_SIZES.map((value) => (
                    <option key={value} value={value} />
                ))}
            </datalist>
            <Tool label="Increase font size" onClick={() => onSize(size + 1)}>
                <Plus className="size-4" />
            </Tool>
        </div>
    );
}

const WEIGHTS = [1, 2, 3, 4, 6, 8, 12];

export function SlideToolbar(props: Props) {
    const { readOnly, tool, onTool, selection, format, onFormat, onElements } = props;
    const kinds = new Set(selection.map((element) => element.kind));
    const first = selection[0];
    const textual = format !== null;
    const outlined = selection.length > 0;

    return (
        <div
            className="dark:bg-muted flex h-10 items-center gap-0.5 overflow-x-auto rounded-full bg-[hsl(216,52%,95%)] px-3"
            role="toolbar"
            aria-label="Slide toolbar"
        >
            <div className="flex items-center">
                <Tool label="New slide" shortcut="⌘M" disabled={readOnly} onClick={() => props.onNewSlide()}>
                    <Plus className="size-[18px]" />
                </Tool>
                <DropdownMenu modal={false}>
                    <DropdownMenuTrigger
                        disabled={readOnly}
                        aria-label="New slide with layout"
                        className="flex h-8 w-4 items-center justify-center rounded-md hover:bg-black/[0.06] disabled:opacity-35 dark:hover:bg-white/10"
                    >
                        <ChevronDown className="size-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                        {LAYOUTS.map((layout) => (
                            <DropdownMenuItem key={layout.key} onSelect={() => props.onNewSlide(layout.key)}>
                                {layout.name}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
            <Tool label="Undo" shortcut="⌘Z" disabled={readOnly} onClick={props.onUndo}>
                <Undo2 className="size-[18px]" />
            </Tool>
            <Tool label="Redo" shortcut="⌘Y" disabled={readOnly} onClick={props.onRedo}>
                <Redo2 className="size-[18px]" />
            </Tool>
            <Picker label="Zoom" value={props.zoom === 'fit' ? 'Fit' : `${Math.round(props.zoom * 100)}%`} width="w-20">
                <DropdownMenuItem onSelect={() => props.onZoom('fit')}>Fit</DropdownMenuItem>
                {[0.5, 1, 1.5, 2].map((zoom) => (
                    <DropdownMenuItem key={zoom} onSelect={() => props.onZoom(zoom)}>
                        {zoom * 100}%
                    </DropdownMenuItem>
                ))}
            </Picker>
            <Divider />
            <Tool label="Select" active={!tool} onClick={() => onTool(null)}>
                <MousePointer2 className="size-[18px]" />
            </Tool>
            <Tool label="Text box" active={tool?.kind === 'text'} disabled={readOnly} onClick={() => onTool({ kind: 'text' })}>
                <Type className="size-[18px]" />
            </Tool>
            <Tool label="Insert image" disabled={readOnly} onClick={props.onImage}>
                <ImagePlus className="size-[18px]" />
            </Tool>
            <DropdownMenu modal={false}>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <DropdownMenuTrigger
                            disabled={readOnly}
                            aria-label="Shape"
                            className={cn(
                                'flex h-8 items-center gap-0.5 rounded-md px-1 hover:bg-black/[0.06] disabled:opacity-35 dark:hover:bg-white/10',
                                tool?.kind === 'shape' && 'dark:bg-primary/30 bg-[hsl(216,80%,88%)]',
                            )}
                        >
                            <Shapes className="size-[18px]" />
                            <ChevronDown className="size-3" />
                        </DropdownMenuTrigger>
                    </TooltipTrigger>
                    <TooltipContent className="border-none bg-neutral-800 px-2 py-1 text-xs text-white">Shape</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="start" className="w-64 p-2">
                    <div className="grid grid-cols-5 gap-1">
                        {SHAPES.map((shape) => (
                            <DropdownMenuItem
                                key={shape.kind}
                                title={shape.name}
                                aria-label={shape.name}
                                className="justify-center p-1.5"
                                onSelect={() => onTool({ kind: 'shape', shape: shape.kind })}
                            >
                                <ShapeIcon kind={shape.kind} />
                            </DropdownMenuItem>
                        ))}
                    </div>
                </DropdownMenuContent>
            </DropdownMenu>
            <Picker label="Line" value={<ArrowUpRight className="size-[18px]" />}>
                <DropdownMenuItem onSelect={() => onTool({ kind: 'line', arrow: false })}>
                    <Minus /> Line
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onTool({ kind: 'line', arrow: true })}>
                    <ArrowUpRight /> Arrow
                </DropdownMenuItem>
            </Picker>
            <Tool label="Comment" shortcut="⌘⌥M" onClick={props.onComment}>
                <MessageSquarePlus className="size-[18px]" />
            </Tool>
            <Divider />
            {!outlined && !readOnly && (
                <>
                    <button
                        type="button"
                        className="h-8 shrink-0 rounded-md px-2 text-sm hover:bg-black/[0.06] dark:hover:bg-white/10"
                        onClick={props.onBackground}
                    >
                        Background
                    </button>
                    <Picker label="Layout" value="Layout">
                        {LAYOUTS.map((layout) => (
                            <DropdownMenuItem key={layout.key} onSelect={() => props.onLayout(layout.key)}>
                                {layout.name}
                            </DropdownMenuItem>
                        ))}
                    </Picker>
                    <button
                        type="button"
                        className="h-8 shrink-0 rounded-md px-2 text-sm hover:bg-black/[0.06] dark:hover:bg-white/10"
                        onClick={props.onTheme}
                    >
                        Theme
                    </button>
                    <button
                        type="button"
                        className="h-8 shrink-0 rounded-md px-2 text-sm hover:bg-black/[0.06] dark:hover:bg-white/10"
                        onClick={props.onTransition}
                    >
                        Transition
                    </button>
                </>
            )}
            {outlined && !readOnly && !kinds.has('line') && (kinds.has('shape') || kinds.has('text')) && (
                <ColorGrid
                    label="Fill color"
                    value={first.fill ?? null}
                    icon={<PaintBucket className="size-4" />}
                    onPick={(fill) => onElements({ fill })}
                />
            )}
            {outlined && !readOnly && (
                <>
                    <ColorGrid
                        label={kinds.has('line') ? 'Line color' : 'Border color'}
                        value={first.stroke ?? null}
                        icon={<Paintbrush className="size-4" />}
                        onPick={(stroke) => onElements({ stroke })}
                    />
                    <Picker label={kinds.has('line') ? 'Line weight' : 'Border weight'} value={`${first.strokeWidth ?? 2}px`} width="w-16">
                        {WEIGHTS.map((weight) => (
                            <DropdownMenuItem
                                key={weight}
                                onSelect={() =>
                                    onElements({ strokeWidth: weight, ...(first.stroke || kinds.has('line') ? {} : { stroke: '#000000' }) })
                                }
                            >
                                <span className="bg-foreground w-10" style={{ height: weight }} /> {weight}px
                            </DropdownMenuItem>
                        ))}
                    </Picker>
                    <Picker
                        label={kinds.has('line') ? 'Line dash' : 'Border dash'}
                        value={first.dash === 'dash' ? 'Dash' : first.dash === 'dot' ? 'Dot' : 'Solid'}
                        width="w-20"
                    >
                        {(['solid', 'dash', 'dot'] as const).map((dash) => (
                            <DropdownMenuItem key={dash} className="capitalize" onSelect={() => onElements({ dash })}>
                                {dash}
                            </DropdownMenuItem>
                        ))}
                    </Picker>
                </>
            )}
            {kinds.size === 1 && kinds.has('line') && !readOnly && (
                <Picker label="Arrows" value="Arrows">
                    <DropdownMenuItem onSelect={() => onElements({ arrowStart: false, arrowEnd: false })}>None</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onElements({ arrowStart: false, arrowEnd: true })}>At the end</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onElements({ arrowStart: true, arrowEnd: false })}>At the start</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onElements({ arrowStart: true, arrowEnd: true })}>Both ends</DropdownMenuItem>
                </Picker>
            )}
            {textual && !readOnly && (
                <>
                    <Divider />
                    <Picker label="Font" value={<span style={{ fontFamily: format.font }}>{format.font}</span>} width="w-32">
                        {FONTS.map((font) => (
                            <DropdownMenuItem key={font} style={{ fontFamily: font }} onSelect={() => onFormat({ kind: 'font', value: font })}>
                                {font}
                            </DropdownMenuItem>
                        ))}
                    </Picker>
                    <SizeBox size={format.size} onSize={(value) => onFormat({ kind: 'size', value })} />
                    <Tool label="Bold" shortcut="⌘B" active={format.bold} onClick={() => onFormat({ kind: 'mark', mark: 'bold' })}>
                        <Bold className="size-[18px]" />
                    </Tool>
                    <Tool label="Italic" shortcut="⌘I" active={format.italic} onClick={() => onFormat({ kind: 'mark', mark: 'italic' })}>
                        <Italic className="size-[18px]" />
                    </Tool>
                    <Tool label="Underline" shortcut="⌘U" active={format.underline} onClick={() => onFormat({ kind: 'mark', mark: 'underline' })}>
                        <Underline className="size-[18px]" />
                    </Tool>
                    <Tool label="Strikethrough" active={format.strike} onClick={() => onFormat({ kind: 'mark', mark: 'strike' })}>
                        <Strikethrough className="size-[18px]" />
                    </Tool>
                    <ColorGrid
                        label="Text color"
                        value={format.color}
                        icon={<Baseline className="size-4" />}
                        onPick={(value) => onFormat({ kind: 'color', value })}
                    />
                    <ColorGrid
                        label="Highlight color"
                        value={format.highlight}
                        icon={<Highlighter className="size-4" />}
                        onPick={(value) => onFormat({ kind: 'highlight', value })}
                    />
                    {props.editingText && (
                        <Tool label="Insert link" shortcut="⌘K" onClick={() => onFormat({ kind: 'link' })}>
                            <Link className="size-[18px]" />
                        </Tool>
                    )}
                    <Divider />
                    <Picker
                        label="Align"
                        value={
                            {
                                left: <AlignLeft className="size-[18px]" />,
                                center: <AlignCenter className="size-[18px]" />,
                                right: <AlignRight className="size-[18px]" />,
                                justify: <AlignJustify className="size-[18px]" />,
                            }[format.align]
                        }
                    >
                        {(
                            [
                                ['left', 'Left', AlignLeft],
                                ['center', 'Center', AlignCenter],
                                ['right', 'Right', AlignRight],
                                ['justify', 'Justified', AlignJustify],
                            ] as const
                        ).map(([value, label, Icon]) => (
                            <DropdownMenuItem key={value} onSelect={() => onFormat({ kind: 'align', value })}>
                                <Icon /> {label}
                            </DropdownMenuItem>
                        ))}
                    </Picker>
                    <Picker
                        label="Vertical align"
                        value={
                            {
                                top: <AlignVerticalJustifyStart className="size-[18px]" />,
                                middle: <AlignVerticalJustifyCenter className="size-[18px]" />,
                                bottom: <AlignVerticalJustifyEnd className="size-[18px]" />,
                            }[format.valign]
                        }
                    >
                        <DropdownMenuLabel className="text-muted-foreground text-xs">Vertical align</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {(
                            [
                                ['top', 'Top', AlignVerticalJustifyStart],
                                ['middle', 'Middle', AlignHorizontalJustifyCenter],
                                ['bottom', 'Bottom', AlignVerticalJustifyEnd],
                            ] as const
                        ).map(([value, label, Icon]) => (
                            <DropdownMenuItem key={value} onSelect={() => onFormat({ kind: 'valign', value })}>
                                <Icon /> {label}
                            </DropdownMenuItem>
                        ))}
                    </Picker>
                    <Tool label="Bulleted list" shortcut="⌘⇧8" active={format.bullet} onClick={() => onFormat({ kind: 'list', value: 'bullet' })}>
                        <List className="size-[18px]" />
                    </Tool>
                    <Tool label="Numbered list" shortcut="⌘⇧7" active={format.ordered} onClick={() => onFormat({ kind: 'list', value: 'ordered' })}>
                        <ListOrdered className="size-[18px]" />
                    </Tool>
                    <Tool label="Clear formatting" shortcut="⌘\" onClick={() => onFormat({ kind: 'clear' })}>
                        <RemoveFormatting className="size-[18px]" />
                    </Tool>
                </>
            )}
        </div>
    );
}

export function ShapeIcon({ kind }: { kind: SlideElement['shape'] }) {
    return (
        <svg width="22" height="16" viewBox="-1 -1 24 18" aria-hidden="true">
            <path d={shapeIconPath(kind)} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
    );
}

const shapeIconPath = (kind: SlideElement['shape']) => shapePath(kind ?? 'rect', 22, 16);
