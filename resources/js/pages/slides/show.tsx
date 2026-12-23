import { AccountMenu } from '@/components/account-menu';
import { AppIcon } from '@/components/app-icon';
import { AppLauncher } from '@/components/app-launcher';
import { LinkDialog } from '@/components/docs/dialogs';
import { Presence } from '@/components/docs/presence';
import { Tool as ToolButton } from '@/components/docs/toolbar';
import { ShareDialog } from '@/components/share-dialog';
import { type Remote, SlideCanvas, type Tool } from '@/components/slides/canvas';
import { downloadPptx, presentationText, printPresentation } from '@/components/slides/export';
import { Filmstrip } from '@/components/slides/filmstrip';
import { FindReplaceDialog, SlideNumbersDialog } from '@/components/slides/find-replace';
import { type SlideMenuActions, SlideMenubar } from '@/components/slides/menubar';
import { BackgroundDialog, type SlideAnchor, SlideComments, ThemePanel, TransitionPanel } from '@/components/slides/panels';
import { SlideView } from '@/components/slides/slide-view';
import { Slideshow } from '@/components/slides/slideshow';
import { TextEditor } from '@/components/slides/text-editor';
import { type FormatChange, type FormatState, SlideToolbar } from '@/components/slides/toolbar';
import { SlidesVersionPreview } from '@/components/slides/version-preview';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { TooltipProvider } from '@/components/ui/tooltip';
import { NameVersionDialog, VersionHistory } from '@/components/version-history';
import { type SaveSource, useAutosave } from '@/hooks/use-autosave';
import { useCollaboration } from '@/hooks/use-collaboration';
import { type Draft, useComments } from '@/hooks/use-comments';
import { appByKey } from '@/lib/apps';
import { colorFor } from '@/lib/colors';
import { postJson, putFile, type Role } from '@/lib/drive';
import {
    type BoxText,
    elementsOf,
    fromJSON,
    hasText,
    insertSlides,
    LOCAL,
    metaOf,
    numbersOf,
    type PresentationJSON,
    readText,
    SLIDE_H,
    SLIDE_W,
    type SlideElement,
    type SlideJSON,
    slideNumber,
    slidesOf,
    textsOf,
    toJSON,
    type Transition,
} from '@/lib/slides/model';
import {
    addElement,
    addSlide,
    align,
    applyLayout,
    arrange,
    changeText,
    copyElements,
    copySlides,
    deleteElements,
    deleteSlides,
    distribute,
    duplicateSlides,
    type ElementWithText,
    moveSlides,
    newId,
    pasteElements,
    updateElements,
} from '@/lib/slides/operations';
import { allMarked, clearAlignAll, clearAll, clearStyleAll, plainText, setMarkAll, textDoc, toggleListAll } from '@/lib/slides/text';
import { textDefaults, themeByKey } from '@/lib/slides/themes';
import { cn } from '@/lib/utils';
import { type SharedData } from '@/types';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { type Editor, useEditorState } from '@tiptap/react';
import { ChevronDown, Cloud, CloudAlert, CloudUpload, Eye, Lock, MessageSquareText, MonitorPlay, Star, StickyNote } from 'lucide-react';
import { type MouseEvent as ReactMouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';

interface Props {
    presentation: {
        id: string;
        name: string;
        starred: boolean;
        content: PresentationJSON;
        version: number;
        role: Role;
        owner_name: string;
    };
    collabUrl: string | null;
}

const statusLabels = {
    connecting: { label: 'Connecting…', icon: CloudUpload },
    saved: { label: 'Saved to Drive', icon: Cloud },
    unsaved: { label: 'Saving…', icon: CloudUpload },
    saving: { label: 'Saving…', icon: CloudUpload },
    offline: { label: "Offline. Your changes will sync when you're back.", icon: CloudAlert },
    conflict: { label: 'Changed elsewhere. Reload to continue.', icon: CloudAlert },
} as const;

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const CLIPBOARD_TYPE = 'application/x-megawerk-slides';
const MARKS = { bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strike' } as const;

type Clip = { elements: ElementWithText[] } | { slides: SlideJSON[] };

function download(filename: string, type: string, body: string) {
    const url = URL.createObjectURL(new Blob([body], { type }));
    Object.assign(document.createElement('a'), { href: url, download: filename }).click();
    URL.revokeObjectURL(url);
}

const imageSize = (file: File) =>
    new Promise<{ width: number; height: number }>((resolve) => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => {
            resolve({ width: image.naturalWidth || 400, height: image.naturalHeight || 300 });
            URL.revokeObjectURL(url);
        };
        image.onerror = () => resolve({ width: 400, height: 300 });
        image.src = url;
    });

const typing = (target: EventTarget | null) => {
    const element = target as HTMLElement | null;
    return !!element && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName));
};

