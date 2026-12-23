import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { lineHeights, styles } from '@/lib/docs/constants';
import { type Editor, useEditorState } from '@tiptap/react';
import {
    AlignLeft,
    Bold,
    Bookmark as BookmarkIcon,
    CheckCheck,
    ClipboardCopy,
    Code,
    Copy,
    Download,
    FilePlus,
    FileSliders,
    FolderOpen,
    Hash,
    Heading,
    History,
    Image as ImageIcon,
    ImagePlus,
    Italic,
    Keyboard,
    Link2,
    List,
    ListChecks,
    ListTree,
    MessageSquarePlus,
    Minus,
    Omega,
    PanelTop,
    Pencil,
    Printer,
    Redo2,
    RemoveFormatting,
    Replace,
    Scissors,
    SeparatorHorizontal,
    Sigma,
    SquareDashed,
    Strikethrough,
    Subscript,
    Superscript,
    Table,
    Text,
    Trash2,
    Underline,
    Undo2,
    WholeWord,
    X,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';

export interface MenuActions {
    readOnly: boolean;
    canManage: boolean;
    onNew: () => void;
    onCopy: () => void;
    onRename: () => void;
    onTrash: () => void;
    onDownload: (format: 'docx' | 'html' | 'md' | 'txt') => void;
    onFind: () => void;
    onComment: () => void;
    onVersionHistory: () => void;
    onNameVersion: () => void;
    onLink: () => void;
    onImageUpload: () => void;
    onSpecialCharacters: () => void;
    onEquation: () => void;
    onPageSetup: () => void;
    onHeadersFooters: () => void;
    onCustomSpacing: () => void;
    onImageOptions: () => void;
    onImageUrl: () => void;
    onWordCount: () => void;
    onShortcuts: () => void;
    onAcceptAll: () => void;
    onRejectAll: () => void;
    showOutline: boolean;
    onToggleOutline: () => void;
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

function TablePicker({ onPick }: { onPick: (rows: number, cols: number) => void }) {
    const [hover, setHover] = useState({ rows: 0, cols: 0 });

    return (
        <div className="p-2">
            <div className="grid grid-cols-8 gap-0.5" onMouseLeave={() => setHover({ rows: 0, cols: 0 })}>
                {Array.from({ length: 64 }, (_, index) => {
                    const rows = Math.floor(index / 8) + 1;
                    const cols = (index % 8) + 1;
                    const lit = rows <= hover.rows && cols <= hover.cols;
                    return (
                        <button
                            key={index}
                            type="button"
                            aria-label={`${rows} by ${cols} table`}
                            onMouseEnter={() => setHover({ rows, cols })}
                            onFocus={() => setHover({ rows, cols })}
                            onClick={() => onPick(rows, cols)}
                            className={`size-4 border ${lit ? 'border-primary bg-primary/20' : 'border-foreground/20'}`}
                        />
                    );
                })}
            </div>
            <p className="text-muted-foreground mt-2 text-center text-xs">{hover.rows ? `${hover.cols} × ${hover.rows}` : 'Insert table'}</p>
        </div>
    );
}

export function Menubar({ editor, actions }: { editor: Editor; actions: MenuActions }) {
    const chain = () => editor.chain().focus();
    const can = useEditorState({
        editor,
        selector: ({ editor }) => ({
            undo: editor.can().undo(),
            redo: editor.can().redo(),
            table: editor.isActive('table'),
            merge: editor.can().mergeCells(),
            split: editor.can().splitCell(),
        }),
    });
    // Cut and copy work through the browser's own clipboard handling of the selection.
    const clipboard = (command: 'cut' | 'copy') => {
        editor.commands.focus();
        document.execCommand(command);
    };

    return (
        <nav className="-ml-2 flex flex-wrap items-center" aria-label="Document menu">
            <Menu label="File">
                <DropdownMenuItem onSelect={actions.onNew}>
                    <FilePlus /> New document
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                    <a href={route('drive.index')}>
                        <FolderOpen /> Open from Drive
                    </a>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={actions.onCopy}>
                    <Copy /> Make a copy
                </DropdownMenuItem>
                {!actions.readOnly && (
                    <DropdownMenuSub>
                        <DropdownMenuSubTrigger>
                            <History className="mr-2 size-4" /> Version history
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="min-w-64">
                            <DropdownMenuItem onSelect={actions.onNameVersion}>Name current version</DropdownMenuItem>
                            <DropdownMenuItem onSelect={actions.onVersionHistory}>
                                See version history <DropdownMenuShortcut>⌘⌥⇧H</DropdownMenuShortcut>
                            </DropdownMenuItem>
                        </DropdownMenuSubContent>
                    </DropdownMenuSub>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                        <Download className="mr-2 size-4" /> Download
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                        <DropdownMenuItem onSelect={() => actions.onDownload('docx')}>Microsoft Word (.docx)</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => window.print()}>PDF document (.pdf)</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => actions.onDownload('html')}>Web page (.html)</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => actions.onDownload('md')}>Markdown (.md)</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => actions.onDownload('txt')}>Plain text (.txt)</DropdownMenuItem>
                    </DropdownMenuSubContent>
                </DropdownMenuSub>
                {!actions.readOnly && (
                    <DropdownMenuItem onSelect={actions.onRename}>
                        <Pencil /> Rename
                    </DropdownMenuItem>
                )}
                {actions.canManage && (
                    <DropdownMenuItem onSelect={actions.onTrash}>
                        <Trash2 /> Move to trash
                    </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                {!actions.readOnly && (
                    <DropdownMenuItem onSelect={actions.onPageSetup}>
                        <FileSliders /> Page setup
                    </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => window.print()}>
                    <Printer /> Print <DropdownMenuShortcut>⌘P</DropdownMenuShortcut>
                </DropdownMenuItem>
            </Menu>

            <Menu label="Edit">
                {!actions.readOnly && (
                    <>
                        <DropdownMenuItem disabled={!can.undo} onSelect={() => chain().undo().run()}>
                            <Undo2 /> Undo <DropdownMenuShortcut>⌘Z</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={!can.redo} onSelect={() => chain().redo().run()}>
                            <Redo2 /> Redo <DropdownMenuShortcut>⌘Y</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => clipboard('cut')}>
                            <Scissors /> Cut <DropdownMenuShortcut>⌘X</DropdownMenuShortcut>
                        </DropdownMenuItem>
                    </>
                )}
                <DropdownMenuItem onSelect={() => clipboard('copy')}>
                    <ClipboardCopy /> Copy <DropdownMenuShortcut>⌘C</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => chain().selectAll().run()}>
                    <SquareDashed /> Select all <DropdownMenuShortcut>⌘A</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={actions.onFind}>
                    <Replace /> Find and replace <DropdownMenuShortcut>⌘H</DropdownMenuShortcut>
                </DropdownMenuItem>
            </Menu>

            <Menu label="View">
                <DropdownMenuCheckboxItem checked={actions.showOutline} onCheckedChange={actions.onToggleOutline}>
                    Show outline
                </DropdownMenuCheckboxItem>
            </Menu>

            {!actions.readOnly && (
                <>
                    <Menu label="Insert">
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <ImagePlus className="mr-2 size-4" /> Image
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                <DropdownMenuItem onSelect={actions.onImageUpload}>Upload from computer</DropdownMenuItem>
                                <DropdownMenuItem onSelect={actions.onImageUrl}>By URL</DropdownMenuItem>
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <Table className="mr-2 size-4" /> Table
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                <TablePicker onPick={(rows, cols) => chain().insertTable({ rows, cols, withHeaderRow: false }).run()} />
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={actions.onComment}>
                            <MessageSquarePlus /> Comment <DropdownMenuShortcut>⌘⌥M</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={actions.onLink}>
                            <Link2 /> Link <DropdownMenuShortcut>⌘K</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => chain().insertFootnote().run()}>
                            <Superscript /> Footnote <DropdownMenuShortcut>⌘⌥F</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => chain().insertBookmark().run()}>
                            <BookmarkIcon /> Bookmark
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => chain().setHorizontalRule().run()}>
                            <Minus /> Horizontal line
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => chain().setPageBreak().run()}>
                            <SeparatorHorizontal /> Page break <DropdownMenuShortcut>⌘↵</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={actions.onHeadersFooters}>
                            <PanelTop /> Headers & footers
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={actions.onHeadersFooters}>
                            <Hash /> Page numbers
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => chain().toggleTaskList().run()}>
                            <ListChecks /> Checklist
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={actions.onSpecialCharacters}>
                            <Omega /> Special characters
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={actions.onEquation}>
                            <Sigma /> Equation
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => chain().insertTableOfContents().run()}>
                            <ListTree /> Table of contents
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => chain().toggleCodeBlock().run()}>
                            <Code /> Code block
                        </DropdownMenuItem>
                    </Menu>

                    <Menu label="Format">
                        {editor.isActive('image') && (
                            <>
                                <DropdownMenuItem onSelect={actions.onImageOptions}>
                                    <ImageIcon /> Image options
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                            </>
                        )}
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <Bold className="mr-2 size-4" /> Text
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent className="min-w-56">
                                <DropdownMenuItem onSelect={() => chain().toggleBold().run()}>
                                    <Bold /> Bold <DropdownMenuShortcut>⌘B</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().toggleItalic().run()}>
                                    <Italic /> Italic <DropdownMenuShortcut>⌘I</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().toggleUnderline().run()}>
                                    <Underline /> Underline <DropdownMenuShortcut>⌘U</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().toggleStrike().run()}>
                                    <Strikethrough /> Strikethrough <DropdownMenuShortcut>⌘⇧X</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().toggleSuperscript().run()}>
                                    <Superscript /> Superscript <DropdownMenuShortcut>⌘.</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().toggleSubscript().run()}>
                                    <Subscript /> Subscript <DropdownMenuShortcut>⌘,</DropdownMenuShortcut>
                                </DropdownMenuItem>
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <Heading className="mr-2 size-4" /> Paragraph styles
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                {styles.map(({ label, style, shortcut }) => (
                                    <DropdownMenuItem key={style} onSelect={() => chain().setTextStyle(style).run()}>
                                        {label}
                                        {shortcut && <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <AlignLeft className="mr-2 size-4" /> Align &amp; indent
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent className="min-w-56">
                                {(['left', 'center', 'right', 'justify'] as const).map((align) => (
                                    <DropdownMenuItem key={align} className="capitalize" onSelect={() => chain().setTextAlign(align).run()}>
                                        {align}
                                    </DropdownMenuItem>
                                ))}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={() => chain().indent().run()}>
                                    Increase indent <DropdownMenuShortcut>Tab</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().outdent().run()}>
                                    Decrease indent <DropdownMenuShortcut>⇧Tab</DropdownMenuShortcut>
                                </DropdownMenuItem>
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <Text className="mr-2 size-4" /> Line spacing
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                {lineHeights.map(({ label, value }) => (
                                    <DropdownMenuItem key={value} onSelect={() => chain().setLineSpacing(value).run()}>
                                        {label}
                                    </DropdownMenuItem>
                                ))}
                                <DropdownMenuSeparator />
                                {(() => {
                                    const attributes = editor.getAttributes(editor.isActive('heading') ? 'heading' : 'paragraph');
                                    return (
                                        <>
                                            <DropdownMenuItem
                                                onSelect={() =>
                                                    chain()
                                                        .setParagraphSpacing({ before: attributes.spaceBefore ? null : 10 })
                                                        .run()
                                                }
                                            >
                                                {attributes.spaceBefore ? 'Remove space before paragraph' : 'Add space before paragraph'}
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                onSelect={() =>
                                                    chain()
                                                        .setParagraphSpacing({ after: attributes.spaceAfter ? null : 10 })
                                                        .run()
                                                }
                                            >
                                                {attributes.spaceAfter ? 'Remove space after paragraph' : 'Add space after paragraph'}
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onSelect={actions.onCustomSpacing}>Custom spacing…</DropdownMenuItem>
                                        </>
                                    );
                                })()}
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <List className="mr-2 size-4" /> Bullets &amp; numbering
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                <DropdownMenuItem onSelect={() => chain().toggleBulletList().run()}>Bulleted list</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().toggleOrderedList().run()}>Numbered list</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().toggleTaskList().run()}>Checklist</DropdownMenuItem>
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger disabled={!can.table}>
                                <Table className="mr-2 size-4" /> Table
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent className="min-w-56">
                                <DropdownMenuItem onSelect={() => chain().addRowBefore().run()}>Insert row above</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().addRowAfter().run()}>Insert row below</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().addColumnBefore().run()}>Insert column left</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().addColumnAfter().run()}>Insert column right</DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={() => chain().deleteRow().run()}>Delete row</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().deleteColumn().run()}>Delete column</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().deleteTable().run()}>Delete table</DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem disabled={!can.merge} onSelect={() => chain().mergeCells().run()}>
                                    Merge cells
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!can.split} onSelect={() => chain().splitCell().run()}>
                                    Unmerge cells
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => chain().toggleHeaderRow().run()}>Toggle header row</DropdownMenuItem>
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => chain().unsetAllMarks().clearNodes().run()}>
                            <RemoveFormatting /> Clear formatting <DropdownMenuShortcut>⌘\</DropdownMenuShortcut>
                        </DropdownMenuItem>
                    </Menu>
                </>
            )}

            <Menu label="Tools">
                <DropdownMenuItem onSelect={actions.onWordCount}>
                    <WholeWord /> Word count <DropdownMenuShortcut>⌘⇧C</DropdownMenuShortcut>
                </DropdownMenuItem>
                {!actions.readOnly && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={actions.onAcceptAll}>
                            <CheckCheck /> Accept all suggestions
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={actions.onRejectAll}>
                            <X /> Reject all suggestions
                        </DropdownMenuItem>
                    </>
                )}
            </Menu>

            <Menu label="Help">
                <DropdownMenuItem onSelect={actions.onShortcuts}>
                    <Keyboard /> Keyboard shortcuts <DropdownMenuShortcut>⌘/</DropdownMenuShortcut>
                </DropdownMenuItem>
            </Menu>
        </nav>
    );
}
