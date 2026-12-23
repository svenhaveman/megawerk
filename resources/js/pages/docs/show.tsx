import { AccountMenu } from '@/components/account-menu';
import { AppIcon } from '@/components/app-icon';
import { AppLauncher } from '@/components/app-launcher';
import { CommentsMargin } from '@/components/docs/comments-margin';
import { ImageUrlDialog, LinkDialog, ShortcutsDialog, WordCountDialog } from '@/components/docs/dialogs';
import { FindReplace } from '@/components/docs/find-replace';
import {
    CustomSpacingDialog,
    EquationDialog,
    type EquationTarget,
    ImageOptionsDialog,
    SpecialCharactersDialog,
} from '@/components/docs/insert-dialogs';
import { Menubar } from '@/components/docs/menubar';
import { type EditMode, ModeSwitch } from '@/components/docs/mode-switch';
import { Outline } from '@/components/docs/outline';
import { HeadersFootersDialog, PageSetupDialog } from '@/components/docs/page-setup-dialog';
import { Presence } from '@/components/docs/presence';
import { Tool, Toolbar } from '@/components/docs/toolbar';
import { DocVersionPreview } from '@/components/docs/version-preview';
import { ShareDialog } from '@/components/share-dialog';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { NameVersionDialog, VersionHistory } from '@/components/version-history';
import { type SaveSource, type SaveState, useAutosave } from '@/hooks/use-autosave';
import { type SyncState, useCollaboration } from '@/hooks/use-collaboration';
import { type Draft, useComments } from '@/hooks/use-comments';
import { usePageSetup } from '@/hooks/use-page-setup';
import { appByKey } from '@/lib/apps';
import { colorFor } from '@/lib/colors';
import { type Anchor, Comments, createAnchor, type Range } from '@/lib/docs/comments';
import { createExtensions } from '@/lib/docs/editor';
import { marginBoxes, pageStyle, printCss } from '@/lib/docs/page-setup';
import { Shortcuts } from '@/lib/docs/paragraph';
import { suggestionIdFor } from '@/lib/docs/suggestions';
import { postJson, putFile, type Role } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { type SharedData } from '@/types';
import {
    applySuggestions,
    disableSuggestChanges,
    enableSuggestChanges,
    revertSuggestions,
    withSuggestChanges,
} from '@handlewithcare/prosemirror-suggest-changes';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { type JSONContent } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret';
import { EditorContent, useEditor } from '@tiptap/react';
import { Cloud, CloudAlert, CloudUpload, Eye, Lock, MessageSquareText, Star } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

interface Props {
    document: {
        id: string;
        name: string;
        starred: boolean;
        parent_id: string | null;
        content: JSONContent | null;
        version: number;
        updated_at: string;
        role: Role;
        owner_name: string;
    };
    collabUrl: string | null;
}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

const saveLabels: Record<Exclude<SaveState | SyncState, 'conflict'>, { label: string; icon: typeof Cloud }> = {
    connecting: { label: 'Connecting…', icon: CloudUpload },
    saved: { label: 'Saved to Drive', icon: Cloud },
    unsaved: { label: 'Saving…', icon: CloudUpload },
    saving: { label: 'Saving…', icon: CloudUpload },
    offline: { label: "Offline. Your changes will sync when you're back.", icon: CloudAlert },
};

function download(filename: string, type: string, body: string) {
    const url = URL.createObjectURL(new Blob([body], { type }));
    const link = Object.assign(window.document.createElement('a'), { href: url, download: filename });
    link.click();
    URL.revokeObjectURL(url);
}

const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);