export default function PresentationEditor({ presentation, collabUrl }: Props) {
    const { auth, notice: flashNotice } = usePage<SharedData>().props;
    const canEdit = presentation.role === 'owner' || presentation.role === 'editor';
    const canComment = canEdit || presentation.role === 'commenter';
    const me = useMemo(() => ({ id: auth.user.id, name: auth.user.name, color: colorFor(auth.user.id) }), [auth.user]);
    const { provider, state: syncState, people } = useCollaboration(collabUrl, presentation.id, route('slides.collab-token', presentation.id));

    // With collaboration the server fills the shared document; otherwise start from the saved JSON.
    const [doc] = useState(() => {
        if (provider) return provider.document;
        const local = new Y.Doc();
        fromJSON(local, presentation.content);
        return local;
    });
    // One undo step per action; typing has its own undo inside each box.
    const [undoManager] = useState(
        () => new Y.UndoManager([slidesOf(doc), textsOf(doc), metaOf(doc)], { trackedOrigins: new Set([LOCAL]), captureTimeout: 0 }),
    );
    const [revision, setRevision] = useState(0);

    useEffect(() => {
        const bump = () => setRevision((value) => value + 1);
        doc.on('update', bump);
        return () => {
            doc.off('update', bump);
            undoManager.destroy();
        };
    }, [doc, undoManager]);

    const json = useMemo(() => toJSON(doc), [doc, revision]); // eslint-disable-line react-hooks/exhaustive-deps
    const theme = themeByKey(json.theme);
    const slides = json.slides;
    const numberOf = (id: string) =>
        slideNumber(
            json,
            slides.findIndex((slide) => slide.id === id),
        );

    const [currentId, setCurrentId] = useState(presentation.content.slides[0]?.id ?? '');
    const lastIndex = useRef(0);
    const currentIndex = Math.max(
        0,
        slides.findIndex((slide) => slide.id === currentId),
    );
    const current: SlideJSON | undefined = slides.find((slide) => slide.id === currentId) ?? slides[Math.min(lastIndex.current, slides.length - 1)];
    const slideMap = current
        ? slidesOf(doc)
              .toArray()
              .find((slide) => slide.get('id') === current.id)
        : undefined;
    useEffect(() => {
        if (current && current.id !== currentId) setCurrentId(current.id);
        lastIndex.current = currentIndex;
    }, [current, currentId, currentIndex]);

    const [selectedSlides, setSelectedSlides] = useState<string[]>([]);
    const [selected, setSelectedRaw] = useState<string[]>([]);
    const [editing, setEditingRaw] = useState<string | null>(null);
    const [textEditor, setTextEditor] = useState<Editor | null>(null);
    const [tool, setTool] = useState<Tool>(null);
    const [zoom, setZoom] = useState<number | 'fit'>('fit');
    const [panel, setPanel] = useState<'themes' | 'transition' | 'comments' | null>(null);
    const [findOpen, setFindOpen] = useState(false);
    const [numbersOpen, setNumbersOpen] = useState(false);
    const [backgroundOpen, setBackgroundOpen] = useState(false);
    const [notesShown, setNotesShown] = useState(true);
    const [grid, setGrid] = useState(false);
    const [presenting, setPresenting] = useState<{ start: string; presenter: boolean } | null>(null);
    const [sharing, setSharing] = useState(false);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [nameVersionOpen, setNameVersionOpen] = useState(false);
    const [linkOpen, setLinkOpen] = useState(false);
    const [notice, setNotice] = useState<string | null>(flashNotice);
    const [name, setName] = useState(presentation.name);
    const [focusArea, setFocusArea] = useState<'canvas' | 'filmstrip'>('canvas');
    const [menu, setMenu] = useState<{ x: number; y: number; area: 'canvas' | 'filmstrip' } | null>(null);
    const clipboard = useRef<Clip | null>(null);
    const imageInput = useRef<HTMLInputElement>(null);
    const title = useRef<HTMLInputElement>(null);

    const elementById = new Map(current?.elements.map((element) => [element.id, element]));
    const selection = selected.filter((id) => elementById.has(id));
    const selectedElements = selection.map((id) => elementById.get(id)!);
    const setSelected = (ids: string[]) => setSelectedRaw(ids);
    const slideSelection = selectedSlides.filter((id) => slides.some((slide) => slide.id === id));
    const chosenSlides = slideSelection.length ? slideSelection : current ? [current.id] : [];

    const write = useCallback((change: () => void) => canEdit && doc.transact(change, LOCAL), [canEdit, doc]);

    // Leaving a text box you added but never typed in removes it.
    const setEditing = (id: string | null) => {
        const left = editing && editing !== id ? editing : null;
        setEditingRaw(id);
        if (!left || !canEdit) return;
        const slide = slidesOf(doc)
            .toArray()
            .find((candidate) => elementsOf(candidate).has(left));
        const element = slide && elementsOf(slide).get(left);
        if (slide && element?.kind === 'text' && !element.role && !element.fill && !element.stroke && readText(doc, left) === null) {
            doc.transact(() => deleteElements(doc, slide, [left]), LOCAL);
            setSelectedRaw((ids) => ids.filter((other) => other !== left));
        }
    };

    const goTo = (id: string) => {
        if (id === current?.id) return;
        setCurrentId(id);
        setSelected([]);
        setEditing(null);
    };

    // Tell others where we are, and show where they are.
    useEffect(() => {
        const awareness = provider?.awareness;
        if (!awareness) return;
        awareness.setLocalStateField('user', me);
        awareness.setLocalStateField('slide', { id: current?.id, ids: selection });
    }, [provider, me, current?.id, selection.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

    const [awarenessStates, setAwarenessStates] = useState<{ clientId: number; name: string; color: string; slide: string; ids: string[] }[]>([]);
    useEffect(() => {
        const awareness = provider?.awareness;
        if (!awareness) return;
        const update = () =>
            setAwarenessStates(
                [...awareness.getStates().entries()]
                    .filter(([clientId, state]) => clientId !== awareness.clientID && state.user && state.slide?.id)
                    .map(([clientId, state]) => ({
                        clientId,
                        name: state.user.name,
                        color: state.user.color,
                        slide: state.slide.id,
                        ids: state.slide.ids ?? [],
                    })),
            );
        awareness.on('change', update);
        update();
        return () => awareness.off('change', update);
    }, [provider]);
    const others: Remote[] = awarenessStates.filter((state) => state.slide === current?.id);
    const presence = useMemo(() => {
        const map = new Map<string, { name: string; color: string }[]>();
        awarenessStates.forEach((state) => map.set(state.slide, [...(map.get(state.slide) ?? []), { name: state.name, color: state.color }]));
        return map;
    }, [awarenessStates]);

    // Saving without the collaboration server: every change here is this person's own.
    const saveSource = useMemo<SaveSource | null>(
        () =>
            !provider && canEdit
                ? {
                      getJSON: () => toJSON(doc),
                      subscribe: (onChange) => {
                          doc.on('update', onChange);
                          return () => doc.off('update', onChange);
                      },
                  }
                : null,
        [provider, canEdit, doc],
    );
    const autosaveState = useAutosave(saveSource, route('slides.update', presentation.id), presentation.version);
    const saveState = provider ? syncState : autosaveState;
    const status = statusLabels[saveState];

    // Slides.
    const newSlide = (layout?: SlideJSON['layout']) => {
        const at = current ? slides.indexOf(current) + 1 : slides.length;
        const nextLayout = layout ?? (current?.layout === 'title' ? 'title_body' : (current?.layout ?? 'title_body'));
        let id = '';
        write(() => (id = addSlide(doc, at, nextLayout)));
        if (id) {
            goTo(id);
            setSelectedSlides([id]);
        }
    };
    const duplicateSlide = () => {
        let ids: string[] = [];
        write(() => (ids = duplicateSlides(doc, chosenSlides)));
        if (ids.length) {
            goTo(ids[0]);
            setSelectedSlides(ids);
        }
    };
    const removeSlides = () => {
        if (slides.length <= 1) return setNotice('A presentation needs at least one slide.');
        const index = slides.findIndex((slide) => chosenSlides.includes(slide.id));
        write(() => deleteSlides(doc, chosenSlides));
        const rest = slides.filter((slide) => !chosenSlides.includes(slide.id));
        const next = rest[Math.min(index, rest.length - 1)];
        if (next) {
            goTo(next.id);
            setSelectedSlides([next.id]);
        }
    };
    const moveSlide = (where: 'start' | 'up' | 'down' | 'end') => {
        const indexes = slides.map((slide, index) => (chosenSlides.includes(slide.id) ? index : -1)).filter((index) => index >= 0);
        const to = {
            start: 0,
            up: Math.max(0, Math.min(...indexes) - 1),
            down: Math.min(slides.length, Math.max(...indexes) + 2),
            end: slides.length,
        }[where];
        write(() => moveSlides(doc, chosenSlides, to));
    };
    const toggleSkip = () => {
        const hide = !current?.hidden;
        write(() => slidesOf(doc).forEach((slide) => chosenSlides.includes(slide.get('id') as string) && slide.set('hidden', hide)));
    };
    const setTransition = (transition: Transition, all = false) =>
        write(() =>
            slidesOf(doc).forEach((slide) => (all || chosenSlides.includes(slide.get('id') as string)) && slide.set('transition', transition)),
        );
    const setBackground = (color: string | null, all: boolean) =>
        write(() => slidesOf(doc).forEach((slide) => (all || chosenSlides.includes(slide.get('id') as string)) && slide.set('background', color)));
    const setLayout = (layout: SlideJSON['layout']) =>
        write(() => slidesOf(doc).forEach((slide) => chosenSlides.includes(slide.get('id') as string) && applyLayout(doc, slide, layout)));

    const selectSlide = (id: string, how: 'only' | 'toggle' | 'range') => {
        setFocusArea('filmstrip');
        if (how === 'toggle') {
            setSelectedSlides((ids) =>
                ids.includes(id) ? ids.filter((other) => other !== id) : [...(ids.length ? ids : current ? [current.id] : []), id],
            );
        } else if (how === 'range' && current) {
            const [a, b] = [slides.findIndex((slide) => slide.id === current.id), slides.findIndex((slide) => slide.id === id)].sort((x, y) => x - y);
            setSelectedSlides(slides.slice(a, b + 1).map((slide) => slide.id));
            return;
        } else setSelectedSlides([id]);
        goTo(id);
    };

    // Things on the slide.
    const deleteSelected = () => {
        if (!slideMap || !selection.length) return;
        write(() => deleteElements(doc, slideMap, selection));
        setSelected([]);
        setEditing(null);
    };
    const duplicateSelected = () => {
        if (!slideMap || !selection.length) return;
        let ids: string[] = [];
        write(() => (ids = pasteElements(doc, slideMap, copyElements(doc, slideMap, selection), 20)));
        setSelected(ids);
    };
    const patchSelected = (change: Partial<SlideElement> | ((element: SlideElement) => Partial<SlideElement>)) =>
        slideMap && write(() => updateElements(slideMap, selection, change));
    const nudge = (dx: number, dy: number) => patchSelected((element) => ({ x: element.x + dx, y: element.y + dy }));
    const rotateSelected = (how: 'cw' | 'ccw' | 'flipX' | 'flipY') =>
        patchSelected((element) =>
            how === 'flipX'
                ? element.kind === 'line'
                    ? { x: element.x + element.w, w: -element.w }
                    : { flipX: !element.flipX }
                : how === 'flipY'
                  ? element.kind === 'line'
                      ? { y: element.y + element.h, h: -element.h }
                      : { flipY: !element.flipY }
                  : { rot: (((element.rot + (how === 'cw' ? 90 : -90)) % 360) + 360) % 360 },
        );
    const center = (axis: 'horizontal' | 'vertical') =>
        slideMap &&
        write(() =>
            selection.length === 1
                ? align(slideMap, selection, axis === 'horizontal' ? 'center' : 'middle')
                : updateElements(slideMap, selection, centerShift(axis)),
        );
    const centerShift = (axis: 'horizontal' | 'vertical') => {
        const boxes = selectedElements;
        const left = Math.min(...boxes.map((element) => Math.min(element.x, element.x + element.w)));
        const right = Math.max(...boxes.map((element) => Math.max(element.x, element.x + element.w)));
        const top = Math.min(...boxes.map((element) => Math.min(element.y, element.y + element.h)));
        const bottom = Math.max(...boxes.map((element) => Math.max(element.y, element.y + element.h)));
        const [dx, dy] = axis === 'horizontal' ? [SLIDE_W / 2 - (left + right) / 2, 0] : [0, SLIDE_H / 2 - (top + bottom) / 2];
        return (element: SlideElement) => ({ x: element.x + dx, y: element.y + dy });
    };

    // Images: uploaded to Drive next to the presentation, then placed on the slide.
    const insertImages = async (files: File[], at?: { x: number; y: number }) => {
        if (!canEdit || !slideMap) return;
        for (const file of files.filter((candidate) => IMAGE_TYPES.includes(candidate.type))) {
            try {
                const { id, upload_url, src } = await postJson<{ id: string; upload_url: string; src: string }>(
                    route('slides.images.store', presentation.id),
                    {
                        name: file.name,
                        size: file.size,
                        mime_type: file.type,
                    },
                );
                await putFile(upload_url, file, () => {});
                await postJson(route('drive.uploads.complete', id));
                const size = await imageSize(file);
                const scale = Math.min(1, 480 / size.width, 360 / size.height);
                const [w, h] = [Math.round(size.width * scale), Math.round(size.height * scale)];
                const element: SlideElement = {
                    id: newId('el'),
                    kind: 'image',
                    x: Math.round((at?.x ?? SLIDE_W / 2) - w / 2),
                    y: Math.round((at?.y ?? SLIDE_H / 2) - h / 2),
                    w,
                    h,
                    rot: 0,
                    z: 0,
                    src,
                    alt: file.name,
                };
                write(() => addElement(doc, slideMap, element));
                setSelected([element.id]);
            } catch (error) {
                setNotice(`Couldn't add ${file.name}: ${(error as Error).message}`);
            }
        }
    };

    // Copy and paste, within and between presentations.
    const copySelection = (): Clip | null => {
        if (focusArea === 'filmstrip' && !selection.length) {
            const chosen = slides.filter((slide) => chosenSlides.includes(slide.id));
            return chosen.length ? { slides: chosen } : null;
        }
        return slideMap && selection.length ? { elements: copyElements(doc, slideMap, selection) } : null;
    };
    const paste = (clip: Clip) => {
        if (!canEdit || !slideMap) return;
        if ('slides' in clip) {
            const copies = copySlides(clip.slides);
            write(() => insertSlides(doc, slides.indexOf(current!) + 1, copies));
            if (copies[0]) {
                goTo(copies[0].id);
                setSelectedSlides(copies.map((copy) => copy.id));
            }
            return;
        }
        // Pasting where the copies came from steps them aside, so they don't hide the originals.
        const overlap = clip.elements.some((element) => current?.elements.some((other) => other.x === element.x && other.y === element.y));
        let ids: string[] = [];
        write(() => (ids = pasteElements(doc, slideMap, clip.elements, overlap ? 20 : 0)));
        setSelected(ids);
        setFocusArea('canvas');
    };

    useEffect(() => {
        const onCopy = (event: ClipboardEvent, cut: boolean) => {
            if (typing(event.target) || editing || presenting) return;
            const clip = copySelection();
            if (!clip) return;
            event.preventDefault();
            clipboard.current = clip;
            event.clipboardData?.setData(CLIPBOARD_TYPE, JSON.stringify(clip));
            const text =
                'slides' in clip
                    ? presentationText({ type: 'presentation', theme: json.theme, slides: clip.slides })
                    : clip.elements
                          .map((element) => plainText(element.doc))
                          .filter(Boolean)
                          .join('\n');
            event.clipboardData?.setData('text/plain', text);
            if (cut && canEdit) {
                if ('slides' in clip) removeSlides();
                else deleteSelected();
            }
        };
        const copy = (event: ClipboardEvent) => onCopy(event, false);
        const cut = (event: ClipboardEvent) => onCopy(event, true);
        const onPaste = (event: ClipboardEvent) => {
            if (typing(event.target) || editing || presenting || !canEdit) return;
            const data = event.clipboardData;
            if (!data) return;
            const ours = data.getData(CLIPBOARD_TYPE);
            const files = [...data.files].filter((file) => IMAGE_TYPES.includes(file.type));
            event.preventDefault();
            if (ours) {
                try {
                    paste(JSON.parse(ours) as Clip);
                } catch {
                    // Not ours after all: ignore.
                }
            } else if (files.length) {
                void insertImages(files);
            } else if (data.getData('text/plain').trim() && slideMap) {
                const element: SlideElement = {
                    id: newId('el'),
                    kind: 'text',
                    x: 80,
                    y: 80,
                    w: 500,
                    h: 120,
                    rot: 0,
                    z: 0,
                    text: { size: 18, align: 'left', valign: 'top' },
                };
                write(() => addElement(doc, slideMap, element, textDoc(data.getData('text/plain').trim())));
                setSelected([element.id]);
            }
        };
        document.addEventListener('copy', copy);
        document.addEventListener('cut', cut);
        document.addEventListener('paste', onPaste);
        return () => {
            document.removeEventListener('copy', copy);
            document.removeEventListener('cut', cut);
            document.removeEventListener('paste', onPaste);
        };
    });

    // Text formatting: inside a box being typed in, or on whole boxes when they're selected.
    const editorState = useEditorState({
        editor: textEditor,
        selector: ({ editor }) =>
            editor
                ? {
                      bold: editor.isActive('bold'),
                      italic: editor.isActive('italic'),
                      underline: editor.isActive('underline'),
                      strike: editor.isActive('strike'),
                      bullet: editor.isActive('bulletList'),
                      ordered: editor.isActive('orderedList'),
                      style: editor.getAttributes('textStyle'),
                      highlight: (editor.getAttributes('highlight').color as string | undefined) ?? null,
                      align: (editor.getAttributes('paragraph').textAlign as string | undefined) ?? null,
                  }
                : null,
    });
    const textual = selectedElements.filter(hasText);
    const boxOf = (element: SlideElement): BoxText => ({
        size: 18,
        align: element.kind === 'shape' ? 'center' : 'left',
        valign: element.kind === 'shape' ? 'middle' : 'top',
        ...element.text,
    });
    const editingElement = editing ? elementById.get(editing) : undefined;
    const format: FormatState | null = (() => {
        const element = editingElement ?? textual[0];
        if (!element) return null;
        const box = boxOf(element);
        const defaults = textDefaults(theme, element);
        const font = box.font ?? defaults.font;
        const color = box.color ?? defaults.color;
        if (editingElement && editorState) {
            const size = parseFloat(String(editorState.style.fontSize ?? '')) || box.size;
            return {
                font: (editorState.style.fontFamily as string | undefined) ?? font,
                size,
                color: (editorState.style.color as string | undefined) ?? color,
                highlight: editorState.highlight,
                bold: editorState.bold,
                italic: editorState.italic,
                underline: editorState.underline,
                strike: editorState.strike,
                bullet: editorState.bullet,
                ordered: editorState.ordered,
                align: (editorState.align as BoxText['align'] | null) ?? box.align,
                valign: box.valign,
            };
        }
        const text = readText(doc, element.id);
        return {
            font,
            size: box.size,
            color,
            highlight: null,
            bold: allMarked(text, 'bold'),
            italic: allMarked(text, 'italic'),
            underline: allMarked(text, 'underline'),
            strike: allMarked(text, 'strike'),
            bullet: text?.content?.every((block) => block.type === 'bulletList') ?? false,
            ordered: text?.content?.every((block) => block.type === 'orderedList') ?? false,
            align: box.align,
            valign: box.valign,
        };
    })();

    const setBox = (ids: string[], change: Partial<BoxText>) =>
        slideMap && updateElements(slideMap, ids, (element) => ({ text: { ...boxOf(element), ...change } }));

    const applyFormat = (change: FormatChange) => {
        if (!canEdit || !slideMap) return;
        if (editingElement && textEditor) {
            const chain = textEditor.chain().focus();
            switch (change.kind) {
                case 'mark':
                    ({ bold: chain.toggleBold, italic: chain.toggleItalic, underline: chain.toggleUnderline, strike: chain.toggleStrike })
                        [change.mark]()
                        .run();
                    return;
                case 'font':
                    chain.setFontFamily(change.value).run();
                    return;
                case 'size':
                    chain.setFontSize(`${change.value}pt`).run();
                    return;
                case 'color':
                    (change.value ? chain.setColor(change.value) : chain.unsetColor()).run();
                    return;
                case 'highlight':
                    (change.value ? chain.setHighlight({ color: change.value }) : chain.unsetHighlight()).run();
                    return;
                case 'align':
                    chain.setTextAlign(change.value).run();
                    return;
                case 'valign':
                    write(() => setBox([editingElement.id], { valign: change.value }));
                    return;
                case 'list':
                    (change.value === 'bullet' ? chain.toggleBulletList() : chain.toggleOrderedList()).run();
                    return;
                case 'link':
                    setLinkOpen(true);
                    return;
                case 'clear':
                    chain.unsetAllMarks().unsetTextAlign().run();
                    return;
            }
        }
        const ids = textual.map((element) => element.id);
        if (!ids.length) return;
        write(() => {
            switch (change.kind) {
                case 'mark': {
                    const on = !allMarked(readText(doc, ids[0]), MARKS[change.mark]);
                    ids.forEach((id) => changeText(doc, id, (text) => setMarkAll(text, MARKS[change.mark], on)));
                    break;
                }
                case 'font':
                    setBox(ids, { font: change.value });
                    ids.forEach((id) => changeText(doc, id, (text) => clearStyleAll(text, 'fontFamily')));
                    break;
                case 'size':
                    setBox(ids, { size: change.value });
                    ids.forEach((id) => changeText(doc, id, (text) => clearStyleAll(text, 'fontSize')));
                    break;
                case 'color':
                    setBox(ids, { color: change.value });
                    ids.forEach((id) => changeText(doc, id, (text) => clearStyleAll(text, 'color')));
                    break;
                case 'highlight':
                    ids.forEach((id) =>
                        changeText(doc, id, (text) =>
                            setMarkAll(text, 'highlight', change.value !== null, change.value ? { color: change.value } : undefined),
                        ),
                    );
                    break;
                case 'align':
                    setBox(ids, { align: change.value });
                    ids.forEach((id) => changeText(doc, id, clearAlignAll));
                    break;
                case 'valign':
                    setBox(ids, { valign: change.value });
                    break;
                case 'list':
                    ids.forEach((id) => changeText(doc, id, (text) => toggleListAll(text, change.value === 'bullet' ? 'bulletList' : 'orderedList')));
                    break;
                case 'clear':
                    setBox(ids, { font: null, color: null });
                    ids.forEach((id) => changeText(doc, id, clearAll));
                    break;
                case 'link':
                    break;
            }
        });
        if (change.kind === 'link' && ids.length === 1) setEditing(ids[0]);
    };

    // Comments on slides, and on things on them.
    const comments = useComments<SlideAnchor>('slides', presentation.id, canComment, provider);
    const [drafting, setDrafting] = useState<SlideAnchor | null>(null);
    const [activeThread, setActiveThread] = useState<string | null>(null);
    const commentNames = useMemo(
        () => [...comments.mentionable.map((person) => person.name), auth.user.name],
        [comments.mentionable, auth.user.name],
    );
    const describe = (anchor: SlideAnchor): string | null => {
        const index = slides.findIndex((slide) => slide.id === anchor.slide);
        if (index < 0) return null;
        const element = anchor.element ? slides[index].elements.find((candidate) => candidate.id === anchor.element) : undefined;
        const what = element
            ? plainText(element.doc).slice(0, 60) || { text: 'Text box', shape: 'Shape', image: 'Image', line: 'Line' }[element.kind]
            : null;
        return what ? `Slide ${index + 1} · ${what}` : `Slide ${index + 1}`;
    };
    const threads = comments.threads.map((thread) => ({ ...thread, where: describe(thread.anchor) }));
    const openThreads = threads.filter((thread) => !thread.resolved);
    const commentsPerSlide = new Map<string, number>();
    openThreads.forEach((thread) => commentsPerSlide.set(thread.anchor.slide, (commentsPerSlide.get(thread.anchor.slide) ?? 0) + 1));
    const commented = new Map<string, number>();
    openThreads
        .filter((thread) => thread.anchor.slide === current?.id && thread.anchor.element)
        .forEach((thread) => commented.set(thread.anchor.element!, (commented.get(thread.anchor.element!) ?? 0) + 1));
    const startComment = () => {
        if (!canComment || !current) return;
        setDrafting({ slide: current.id, element: selection[0] ?? null });
        setPanel('comments');
    };
    const submitComment = async (draft: Draft) => {
        if (!drafting) return false;
        const ok = await comments.start(draft, drafting);
        if (ok) setDrafting(null);
        return ok;
    };
    const openThread = (anchor: SlideAnchor, id: string | null) => {
        if (slides.some((slide) => slide.id === anchor.slide)) {
            goTo(anchor.slide);
            setSelected(anchor.element ? [anchor.element] : []);
        }
        setActiveThread(id);
        setPanel('comments');
    };

    const restoreVersion = (content: PresentationJSON) => {
        write(() => {
            slidesOf(doc).delete(0, slidesOf(doc).length);
            [...textsOf(doc).keys()].forEach((key) => textsOf(doc).delete(key));
            metaOf(doc).set('theme', content.theme);
            insertSlides(doc, 0, content.slides);
        });
        setSelected([]);
        setEditing(null);
        setCurrentId(content.slides[0]?.id ?? '');
    };

    const rename = () => {
        const trimmed = name.trim();
        if (!trimmed) return setName(presentation.name);
        if (trimmed !== presentation.name)
            router.patch(route('drive.items.update', presentation.id), { name: trimmed }, { preserveScroll: true, preserveState: true });
    };

    const present = (presenter: boolean, fromStart = false) => {
        setEditing(null);
        setPresenting({ start: fromStart ? (slides[0]?.id ?? '') : (current?.id ?? ''), presenter });
    };

    const exportAs = async (format: 'pdf' | 'pptx' | 'txt') => {
        const content = toJSON(doc);
        if (format === 'txt') return download(`${name}.txt`, 'text/plain', presentationText(content));
        if (format === 'pdf') return printPresentation(content, name);
        setNotice('Preparing your PowerPoint file…');
        try {
            await downloadPptx(content, name);
            setNotice(null);
        } catch (error) {
            setNotice(`Couldn't create the PowerPoint file: ${(error as Error).message}`);
        }
    };

    // Keyboard shortcuts.
    useEffect(() => {
        const keydown = (event: KeyboardEvent) => {
            if (presenting || historyOpen || document.querySelector('[role="dialog"]:not([aria-label="Slideshow"])')) return;
            const mod = event.metaKey || event.ctrlKey;
            const key = event.key.toLowerCase();
            const inText = typing(event.target);
            if (mod && key === 'enter') {
                event.preventDefault();
                return present(false, event.shiftKey);
            }
            if (mod && key === 'p') {
                event.preventDefault();
                return void exportAs('pdf');
            }
            if (mod && event.altKey && key === 'm') {
                event.preventDefault();
                return startComment();
            }
            if (mod && event.altKey && event.shiftKey && key === 'h' && canEdit) {
                event.preventDefault();
                return setHistoryOpen(true);
            }
            if (mod && event.shiftKey && !event.altKey && key === 'h') {
                event.preventDefault();
                return setFindOpen(true);
            }
            if (inText) return;
            if (mod && !event.altKey && (key === 'z' || key === 'y')) {
                event.preventDefault();
                if (!canEdit) return;
                if (key === 'y' || event.shiftKey) undoManager.redo();
                else undoManager.undo();
                return;
            }
            if (mod && key === 'm' && canEdit) {
                event.preventDefault();
                return newSlide();
            }
            if (mod && key === 'a') {
                event.preventDefault();
                if (focusArea === 'filmstrip') return setSelectedSlides(slides.map((slide) => slide.id));
                return setSelected(current?.elements.map((element) => element.id) ?? []);
            }
            if (mod && key === 'd' && canEdit) {
                event.preventDefault();
                return selection.length ? duplicateSelected() : duplicateSlide();
            }
            if (mod && event.altKey && key === '1') {
                event.preventDefault();
                return setGrid((value) => !value);
            }
            if (mod && ['b', 'i', 'u'].includes(key) && textual.length) {
                event.preventDefault();
                return applyFormat({ kind: 'mark', mark: ({ b: 'bold', i: 'italic', u: 'underline' } as const)[key as 'b' | 'i' | 'u'] });
            }
            if (mod && (key === 'arrowup' || key === 'arrowdown') && canEdit) {
                event.preventDefault();
                if (selection.length && slideMap)
                    return write(() =>
                        arrange(
                            slideMap,
                            selection,
                            key === 'arrowup' ? (event.shiftKey ? 'front' : 'forward') : event.shiftKey ? 'back' : 'backward',
                        ),
                    );
                return moveSlide(key === 'arrowup' ? (event.shiftKey ? 'start' : 'up') : event.shiftKey ? 'end' : 'down');
            }
            if (key === 'escape') {
                if (tool) return setTool(null);
                return setSelected([]);
            }
            if ((key === 'delete' || key === 'backspace') && canEdit) {
                event.preventDefault();
                if (selection.length) return deleteSelected();
                if (focusArea === 'filmstrip') return removeSlides();
                return;
            }
            if (key === 'enter' && selection.length === 1 && hasText(selectedElements[0]) && canEdit) {
                event.preventDefault();
                return setEditing(selection[0]);
            }
            if (key.startsWith('arrow')) {
                event.preventDefault();
                const step = event.shiftKey ? 10 : 1;
                if (selection.length && canEdit) {
                    return nudge(
                        key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0,
                        key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0,
                    );
                }
                const next = slides[currentIndex + (key === 'arrowup' || key === 'arrowleft' ? -1 : 1)];
                if (next) selectSlide(next.id, 'only');
                return;
            }
            if (key === 'pagedown' || key === 'pageup') {
                const next = slides[currentIndex + (key === 'pageup' ? -1 : 1)];
                if (next) selectSlide(next.id, 'only');
            }
        };
        window.addEventListener('keydown', keydown);
        return () => window.removeEventListener('keydown', keydown);
    });

    const menuActions: SlideMenuActions = {
        readOnly: !canEdit,
        canManage: presentation.role === 'owner',
        hasSelection: selection.length > 0,
        textual: format !== null,
        slideHidden: current?.hidden ?? false,
        notesShown,
        gridShown: grid,
        onNew: () => router.post(route('slides.store')),
        onCopy: () => router.post(route('slides.copy', presentation.id)),
        onRename: () => title.current?.select(),
        onTrash: () => router.delete(route('drive.items.destroy', presentation.id), { onSuccess: () => router.visit(route('slides.index')) }),
        onShare: () => setSharing(true),
        onNameVersion: () => setNameVersionOpen(true),
        onVersionHistory: () => setHistoryOpen(true),
        onDownload: (format) => void exportAs(format),
        onPrint: () => void exportAs('pdf'),
        onUndo: () => undoManager.undo(),
        onRedo: () => undoManager.redo(),
        onCut: () => {
            const clip = copySelection();
            if (clip) clipboard.current = clip;
            deleteSelected();
        },
        onCopyElements: () => {
            const clip = copySelection();
            if (clip) clipboard.current = clip;
        },
        onPaste: () => clipboard.current && paste(clipboard.current),
        onDuplicate: duplicateSelected,
        onDelete: deleteSelected,
        onSelectAll: () => setSelected(current?.elements.map((element) => element.id) ?? []),
        onSlideshow: (presenter) => present(presenter),
        onToggleNotes: () => setNotesShown((value) => !value),
        onToggleGrid: () => setGrid((value) => !value),
        onImage: () => imageInput.current?.click(),
        onTool: setTool,
        onComment: startComment,
        onNewSlide: newSlide,
        onDuplicateSlide: duplicateSlide,
        onDeleteSlide: removeSlides,
        onSkipSlide: toggleSkip,
        onMoveSlide: moveSlide,
        onBackground: () => setBackgroundOpen(true),
        onLayout: setLayout,
        onTransition: (transition) => setTransition(transition),
        onTheme: () => setPanel('themes'),
        onFindReplace: () => setFindOpen(true),
        onSlideNumbers: () => setNumbersOpen(true),
        onFormat: applyFormat,
        onOrder: (how) => slideMap && write(() => arrange(slideMap, selection, how)),
        onAlign: (how) => slideMap && write(() => align(slideMap, selection, how)),
        onDistribute: (axis) => slideMap && write(() => distribute(slideMap, selection, axis)),
        onCenter: center,
        onRotate: rotateSelected,
    };

    const openMenu = (event: ReactMouseEvent, area: 'canvas' | 'filmstrip') => {
        event.preventDefault();
        setFocusArea(area);
        setMenu({ x: event.clientX, y: event.clientY, area });
    };

    const notesFragment = current ? textsOf(doc).get(`notes:${current.id}`) : undefined;
    useEffect(() => {
        // Slides from before notes existed get an empty fragment to type into.
        if (current && !notesFragment && canEdit && (!provider || provider.isSynced))
            write(() => textsOf(doc).set(`notes:${current.id}`, new Y.XmlFragment()));
    }, [current?.id, notesFragment, canEdit, provider, syncState]); // eslint-disable-line react-hooks/exhaustive-deps

    if (presenting) {
        return (
            <>
                <Head title={`${name} – Slideshow`} />
                <Slideshow
                    slides={slides}
                    theme={theme}
                    numberOf={numberOf}
                    start={presenting.start}
                    presenter={presenting.presenter}
                    title={name}
                    onExit={(at) => {
                        setPresenting(null);
                        if (slides.some((slide) => slide.id === at)) setCurrentId(at);
                    }}
                />
            </>
        );
    }

    return (
        <TooltipProvider delayDuration={500}>
            <Head title={name || 'Untitled presentation'} />
            <div className="bg-shell flex h-svh flex-col">
                <header className="flex shrink-0 items-start gap-2 px-3 pt-2">
                    <Link href={route('slides.index')} aria-label="Slides home" className="mt-1 shrink-0">
                        <AppIcon app={appByKey('slides')} className="size-10 rounded-xl" />
                    </Link>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                            <input
                                ref={title}
                                aria-label="Rename"
                                value={name}
                                readOnly={!canEdit}
                                onChange={(event) => setName(event.target.value)}
                                onBlur={rename}
                                onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                                size={Math.max(8, name.length + 1)}
                                className="hover:border-foreground/30 focus:border-primary max-w-[60vw] truncate rounded border border-transparent bg-transparent px-1.5 py-0.5 text-lg outline-none"
                            />
                            {/* Stars are your own, on anything you can open. */}
                            <ToolButton
                                label={presentation.starred ? 'Remove from starred' : 'Star'}
                                onClick={() =>
                                    router.patch(
                                        route('drive.items.update', presentation.id),
                                        { starred: !presentation.starred },
                                        { preserveState: true, preserveScroll: true },
                                    )
                                }
                            >
                                <Star className={cn('size-[18px]', presentation.starred && 'fill-amber-400 text-amber-400')} />
                            </ToolButton>
                            {canEdit ? (
                                <span
                                    className={cn(
                                        'text-muted-foreground ml-1 flex items-center gap-1.5 text-xs',
                                        (saveState === 'offline' || saveState === 'conflict') && 'text-red-600',
                                    )}
                                    role="status"
                                >
                                    <status.icon className="size-4" />
                                    <span className="hidden sm:inline">{status.label}</span>
                                </span>
                            ) : (
                                <span className="bg-muted text-muted-foreground ml-1 flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs">
                                    <Eye className="size-3.5" /> View only · owned by {presentation.owner_name}
                                </span>
                            )}
                        </div>
                        <SlideMenubar actions={menuActions} />
                    </div>
                    <div className="flex shrink-0 items-center gap-2 pt-1">
                        <Presence people={people} />
                        {canComment && (
                            <Button
                                variant="ghost"
                                size="icon"
                                className="relative size-10 rounded-full"
                                aria-label="Comments"
                                aria-pressed={panel === 'comments'}
                                title="Comments"
                                onClick={() => setPanel((open) => (open === 'comments' ? null : 'comments'))}
                            >
                                <MessageSquareText className="size-5" />
                                {openThreads.length > 0 && (
                                    <span className="bg-primary text-primary-foreground absolute top-1 right-1 min-w-4 rounded-full px-1 text-[10px] leading-4">
                                        {openThreads.length}
                                    </span>
                                )}
                            </Button>
                        )}
                        <div className="flex">
                            <Button variant="outline" className="h-10 rounded-l-full rounded-r-none pr-3 pl-4" onClick={() => present(false)}>
                                <MonitorPlay className="size-4" /> Slideshow
                            </Button>
                            <DropdownMenu modal={false}>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        variant="outline"
                                        className="h-10 rounded-l-none rounded-r-full border-l-0 px-2"
                                        aria-label="Slideshow options"
                                    >
                                        <ChevronDown className="size-4" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuItem onSelect={() => present(true)}>Presenter view</DropdownMenuItem>
                                    <DropdownMenuItem onSelect={() => present(false, true)}>
                                        Present from beginning <DropdownMenuShortcut>⌘⇧↵</DropdownMenuShortcut>
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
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

                <div className="shrink-0 px-3 py-2">
                    <SlideToolbar
                        readOnly={!canEdit}
                        tool={tool}
                        onTool={setTool}
                        onUndo={() => undoManager.undo()}
                        onRedo={() => undoManager.redo()}
                        zoom={zoom}
                        onZoom={setZoom}
                        onNewSlide={newSlide}
                        onImage={() => imageInput.current?.click()}
                        selection={selectedElements}
                        editingText={!!editingElement}
                        format={format}
                        onFormat={applyFormat}
                        onElements={(change) => patchSelected(change)}
                        onBackground={() => setBackgroundOpen(true)}
                        onLayout={setLayout}
                        onTheme={() => setPanel('themes')}
                        onTransition={() => setPanel('transition')}
                        onComment={startComment}
                    />
                </div>

                {notice && (
                    <div className="mx-3 mb-2 flex items-center gap-3 rounded-lg bg-amber-100 px-4 py-2 text-sm text-amber-900" role="alert">
                        {notice}
                        <button className="ml-auto font-medium underline" onClick={() => setNotice(null)}>
                            Dismiss
                        </button>
                    </div>
                )}

                <div className="flex min-h-0 flex-1">
                    <div onPointerDown={() => setFocusArea('filmstrip')} className="flex min-h-0">
                        <Filmstrip
                            slides={slides}
                            theme={theme}
                            numberOf={numberOf}
                            current={current?.id ?? ''}
                            selected={slideSelection.length ? slideSelection : current ? [current.id] : []}
                            readOnly={!canEdit}
                            presence={presence}
                            comments={commentsPerSlide}
                            onSelect={selectSlide}
                            onMove={(ids, to) => write(() => moveSlides(doc, ids, to))}
                            onContextMenu={(event, id) => {
                                if (!chosenSlides.includes(id)) selectSlide(id, 'only');
                                openMenu(event, 'filmstrip');
                            }}
                        />
                    </div>
                    <main
                        className="bg-muted/40 flex min-h-0 min-w-0 flex-1 flex-col rounded-tl-xl border-t border-l"
                        onPointerDown={() => setFocusArea('canvas')}
                    >
                        {grid ? (
                            <ol
                                className="grid flex-1 grid-cols-[repeat(auto-fill,minmax(220px,1fr))] content-start gap-5 overflow-y-auto p-6"
                                aria-label="Grid view"
                            >
                                {slides.map((slide, index) => (
                                    <li key={slide.id}>
                                        <button
                                            type="button"
                                            className={cn(
                                                'block rounded-md border-2',
                                                slide.id === current?.id ? 'border-primary' : 'border-transparent',
                                            )}
                                            onClick={() => selectSlide(slide.id, 'only')}
                                            onDoubleClick={() => setGrid(false)}
                                        >
                                            <SlideView slide={slide} theme={theme} width={220} className={cn(slide.hidden && 'opacity-40')} />
                                        </button>
                                        <span className="text-muted-foreground text-xs">{index + 1}</span>
                                    </li>
                                ))}
                            </ol>
                        ) : (
                            current &&
                            slideMap && (
                                <div
                                    className="flex min-h-0 flex-1 flex-col"
                                    onDragOver={(event) => canEdit && event.dataTransfer.types.includes('Files') && event.preventDefault()}
                                    onDrop={(event) => {
                                        const files = [...event.dataTransfer.files];
                                        if (!files.length || !canEdit) return;
                                        event.preventDefault();
                                        const canvas = (event.currentTarget as HTMLElement)
                                            .querySelector('[data-testid="slide-canvas"]')
                                            ?.getBoundingClientRect();
                                        const at = canvas
                                            ? {
                                                  x: ((event.clientX - canvas.left) / canvas.width) * SLIDE_W,
                                                  y: ((event.clientY - canvas.top) / canvas.height) * SLIDE_H,
                                              }
                                            : undefined;
                                        void insertImages(files, at);
                                    }}
                                >
                                    <SlideCanvas
                                        key={current.id}
                                        doc={doc}
                                        slide={slideMap}
                                        json={current}
                                        number={numberOf(current.id)}
                                        theme={theme}
                                        readOnly={!canEdit}
                                        zoom={zoom}
                                        selected={selection}
                                        onSelect={(ids) => {
                                            setSelected(ids);
                                            setFocusArea('canvas');
                                        }}
                                        editing={editing}
                                        onEdit={setEditing}
                                        tool={tool}
                                        onToolDone={() => setTool(null)}
                                        write={write}
                                        others={others}
                                        provider={provider}
                                        user={me}
                                        onEditor={setTextEditor}
                                        onContextMenu={(event) => openMenu(event, 'canvas')}
                                        commented={commented}
                                        onOpenComments={(element) =>
                                            openThread(
                                                { slide: current.id, element },
                                                openThreads.find((thread) => thread.anchor.element === element)?.id ?? null,
                                            )
                                        }
                                    />
                                    {notesShown ? (
                                        <section
                                            className="bg-background h-32 shrink-0 overflow-y-auto border-t px-6 py-3 text-sm"
                                            aria-label="Speaker notes"
                                        >
                                            {notesFragment ? (
                                                <div className="relative">
                                                    {!current.notes && !canEdit && <p className="text-muted-foreground">No speaker notes.</p>}
                                                    {!current.notes && canEdit && (
                                                        <p className="text-muted-foreground pointer-events-none absolute">
                                                            Click to add speaker notes
                                                        </p>
                                                    )}
                                                    <TextEditor
                                                        key={current.id}
                                                        fragment={notesFragment}
                                                        provider={provider}
                                                        user={me}
                                                        editable={canEdit}
                                                        autofocus={false}
                                                        className="min-h-20"
                                                    />
                                                </div>
                                            ) : (
                                                <p className="text-muted-foreground">No speaker notes.</p>
                                            )}
                                        </section>
                                    ) : (
                                        <button
                                            type="button"
                                            className="text-muted-foreground hover:text-foreground flex shrink-0 items-center gap-1 border-t px-4 py-1 text-xs"
                                            onClick={() => setNotesShown(true)}
                                        >
                                            <StickyNote className="size-3.5" /> Show speaker notes
                                        </button>
                                    )}
                                </div>
                            )
                        )}
                    </main>
                    {panel === 'themes' && (
                        <ThemePanel
                            current={json.theme}
                            readOnly={!canEdit}
                            onPick={(key) => write(() => metaOf(doc).set('theme', key))}
                            onClose={() => setPanel(null)}
                        />
                    )}
                    {panel === 'transition' && current && (
                        <TransitionPanel key={current.id} value={current.transition} onPick={setTransition} onClose={() => setPanel(null)} />
                    )}
                    {panel === 'comments' && canComment && (
                        <SlideComments
                            threads={threads}
                            active={activeThread}
                            error={comments.error}
                            me={me}
                            people={comments.mentionable}
                            names={commentNames}
                            canDeleteAny={comments.canDeleteAny}
                            actions={comments}
                            drafting={drafting ? describe(drafting) : null}
                            onSubmitDraft={submitComment}
                            onCancelDraft={() => setDrafting(null)}
                            onOpen={(thread) => openThread(thread.anchor, thread.id)}
                            onClose={() => {
                                setPanel(null);
                                setDrafting(null);
                            }}
                        />
                    )}
                </div>
            </div>

            <input
                ref={imageInput}
                type="file"
                accept={IMAGE_TYPES.join(',')}
                multiple
                hidden
                onChange={(event) => {
                    void insertImages([...(event.target.files ?? [])]);
                    event.target.value = '';
                }}
            />
            {menu && (
                <DropdownMenu open onOpenChange={(open) => !open && setMenu(null)} modal={false}>
                    <DropdownMenuTrigger asChild>
                        <span className="fixed size-0" style={{ left: menu.x, top: menu.y }} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="min-w-56">
                        {menu.area === 'canvas' && selection.length > 0 ? (
                            <>
                                <DropdownMenuItem disabled={!canEdit} onSelect={menuActions.onCut}>
                                    Cut <DropdownMenuShortcut>⌘X</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={menuActions.onCopyElements}>
                                    Copy <DropdownMenuShortcut>⌘C</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canEdit || !clipboard.current} onSelect={menuActions.onPaste}>
                                    Paste <DropdownMenuShortcut>⌘V</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canEdit} onSelect={duplicateSelected}>
                                    Duplicate <DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canEdit} onSelect={deleteSelected}>
                                    Delete
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem disabled={!canEdit} onSelect={() => menuActions.onOrder('front')}>
                                    Bring to front
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canEdit} onSelect={() => menuActions.onOrder('back')}>
                                    Send to back
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem disabled={!canComment} onSelect={startComment}>
                                    Comment <DropdownMenuShortcut>⌘⌥M</DropdownMenuShortcut>
                                </DropdownMenuItem>
                            </>
                        ) : menu.area === 'canvas' ? (
                            <>
                                <DropdownMenuItem disabled={!canEdit || !clipboard.current} onSelect={menuActions.onPaste}>
                                    Paste <DropdownMenuShortcut>⌘V</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem disabled={!canEdit} onSelect={() => setBackgroundOpen(true)}>
                                    Change background
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canEdit} onSelect={() => setPanel('themes')}>
                                    Change theme
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canEdit} onSelect={() => setPanel('transition')}>
                                    Transition
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canComment} onSelect={startComment}>
                                    Comment
                                </DropdownMenuItem>
                            </>
                        ) : (
                            <>
                                <DropdownMenuItem disabled={!canEdit} onSelect={() => newSlide()}>
                                    New slide <DropdownMenuShortcut>⌘M</DropdownMenuShortcut>
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canEdit} onSelect={duplicateSlide}>
                                    Duplicate slide
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canEdit} onSelect={removeSlides}>
                                    Delete slide
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canEdit} onSelect={toggleSkip}>
                                    {current?.hidden ? 'Unskip slide' : 'Skip slide'}
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem disabled={!canEdit} onSelect={() => moveSlide('up')}>
                                    Move slide up
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canEdit} onSelect={() => moveSlide('down')}>
                                    Move slide down
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem disabled={!canEdit} onSelect={() => setBackgroundOpen(true)}>
                                    Change background
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canEdit} onSelect={() => setPanel('transition')}>
                                    Change transition
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canComment} onSelect={startComment}>
                                    Comment
                                </DropdownMenuItem>
                            </>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            <ShareDialog item={sharing ? { id: presentation.id, name } : null} onClose={() => setSharing(false)} />
            <FindReplaceDialog
                doc={doc}
                revision={revision}
                open={findOpen}
                readOnly={!canEdit}
                write={write}
                onShow={(slideId) => setCurrentId(slideId)}
                onClose={() => setFindOpen(false)}
            />
            <SlideNumbersDialog
                open={numbersOpen}
                numbers={numbersOf(doc)}
                onSave={(numbers) => write(() => metaOf(doc).set('slideNumbers', numbers))}
                onClose={() => setNumbersOpen(false)}
            />
            {backgroundOpen && (
                <BackgroundDialog
                    open
                    value={current?.background ?? null}
                    theme={theme}
                    onPick={(color, all) => {
                        setBackground(color, all);
                        setBackgroundOpen(false);
                    }}
                    onClose={() => setBackgroundOpen(false)}
                />
            )}
            {textEditor && <LinkDialog editor={textEditor} open={linkOpen} onClose={() => setLinkOpen(false)} />}
            {historyOpen && (
                <VersionHistory<PresentationJSON>
                    app="slides"
                    documentId={presentation.id}
                    noun="presentation"
                    currentContent={() => toJSON(doc)}
                    applyContent={restoreVersion}
                    renderPreview={(content, previous) => <SlidesVersionPreview content={content} previous={previous} />}
                    layout="fill"
                    onClose={() => setHistoryOpen(false)}
                    onRestored={(label) => {
                        setHistoryOpen(false);
                        setNotice(`Restored the version from ${label}.`);
                    }}
                />
            )}
            <NameVersionDialog
                app="slides"
                open={nameVersionOpen}
                documentId={presentation.id}
                currentContent={() => toJSON(doc)}
                onClose={() => setNameVersionOpen(false)}
            />
        </TooltipProvider>
    );
}
