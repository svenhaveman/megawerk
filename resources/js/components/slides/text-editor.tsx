import { textBoxStyle } from '@/components/slides/slide-view';
import { type SlideElement } from '@/lib/slides/model';
import { createTextExtensions } from '@/lib/slides/text';
import { type Theme } from '@/lib/slides/themes';
import { type HocuspocusProvider } from '@hocuspocus/provider';
import { type Editor } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret';
import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect } from 'react';
import type * as Y from 'yjs';

interface Props {
    fragment: Y.XmlFragment;
    /** For a box on a slide: where the text sits and how it looks. Speaker notes have none. */
    element?: SlideElement;
    theme?: Theme;
    provider: HocuspocusProvider | null;
    user: { id: number; name: string; color: string };
    editable?: boolean;
    autofocus?: boolean;
    className?: string;
    placeholder?: string;
    onEditor?: (editor: Editor | null) => void;
    onDone?: () => void;
}

/** Typing in a text box, shape or the speaker notes, merged live with everyone else's typing. */
export function TextEditor({ fragment, element, theme, provider, user, editable = true, autofocus = true, className, onEditor, onDone }: Props) {
    const editor = useEditor(
        {
            extensions: [
                ...createTextExtensions({ collaborative: true }),
                Collaboration.configure({ fragment }),
                ...(provider ? [CollaborationCaret.configure({ provider, user })] : []),
            ],
            editable,
            autofocus: autofocus ? 'end' : false,
            immediatelyRender: true,
            editorProps: {
                attributes: { class: `slide-text ${className ?? ''}`, spellcheck: 'true' },
                handleKeyDown: (_view, event) => {
                    if (event.key === 'Escape') {
                        onDone?.();
                        return true;
                    }
                    return false;
                },
            },
        },
        [fragment],
    );

    useEffect(() => {
        editor?.setEditable(editable);
    }, [editor, editable]);

    // Take the keyboard once the box is on screen (the click that opened it may have moved focus after the editor's own attempt).
    useEffect(() => {
        if (!editor || !autofocus) return;
        const focus = () => {
            if (editor.isDestroyed || editor.view.dom.contains(document.activeElement)) return;
            editor.view.dom.focus();
            editor.commands.focus('end');
        };
        // Once now, and again after the shared text has filled the box.
        const timers = [window.setTimeout(focus, 0), window.setTimeout(focus, 60)];
        return () => timers.forEach((timer) => window.clearTimeout(timer));
    }, [editor, autofocus]);

    useEffect(() => {
        onEditor?.(editor);
        return () => onEditor?.(null);
    }, [editor]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!element || !theme) return <EditorContent editor={editor} />;

    return (
        <div
            style={{ ...textBoxStyle(element, theme), userSelect: 'text' }}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
        >
            <EditorContent editor={editor} />
        </div>
    );
}
