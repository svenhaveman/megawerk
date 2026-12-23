import { ColorGrid } from '@/components/docs/color-grid';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { DEFAULT_FONT, DEFAULT_FONT_SIZE, fonts, lineHeights, styles } from '@/lib/docs/constants';
import { currentFontSize, currentTextStyle, stepFontSize } from '@/lib/docs/paragraph';
import { cn } from '@/lib/utils';
import { type Editor, useEditorState } from '@tiptap/react';
import {
    AlignCenter,
    AlignJustify,
    AlignLeft,
    AlignRight,
    Baseline,
    Bold,
    ChevronDown,
    Highlighter,
    ImagePlus,
    IndentDecrease,
    IndentIncrease,
    Italic,
    Link2,
    List,
    ListChecks,
    ListOrdered,
    ListTree,
    MessageSquarePlus,
    Minus,
    Plus,
    Printer,
    Redo2,
    RemoveFormatting,
    Underline,
    Undo2,
} from 'lucide-react';
import { type ReactNode } from 'react';

export const ZOOM_LEVELS = [50, 75, 90, 100, 125, 150, 200];

interface ToolbarProps {
    editor: Editor;
    zoom: number;
    onZoom: (zoom: number) => void;
    onLink: () => void;
    onImage: () => void;
    onComment: () => void;
}

const alignments = [
    { value: 'left', label: 'Left align', icon: AlignLeft, shortcut: '⌘⇧L' },
    { value: 'center', label: 'Center align', icon: AlignCenter, shortcut: '⌘⇧E' },
    { value: 'right', label: 'Right align', icon: AlignRight, shortcut: '⌘⇧R' },
    { value: 'justify', label: 'Justify', icon: AlignJustify, shortcut: '⌘⇧J' },
];

export function Tool({
    label,
    shortcut,
    active,
    disabled,
    onClick,
    children,
}: {
    label: string;
    shortcut?: string;
    active?: boolean;
    disabled?: boolean;
    onClick: () => void;
    children: ReactNode;
}) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <button
                    type="button"
                    aria-label={label}
                    aria-pressed={active}
                    disabled={disabled}
                    // Keep the editor's selection while clicking toolbar buttons.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={onClick}
                    className={cn(
                        'text-foreground/80 flex h-8 min-w-8 shrink-0 items-center justify-center rounded-md px-1 hover:bg-black/[0.06] disabled:opacity-35 disabled:hover:bg-transparent dark:hover:bg-white/10',
                        active && 'text-foreground dark:bg-primary/30 bg-[hsl(216,80%,88%)] hover:bg-[hsl(216,80%,85%)]',
                    )}
                >
                    {children}
                </button>
            </TooltipTrigger>
            <TooltipContent className="border-none bg-neutral-800 px-2 py-1 text-xs text-white">
                {label}
                {shortcut && <span className="ml-2 opacity-70">{shortcut}</span>}
            </TooltipContent>
        </Tooltip>
    );
}