export default function DocumentEditor({ document: doc, collabUrl }: Props) {
    const { auth } = usePage<SharedData>().props;
    const canEdit = doc.role === 'owner' || doc.role === 'editor';
    const { provider, state: syncState, people } = useCollaboration(collabUrl, doc.id, route('docs.collab-token', doc.id));
    const page = usePageSetup(provider?.document ?? null, (doc.content as { page?: unknown } | null)?.page);
    const { forContent: pageForContent, subscribe: onPageChange } = page;
    const [pageSetupOpen, setPageSetupOpen] = useState(false);
    const [headersOpen, setHeadersOpen] = useState(false);
    const [spacingOpen, setSpacingOpen] = useState(false);
    const [imageOptionsOpen, setImageOptionsOpen] = useState(false);
    const [sharing, setSharing] = useState(false);
    const canComment = doc.role !== 'viewer';
    const [activeComment, setActiveComment] = useState<string | null>(null);
    const [commentDraft, setCommentDraft] = useState<{ range: Range; anchor: Anchor } | null>(null);
    const [showResolved, setShowResolved] = useState(false);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [nameVersionOpen, setNameVersionOpen] = useState(false);
    const [restoredFrom, setRestoredFrom] = useState<string | null>(null);
    const startComment = useRef(() => {});
    const [name, setName] = useState(doc.name);
    const [zoom, setZoom] = useState(100);
    const [showOutline, setShowOutline] = useState(true);
    const [mode, setMode] = useState<EditMode>('editing');
    const toggleSuggesting = useRef(() => {});
    const [findOpen, setFindOpen] = useState(false);
    const [linkOpen, setLinkOpen] = useState(false);
    const [imageUrlOpen, setImageUrlOpen] = useState(false);
    const [wordCountOpen, setWordCountOpen] = useState(false);
    const [shortcutsOpen, setShortcutsOpen] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [equation, setEquation] = useState<EquationTarget | null>(null);
    const [charactersOpen, setCharactersOpen] = useState(false);
    const title = useRef<HTMLInputElement>(null);
    const imageInput = useRef<HTMLInputElement>(null);

    const uploadImages = async (files: File[]) => {
        for (const file of files.filter((file) => IMAGE_TYPES.includes(file.type))) {
            try {
                const { id, upload_url, src } = await postJson<{ id: string; upload_url: string; src: string }>(route('docs.images.store', doc.id), {
                    name: file.name,
                    size: file.size,
                    mime_type: file.type,
                });
                await putFile(upload_url, file, () => {});
                await postJson(route('drive.uploads.complete', id));
                editor?.chain().focus().setImage({ src, alt: file.name }).run();
            } catch (error) {
                setNotice(`Couldn't add ${file.name}: ${(error as Error).message}`);
            }
        }
    };

    const imageFiles = (list: FileList | null | undefined) => Array.from(list ?? []).filter((file) => IMAGE_TYPES.includes(file.type));

    const editor = useEditor({
        extensions: [
            ...createExtensions({ collaborative: !!provider, onEquation: (latex, pos, kind) => setEquation({ latex, pos, kind }) }),
            ...(provider
                ? [
                      Collaboration.configure({ document: provider.document }),
                      CollaborationCaret.configure({ provider, user: { id: auth.user.id, name: auth.user.name, color: colorFor(auth.user.id) } }),
                  ]
                : []),
            Comments.configure({ onActivate: setActiveComment }),
            Shortcuts.configure({
                onComment: () => startComment.current(),
                onHistory: () => canEdit && setHistoryOpen(true),
                onLink: () => setLinkOpen(true),
                onFind: () => setFindOpen(true),
                onWordCount: () => setWordCountOpen(true),
                onShortcuts: () => setShortcutsOpen(true),
                onToggleSuggesting: () => toggleSuggesting.current(),
            }),
        ],
        // With collaboration the content arrives from the server as Yjs state.
        content: provider ? undefined : (doc.content ?? ''),
        editable: canEdit,
        autofocus: canEdit && !doc.content ? 'start' : false,
        editorProps: {
            attributes: { class: 'doc-content', spellcheck: 'true', 'aria-label': 'Document body' },
            // Pasted and dropped images are uploaded rather than embedded as data URLs.
            handlePaste: (_view, event) => {
                const files = imageFiles(event.clipboardData?.files);
                if (!files.length) return false;
                uploadImages(files);
                return true;
            },
            handleDrop: (_view, event) => {
                const files = imageFiles((event as DragEvent).dataTransfer?.files);
                if (!files.length) return false;
                uploadImages(files);
                return true;
            },
        },
    });

    // Route this person's own edits through suggestion tracking; remote, undo and accept/reject changes pass untouched.
    useEffect(() => {
        if (!editor || !canEdit) return;
        const original = editor.view.props.dispatchTransaction!;
        editor.view.setProps({ dispatchTransaction: withSuggestChanges(original, suggestionIdFor(auth.user.id)) });
        return () => {
            if (!editor.isDestroyed) editor.view.setProps({ dispatchTransaction: original });
        };
    }, [editor, canEdit, auth.user.id]);

    const changeMode = (next: EditMode) => {
        setMode(next);
        if (!editor) return;
        (next === 'suggesting' ? enableSuggestChanges : disableSuggestChanges)(editor.state, editor.view.dispatch);
        editor.setEditable(next !== 'viewing');
        if (next !== 'viewing') editor.commands.focus();
    };
    toggleSuggesting.current = () => canEdit && changeMode(mode === 'suggesting' ? 'editing' : 'suggesting');

    const saveSource = useMemo<SaveSource | null>(
        () =>
            editor && !provider && canEdit
                ? {
                      // The page setup is saved beside the content.
                      getJSON: () => ({ ...editor.getJSON(), ...pageForContent() }),
                      subscribe: (onChange) => {
                          editor.on('update', onChange);
                          const unsubscribe = onPageChange(onChange);
                          return () => {
                              editor.off('update', onChange);
                              unsubscribe();
                          };
                      },
                  }
                : null,
        [editor, provider, canEdit, pageForContent, onPageChange],
    );
    const autosaveState = useAutosave(saveSource, route('docs.update', doc.id), doc.version);
    const saveState = provider ? syncState : autosaveState;
    const comments = useComments('docs', doc.id, canComment, provider);

    startComment.current = () => {
        if (!editor || !canComment) return;
        const { from, to } = editor.state.selection;
        const anchor = from !== to ? createAnchor(editor.state.doc, { from, to }) : null;
        if (!anchor) return;
        setActiveComment(null);
        setCommentDraft({ range: { from, to }, anchor });
    };

    useEffect(() => {
        editor?.commands.setCommentThreads(comments.threads.map(({ id, anchor, resolved }) => ({ id, anchor, resolved })));
    }, [editor, comments.threads]);
    useEffect(() => void editor?.commands.setActiveComment(activeComment), [editor, activeComment]);
    useEffect(() => void editor?.commands.setCommentDraft(commentDraft?.range ?? null), [editor, commentDraft]);

    // Opened from a notification email: jump to that thread once comments have loaded.
    const jumped = useRef(false);
    useEffect(() => {
        const id = window.location.hash.match(/^#comment-(.+)$/)?.[1];
        if (jumped.current || !id || !comments.threads.some((thread) => thread.id === id)) return;
        jumped.current = true;
        setActiveComment(id);
        setTimeout(() => window.document.getElementById(`comment-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 100);
    }, [comments.threads]);

    /** A read-only editor doesn't follow the browser's selection, so copy it over for commenting. */
    const syncSelection = () => {
        if (!editor || canEdit) return;
        const selection = window.getSelection();
        if (!selection?.rangeCount || selection.isCollapsed || !editor.view.dom.contains(selection.anchorNode)) return;
        try {
            const anchor = editor.view.posAtDOM(selection.anchorNode!, selection.anchorOffset);
            const head = editor.view.posAtDOM(selection.focusNode!, selection.focusOffset);
            editor.commands.setTextSelection({ from: Math.min(anchor, head), to: Math.max(anchor, head) });
        } catch {
            // The selection ended outside the document text.
        }
    };

    const rename = () => {
        const trimmed = name.trim();
        if (!trimmed) return setName(doc.name);
        if (trimmed !== doc.name) router.patch(route('drive.items.update', doc.id), { name: trimmed }, { preserveScroll: true, preserveState: true });
    };

    if (!editor) return null;

    const status = saveState === 'conflict' ? null : saveLabels[saveState];

    return (
        <TooltipProvider delayDuration={500}>
            <Head title={name || 'Untitled document'} />
            <div className="bg-shell flex h-svh flex-col print:block print:h-auto print:bg-white">
                <header className="flex shrink-0 items-start gap-2 px-3 pt-2 print:hidden">
                    <Link href={route('docs.index')} aria-label="Docs home" className="mt-1 shrink-0">
                        <AppIcon app={appByKey('docs')} className="size-10 rounded-xl" />
                    </Link>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                            <input
                                ref={title}
                                aria-label="Rename"
                                value={name}
                                onChange={(event) => setName(event.target.value)}
                                onBlur={rename}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter') event.currentTarget.blur();
                                    if (event.key === 'Escape') {
                                        setName(doc.name);
                                        editor.commands.focus();
                                    }
                                }}
                                readOnly={!canEdit}
                                size={Math.max(8, name.length + 1)}
                                className="hover:border-foreground/30 focus:border-primary max-w-[60vw] truncate rounded border border-transparent bg-transparent px-1.5 py-0.5 text-lg outline-none"
                            />
                            {/* Stars are your own, on anything you can open. */}
                            <Tool
                                label={doc.starred ? 'Remove from starred' : 'Star'}
                                active={false}
                                onClick={() =>
                                    router.patch(
                                        route('drive.items.update', doc.id),
                                        { starred: !doc.starred },
                                        { preserveState: true, preserveScroll: true },
                                    )
                                }
                            >
                                <Star className={cn('size-[18px]', doc.starred && 'fill-amber-400 text-amber-400')} />
                            </Tool>
                            {!canEdit && (
                                <span className="bg-muted text-muted-foreground ml-1 flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs">
                                    <Eye className="size-3.5" /> {doc.role === 'commenter' ? 'Comment only' : 'View only'} · owned by {doc.owner_name}
                                </span>
                            )}
                            {canEdit && status && (
                                <span
                                    className={cn(
                                        'text-muted-foreground ml-1 flex items-center gap-1.5 text-xs',
                                        saveState === 'offline' && 'text-red-600',
                                    )}
                                    role="status"
                                >
                                    <status.icon className="size-4" />
                                    <span className="hidden sm:inline">{status.label}</span>
                                </span>
                            )}
                        </div>
                        <Menubar
                            editor={editor}
                            actions={{
                                readOnly: !canEdit,
                                canManage: doc.role === 'owner',
                                onNew: () => router.post(route('docs.store'), { parent_id: doc.role === 'owner' ? doc.parent_id : null }),
                                onCopy: () => router.post(route('docs.copy', doc.id)),
                                onRename: () => title.current?.select(),
                                onTrash: () =>
                                    router.delete(route('drive.items.destroy', doc.id), { onSuccess: () => router.visit(route('docs.index')) }),
                                onDownload: (format) => {
                                    if (format === 'docx') {
                                        setNotice('Preparing your Word file…');
                                        // Loaded when needed (Drive loads it for opening Word files too).
                                        void import('@/lib/docs/word')
                                            .then(({ buildDocx }) => buildDocx({ ...editor.getJSON(), page: page.setup }, name))
                                            .then(
                                                (blob) => {
                                                    setNotice(null);
                                                    const url = URL.createObjectURL(blob);
                                                    Object.assign(document.createElement('a'), {
                                                        href: url,
                                                        download: `${name || 'Document'}.docx`,
                                                    }).click();
                                                    URL.revokeObjectURL(url);
                                                },
                                                (error) => setNotice(`Couldn't make the Word file: ${(error as Error).message}`),
                                            );
                                    } else if (format === 'md')
                                        void import('@/lib/docs/word').then(({ toMarkdown }) =>
                                            download(`${name}.md`, 'text/markdown', toMarkdown(editor.getJSON())),
                                        );
                                    else if (format === 'html')
                                        download(
                                            `${name}.html`,
                                            'text/html',
                                            `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(name)}</title></head><body>${editor.getHTML()}</body></html>`,
                                        );
                                    else download(`${name}.txt`, 'text/plain', editor.getText({ blockSeparator: '\n\n' }));
                                },
                                onFind: () => setFindOpen(true),
                                onComment: () => startComment.current(),
                                onVersionHistory: () => setHistoryOpen(true),
                                onNameVersion: () => setNameVersionOpen(true),
                                onLink: () => setLinkOpen(true),
                                onImageUpload: () => imageInput.current?.click(),
                                onSpecialCharacters: () => setCharactersOpen(true),
                                onPageSetup: () => setPageSetupOpen(true),
                                onHeadersFooters: () => setHeadersOpen(true),
                                onCustomSpacing: () => setSpacingOpen(true),
                                onImageOptions: () => setImageOptionsOpen(true),
                                onEquation: () => setEquation({ latex: '', pos: null, kind: 'inline' }),
                                onImageUrl: () => setImageUrlOpen(true),
                                onWordCount: () => setWordCountOpen(true),
                                onShortcuts: () => setShortcutsOpen(true),
                                onAcceptAll: () => applySuggestions(editor.state, editor.view.dispatch),
                                onRejectAll: () => revertSuggestions(editor.state, editor.view.dispatch),
                                showOutline,
                                onToggleOutline: () => setShowOutline((value) => !value),
                            }}
                        />
                    </div>
                    <div className="flex shrink-0 items-center gap-2 pt-1">
                        {canEdit && <ModeSwitch mode={mode} onChange={changeMode} />}
                        <Presence people={people} />
                        {canComment && (
                            <Tool
                                label={showResolved ? 'Hide resolved comments' : 'Show resolved comments'}
                                active={showResolved}
                                onClick={() => setShowResolved((value) => !value)}
                            >
                                <MessageSquareText className="size-5" />
                            </Tool>
                        )}
                        <Button
                            onClick={() => setSharing(true)}
                            className="text-foreground dark:bg-primary/30 h-10 rounded-full bg-[hsl(206,100%,88%)] px-5 shadow-none hover:bg-[hsl(206,100%,84%)]"
                        >
                            <Lock className="size-4" /> Share
                        </Button>
                        <AppLauncher />
                        <AccountMenu />
                    </div>
                </header>

                {canEdit && (
                    <div className="shrink-0 px-3 py-2 print:hidden">
                        <Toolbar
                            editor={editor}
                            zoom={zoom}
                            onZoom={setZoom}
                            onLink={() => setLinkOpen(true)}
                            onImage={() => imageInput.current?.click()}
                            onComment={() => startComment.current()}
                        />
                    </div>
                )}

                {saveState === 'conflict' && (
                    <div
                        className="mx-3 mb-2 flex items-center gap-3 rounded-lg bg-amber-100 px-4 py-2 text-sm text-amber-900 print:hidden"
                        role="alert"
                    >
                        This document was changed in another tab or on another device, so your latest edits weren't saved.
                        <button className="font-medium underline" onClick={() => window.location.reload()}>
                            Reload the latest version
                        </button>
                    </div>
                )}
                {restoredFrom && (
                    <div className="mx-3 mb-2 flex items-center gap-3 rounded-lg bg-[hsl(216,80%,93%)] px-4 py-2 text-sm print:hidden" role="status">
                        Restored the version from {restoredFrom}. The previous state is kept in version history.
                        <button className="ml-auto font-medium underline" onClick={() => setRestoredFrom(null)}>
                            Dismiss
                        </button>
                    </div>
                )}
                {notice && (
                    <div className="mx-3 mb-2 flex items-center gap-3 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-800 print:hidden" role="alert">
                        {notice}
                        <button className="ml-auto font-medium underline" onClick={() => setNotice(null)}>
                            Dismiss
                        </button>
                    </div>
                )}

                <div className="relative flex min-h-0 flex-1 print:block">
                    {showOutline && <Outline editor={editor} onClose={() => setShowOutline(false)} />}
                    <main className="flex-1 overflow-auto pb-16 print:overflow-visible print:p-0">
                        <div className="mx-auto flex w-max items-start gap-6 px-4 print:block print:w-auto print:p-0">
                            <div
                                className="doc-page"
                                style={{ zoom: zoom / 100, ...pageStyle(page.setup) }}
                                onMouseUp={syncSelection}
                                onKeyUp={syncSelection}
                                onClick={(event) => event.target === event.currentTarget && editor.commands.focus('end')}
                            >
                                {(['top', 'bottom'] as const).map((edge) => {
                                    // The header and footer in the margins; on paper the browser repeats them on every page.
                                    const boxes = marginBoxes(page.setup)[edge];
                                    if (!Object.values(boxes).some((box) => box.text || box.number)) return null;
                                    return (
                                        <button
                                            key={edge}
                                            type="button"
                                            className={`doc-margin-line doc-margin-${edge} print:hidden`}
                                            aria-label={edge === 'top' ? 'Edit header' : 'Edit footer'}
                                            disabled={!canEdit}
                                            onClick={() => setHeadersOpen(true)}
                                        >
                                            {(['left', 'center', 'right'] as const).map((side) => (
                                                <span key={side}>
                                                    {boxes[side].text}
                                                    {boxes[side].text && boxes[side].number && '  '}
                                                    {boxes[side].number && (page.setup.numberFirstPage ? '1' : '')}
                                                </span>
                                            ))}
                                        </button>
                                    );
                                })}
                                <EditorContent editor={editor} />
                            </div>
                            {canComment && (
                                <CommentsMargin
                                    editor={editor}
                                    threads={comments.threads}
                                    people={comments.mentionable}
                                    me={{ id: auth.user.id, name: auth.user.name }}
                                    canComment={canComment}
                                    canDeleteAny={comments.canDeleteAny}
                                    canReview={canEdit}
                                    showResolved={showResolved}
                                    active={activeComment}
                                    onActivate={setActiveComment}
                                    draft={commentDraft?.range ?? null}
                                    onStartDraft={() => startComment.current()}
                                    onCancelDraft={() => setCommentDraft(null)}
                                    onSubmitDraft={async (draft: Draft) => {
                                        const saved = await comments.start(draft, commentDraft!.anchor);
                                        if (saved) setCommentDraft(null);
                                        return saved;
                                    }}
                                    actions={comments}
                                    error={comments.error}
                                />
                            )}
                        </div>
                    </main>
                    {findOpen && <FindReplace editor={editor} readOnly={!canEdit} onClose={() => (setFindOpen(false), editor.commands.focus())} />}
                </div>
            </div>

            <input
                ref={imageInput}
                type="file"
                accept={IMAGE_TYPES.join(',')}
                hidden
                onChange={(event) => {
                    uploadImages(Array.from(event.target.files ?? []));
                    event.target.value = '';
                }}
            />
            <LinkDialog editor={editor} open={linkOpen} onClose={() => setLinkOpen(false)} />
            <EquationDialog editor={editor} target={equation} onClose={() => setEquation(null)} />
            <SpecialCharactersDialog editor={editor} open={charactersOpen} onClose={() => setCharactersOpen(false)} />
            <PageSetupDialog open={pageSetupOpen} setup={page.setup} onSave={page.change} onClose={() => setPageSetupOpen(false)} />
            <CustomSpacingDialog editor={editor} open={spacingOpen} onClose={() => setSpacingOpen(false)} />
            <ImageOptionsDialog editor={editor} open={imageOptionsOpen} onClose={() => setImageOptionsOpen(false)} />
            <HeadersFootersDialog open={headersOpen} setup={page.setup} onSave={page.change} onClose={() => setHeadersOpen(false)} />
            {/* Paper and margins when printing or saving as PDF. */}
            <style>{printCss(page.setup)}</style>
            <ImageUrlDialog editor={editor} open={imageUrlOpen} onClose={() => setImageUrlOpen(false)} />
            <WordCountDialog editor={editor} open={wordCountOpen} onClose={() => setWordCountOpen(false)} />
            <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
            <ShareDialog item={sharing ? { id: doc.id, name } : null} onClose={() => setSharing(false)} />
            {historyOpen && (
                <VersionHistory<JSONContent>
                    app="docs"
                    documentId={doc.id}
                    noun="document"
                    currentContent={() => editor.getJSON()}
                    applyContent={(content) => editor.commands.setContent(content, { emitUpdate: true })}
                    renderPreview={(content, previous) => <DocVersionPreview content={content} previous={previous} />}
                    layout="page"
                    onClose={() => setHistoryOpen(false)}
                    onRestored={(label) => {
                        setHistoryOpen(false);
                        setRestoredFrom(label);
                    }}
                />
            )}
            <NameVersionDialog
                app="docs"
                open={nameVersionOpen}
                documentId={doc.id}
                currentContent={() => editor.getJSON()}
                onClose={() => setNameVersionOpen(false)}
            />
        </TooltipProvider>
    );
}
