import { VersionChanges } from '@/lib/docs/diff';
import { createExtensions } from '@/lib/docs/editor';
import { getSchema, type JSONContent } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';

const schema = getSchema(createExtensions());

/** Read-only page showing one version of a document, optionally with changes since the version before it. */
export function DocVersionPreview({ content, previous }: { content: JSONContent; previous: JSONContent | null }) {
    const editor = useEditor(
        {
            extensions: [...createExtensions(), VersionChanges.configure({ previous: previous ? schema.nodeFromJSON(previous) : null })],
            content,
            editable: false,
            editorProps: { attributes: { class: 'doc-content', 'aria-label': 'Version preview' } },
        },
        [content, previous],
    );

    return (
        <div className="doc-page cursor-default">
            <EditorContent editor={editor} />
        </div>
    );
}
