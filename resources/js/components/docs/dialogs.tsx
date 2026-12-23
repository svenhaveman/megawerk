import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { anchorsOf } from '@/lib/docs/anchors';
import { type Editor } from '@tiptap/react';
import { FormEvent, useEffect, useState } from 'react';

interface DialogProps {
    editor: Editor;
    open: boolean;
    onClose: () => void;
}

/** Only web links, or a heading or bookmark in this document; never javascript: or data: URLs. */
const safeUrl = (value: string) => {
    const url = value.trim();
    if (!url) return null;
    if (/^#[\w-]+$/.test(url)) return url;
    const withProtocol = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
    return /^(https?|mailto):/i.test(withProtocol) ? withProtocol : null;
};

export function LinkDialog({ editor, open, onClose }: DialogProps) {
    const [text, setText] = useState('');
    const [href, setHref] = useState('');
    const anchors = open ? anchorsOf(editor) : [];

    useEffect(() => {
        if (!open) return;
        const { from, to } = editor.state.selection;
        setText(editor.state.doc.textBetween(from, to));
        setHref(editor.getAttributes('link').href ?? '');
    }, [open, editor]);

    const apply = (event: FormEvent) => {
        event.preventDefault();
        const url = safeUrl(href);
        const chain = editor.chain().focus().extendMarkRange('link');
        if (!url) {
            chain.unsetLink().run();
        } else if (editor.state.selection.empty || text !== editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)) {
            chain.insertContent({ type: 'text', text: text || url, marks: [{ type: 'link', attrs: { href: url } }] }).run();
        } else {
            chain.setLink({ href: url }).run();
        }
        onClose();
    };

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
                <form onSubmit={apply} className="grid gap-4">
                    <DialogHeader>
                        <DialogTitle>Insert link</DialogTitle>
                    </DialogHeader>
                    <div className="grid gap-2">
                        <Label htmlFor="link-text">Text</Label>
                        <Input id="link-text" value={text} onChange={(event) => setText(event.target.value)} />
                    </div>
                    <div className="grid gap-2">
                        <Label htmlFor="link-url">Link</Label>
                        <Input id="link-url" autoFocus placeholder="https://" value={href} onChange={(event) => setHref(event.target.value)} />
                    </div>
                    {anchors.length > 0 && (
                        <div className="grid gap-1">
                            <p className="text-muted-foreground text-xs font-medium">Headings and bookmarks</p>
                            <ul className="max-h-40 overflow-y-auto rounded-md border p-1" aria-label="Headings and bookmarks">
                                {anchors.map((anchor) => (
                                    <li key={anchor.id}>
                                        <button
                                            type="button"
                                            className={`hover:bg-muted w-full truncate rounded px-2 py-1 text-left text-sm ${href === `#${anchor.id}` ? 'bg-muted font-medium' : ''}`}
                                            style={{ paddingLeft: `${0.5 + Math.max(0, anchor.level - 1) * 0.75}rem` }}
                                            onClick={() => {
                                                setHref(`#${anchor.id}`);
                                                if (!text.trim()) setText(anchor.kind === 'heading' ? anchor.label : 'Bookmark');
                                            }}
                                        >
                                            {anchor.label}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                    <DialogFooter>
                        {editor.isActive('link') && (
                            <Button
                                type="button"
                                variant="ghost"
                                className="mr-auto"
                                onClick={() => (editor.chain().focus().extendMarkRange('link').unsetLink().run(), onClose())}
                            >
                                Remove link
                            </Button>
                        )}
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button>Apply</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

export function ImageUrlDialog({ editor, open, onClose }: DialogProps) {
    const [url, setUrl] = useState('');

    const insert = (event: FormEvent) => {
        event.preventDefault();
        const src = safeUrl(url);
        if (src?.startsWith('http')) editor.chain().focus().setImage({ src }).run();
        setUrl('');
        onClose();
    };

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-md">
                <form onSubmit={insert} className="grid gap-4">
                    <DialogHeader>
                        <DialogTitle>Insert image by URL</DialogTitle>
                        <DialogDescription>Only use images you have the right to use.</DialogDescription>
                    </DialogHeader>
                    <Input autoFocus placeholder="https://…/image.png" value={url} onChange={(event) => setUrl(event.target.value)} />
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button disabled={!safeUrl(url)}>Insert image</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

export function WordCountDialog({ editor, open, onClose }: DialogProps) {
    if (!open) return null;

    const text = editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n', ' ');
    const selection = editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, '\n', ' ');
    const count = (value: string) => ({
        words: value.trim() ? value.trim().split(/\s+/).length : 0,
        characters: value.replace(/\n/g, '').length,
        withoutSpaces: value.replace(/\s/g, '').length,
    });
    const all = count(text);
    const selected = selection ? count(selection) : null;

    const rows: [string, keyof typeof all][] = [
        ['Words', 'words'],
        ['Characters', 'characters'],
        ['Characters excluding spaces', 'withoutSpaces'],
    ];

    return (
        <Dialog open onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-sm" aria-describedby={undefined}>
                <DialogHeader>
                    <DialogTitle>Word count</DialogTitle>
                </DialogHeader>
                <table className="w-full text-sm">
                    <tbody>
                        {rows.map(([label, key]) => (
                            <tr key={key} className="border-b last:border-0">
                                <td className="py-2">{label}</td>
                                <td className="py-2 text-right tabular-nums">
                                    {selected && <span className="text-muted-foreground">{selected[key].toLocaleString()} of </span>}
                                    {all[key].toLocaleString()}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </DialogContent>
        </Dialog>
    );
}

const shortcuts: [string, string][] = [
    ['Bold, italic, underline', '⌘B · ⌘I · ⌘U'],
    ['Strikethrough', '⌘⇧X'],
    ['Superscript, subscript', '⌘. · ⌘,'],
    ['Clear formatting', '⌘\\'],
    ['Normal text, headings 1–4', '⌘⌥0 – ⌘⌥4'],
    ['Numbered, bulleted list, checklist', '⌘⇧7 · ⌘⇧8 · ⌘⇧9'],
    ['Align left, center, right, justify', '⌘⇧L · E · R · J'],
    ['Increase, decrease indent', 'Tab · ⇧Tab'],
    ['Bigger, smaller font', '⌘⇧. · ⌘⇧,'],
    ['Insert link', '⌘K'],
    ['Add comment', '⌘⌥M'],
    ['Version history', '⌘⌥⇧H'],
    ['Suggesting mode on or off', '⌘⌥⇧X'],
    ['Find and replace', '⌘F · ⌘H'],
    ['Word count', '⌘⇧C'],
    ['Undo, redo', '⌘Z · ⌘Y'],
    ['Print', '⌘P'],
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-lg" aria-describedby={undefined}>
                <DialogHeader>
                    <DialogTitle>Keyboard shortcuts</DialogTitle>
                </DialogHeader>
                <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-sm">
                    {shortcuts.map(([action, keys]) => (
                        <div key={action} className="contents">
                            <dt>{action}</dt>
                            <dd className="text-muted-foreground text-right font-mono text-xs">{keys}</dd>
                        </div>
                    ))}
                </dl>
                <p className="text-muted-foreground text-xs">On Windows and Linux, use Ctrl for ⌘ and Alt for ⌥.</p>
            </DialogContent>
        </Dialog>
    );
}