function Picker({ label, value, width, children }: { label: string; value: ReactNode; width: string; children: ReactNode }) {
    return (
        <DropdownMenu>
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
                        <span className="truncate">{value}</span>
                        <ChevronDown className="size-3.5 shrink-0 opacity-70" />
                    </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent className="border-none bg-neutral-800 px-2 py-1 text-xs text-white">{label}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="start" onCloseAutoFocus={(event) => event.preventDefault()}>
                {children}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

const Divider = () => <Separator orientation="vertical" className="mx-1 h-5 shrink-0" />;

export function Toolbar({ editor, zoom, onZoom, onLink, onImage, onComment }: ToolbarProps) {
    const state = useEditorState({
        editor,
        selector: ({ editor }) => {
            const textStyle = editor.getAttributes('textStyle');
            return {
                canUndo: editor.can().undo(),
                canRedo: editor.can().redo(),
                bold: editor.isActive('bold'),
                italic: editor.isActive('italic'),
                underline: editor.isActive('underline'),
                link: editor.isActive('link'),
                style: currentTextStyle(editor),
                font: (textStyle.fontFamily as string | undefined)?.replace(/["']/g, '') ?? DEFAULT_FONT,
                size: currentFontSize(editor),
                color: (textStyle.color as string | undefined) ?? null,
                highlight: (editor.getAttributes('highlight').color as string | undefined) ?? null,
                align: alignments.find(({ value }) => editor.isActive({ textAlign: value }))?.value ?? 'left',
                lineHeight: (editor.getAttributes('paragraph').lineSpacing ?? editor.getAttributes('heading').lineSpacing ?? '1.15') as string,
                bulletList: editor.isActive('bulletList'),
                orderedList: editor.isActive('orderedList'),
                taskList: editor.isActive('taskList'),
            };
        },
    });

    const chain = () => editor.chain().focus();
    const setSize = (size: number) =>
        chain()
            .setFontSize(`${Math.min(400, Math.max(1, size))}pt`)
            .run();
    const AlignIcon = alignments.find(({ value }) => value === state.align)!.icon;

    return (
        <div
            className="dark:bg-muted flex h-10 items-center gap-0.5 overflow-x-auto rounded-full bg-[hsl(216,52%,95%)] px-3"
            role="toolbar"
            aria-label="Formatting"
        >
            <Tool label="Undo" shortcut="⌘Z" disabled={!state.canUndo} onClick={() => chain().undo().run()}>
                <Undo2 className="size-[18px]" />
            </Tool>
            <Tool label="Redo" shortcut="⌘Y" disabled={!state.canRedo} onClick={() => chain().redo().run()}>
                <Redo2 className="size-[18px]" />
            </Tool>
            <Tool label="Print" shortcut="⌘P" onClick={() => window.print()}>
                <Printer className="size-[18px]" />
            </Tool>
            <Divider />

            <Picker label="Zoom" value={`${zoom}%`} width="w-[72px]">
                {ZOOM_LEVELS.map((level) => (
                    <DropdownMenuItem key={level} onSelect={() => onZoom(level)}>
                        {level}%
                    </DropdownMenuItem>
                ))}
            </Picker>
            <Divider />

            <Picker label="Styles" value={styles.find(({ style }) => style === state.style)!.label} width="w-[124px]">
                {styles.map(({ label, style }) => (
                    <DropdownMenuItem
                        key={style}
                        onSelect={() => chain().setTextStyle(style).run()}
                        className={cn('doc-style-preview', style !== 'normal' ? `doc-style-${typeof style === 'number' ? `h${style}` : style}` : '')}
                    >
                        {label}
                    </DropdownMenuItem>
                ))}
            </Picker>
            <Divider />

            <Picker label="Font" value={<span style={{ fontFamily: state.font }}>{state.font}</span>} width="w-[118px]">
                {fonts.map((font) => (
                    <DropdownMenuItem key={font} style={{ fontFamily: font }} onSelect={() => chain().setFontFamily(font).run()}>
                        {font}
                    </DropdownMenuItem>
                ))}
            </Picker>
            <Divider />

            <Tool label="Decrease font size" shortcut="⌘⇧," onClick={() => stepFontSize(editor, -1)}>
                <Minus className="size-4" />
            </Tool>
            <input
                aria-label="Font size"
                key={state.size}
                defaultValue={state.size}
                onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        setSize(Number(event.currentTarget.value) || DEFAULT_FONT_SIZE);
                    }
                }}
                className="border-foreground/30 focus:border-primary h-7 w-9 shrink-0 rounded border bg-transparent text-center text-sm outline-none"
            />
            <Tool label="Increase font size" shortcut="⌘⇧." onClick={() => stepFontSize(editor, 1)}>
                <Plus className="size-4" />
            </Tool>
            <Divider />

            <Tool label="Bold" shortcut="⌘B" active={state.bold} onClick={() => chain().toggleBold().run()}>
                <Bold className="size-[18px]" strokeWidth={2.5} />
            </Tool>
            <Tool label="Italic" shortcut="⌘I" active={state.italic} onClick={() => chain().toggleItalic().run()}>
                <Italic className="size-[18px]" />
            </Tool>
            <Tool label="Underline" shortcut="⌘U" active={state.underline} onClick={() => chain().toggleUnderline().run()}>
                <Underline className="size-[18px]" />
            </Tool>
            <ColorGrid
                label="Text color"
                value={state.color}
                onPick={(color) => (color ? chain().setColor(color).run() : chain().unsetColor().run())}
                icon={<Baseline className="size-[18px]" />}
            />
            <ColorGrid
                label="Highlight color"
                value={state.highlight}
                onPick={(color) => (color ? chain().setHighlight({ color }).run() : chain().unsetHighlight().run())}
                icon={<Highlighter className="size-[18px]" />}
            />
            <Divider />

            <Tool label="Insert link" shortcut="⌘K" active={state.link} onClick={onLink}>
                <Link2 className="size-[18px]" />
            </Tool>
            <Tool label="Insert image" onClick={onImage}>
                <ImagePlus className="size-[18px]" />
            </Tool>
            <Tool label="Add comment" shortcut="⌘⌥M" onClick={onComment}>
                <MessageSquarePlus className="size-[18px]" />
            </Tool>
            <Divider />

            <DropdownMenu>
                <DropdownMenuTrigger
                    aria-label="Align"
                    onMouseDown={(event) => event.preventDefault()}
                    className="text-foreground/80 flex h-8 shrink-0 items-center gap-0.5 rounded-md px-1 hover:bg-black/[0.06] dark:hover:bg-white/10"
                >
                    <AlignIcon className="size-[18px]" />
                    <ChevronDown className="size-3.5 opacity-70" />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="flex min-w-0 gap-0.5 p-1" onCloseAutoFocus={(event) => event.preventDefault()}>
                    {alignments.map(({ value, label, shortcut, icon: Icon }) => (
                        <Tool
                            key={value}
                            label={label}
                            shortcut={shortcut}
                            active={state.align === value}
                            onClick={() => chain().setTextAlign(value).run()}
                        >
                            <Icon className="size-[18px]" />
                        </Tool>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
            <Picker label="Line spacing" value={<ListTree className="text-foreground/80 size-[18px]" />} width="w-12">
                {lineHeights.map(({ label, value }) => (
                    <DropdownMenuItem key={value} onSelect={() => chain().setLineSpacing(value).run()}>
                        <span className={cn('w-4', state.lineHeight !== value && 'invisible')}>✓</span>
                        {label}
                    </DropdownMenuItem>
                ))}
            </Picker>
            <Tool label="Checklist" shortcut="⌘⇧9" active={state.taskList} onClick={() => chain().toggleTaskList().run()}>
                <ListChecks className="size-[18px]" />
            </Tool>
            <Tool label="Bulleted list" shortcut="⌘⇧8" active={state.bulletList} onClick={() => chain().toggleBulletList().run()}>
                <List className="size-[18px]" />
            </Tool>
            <Tool label="Numbered list" shortcut="⌘⇧7" active={state.orderedList} onClick={() => chain().toggleOrderedList().run()}>
                <ListOrdered className="size-[18px]" />
            </Tool>
            <Tool label="Decrease indent" shortcut="⇧Tab" onClick={() => chain().outdent().run()}>
                <IndentDecrease className="size-[18px]" />
            </Tool>
            <Tool label="Increase indent" shortcut="Tab" onClick={() => chain().indent().run()}>
                <IndentIncrease className="size-[18px]" />
            </Tool>
            <Tool label="Clear formatting" shortcut="⌘\" onClick={() => chain().unsetAllMarks().clearNodes().run()}>
                <RemoveFormatting className="size-[18px]" />
            </Tool>
        </div>
    );
}
