import { type MailTemplate, type Signature } from '@/components/mail/composer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { requestJson } from '@/lib/drive';
import { router } from '@inertiajs/react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Pencil, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';

/** Mail settings → Writing: several signatures, which goes on new mail and on replies, and templates. */
export function WritingSettings({
    signatures,
    signatureNew,
    signatureReply,
    addresses,
    addressSignatures,
    templates,
}: {
    signatures: Signature[];
    signatureNew: string | null;
    signatureReply: string | null;
    addresses: string[];
    addressSignatures: Record<string, { new?: string | null; reply?: string | null }>;
    templates: MailTemplate[];
}) {
    const [editing, setEditing] = useState<Signature | 'new' | null>(null);
    const [name, setName] = useState('');
    const [error, setError] = useState<string | null>(null);
    const editor = useEditor({
        extensions: [StarterKit],
        content: '',
        editorProps: { attributes: { class: 'mail-compose min-h-24 rounded-md border px-3 py-2 text-sm outline-none', 'aria-label': 'Signature' } },
    });
    useEffect(() => {
        if (!editing) return;
        setName(editing === 'new' ? '' : editing.name);
        editor?.commands.setContent(editing === 'new' ? '' : editing.html);
    }, [editing, editor]);

    const reload = () => router.reload({ only: ['settings'] });
    const fail = (failure: unknown) => setError((failure as Error).message);
    const saveSignature = async () => {
        if (!name.trim()) return setError('Give the signature a name.');
        const body = { name: name.trim(), html: editor?.getHTML() ?? '' };
        try {
            if (editing === 'new') await requestJson('POST', route('mail.signatures.store'), body);
            else if (editing) await requestJson('PUT', route('mail.signatures.update', editing.id), body);
            setEditing(null);
            setError(null);
            reload();
        } catch (failure) {
            fail(failure);
        }
    };
    const [primary, ...aliases] = addresses;
    // Each address's choice: a signature, none (''), or for an alias the same as the main address ('same').
    const chosen = (address: string, kind: 'new' | 'reply') => {
        if (address === primary) return (kind === 'new' ? signatureNew : signatureReply) ?? '';
        const own = addressSignatures[address];
        return own && kind in own ? (own[kind] ?? '') : 'same';
    };
    const setDefault = (address: string, kind: 'new' | 'reply', value: string) => {
        const pair = { new: chosen(address, 'new'), reply: chosen(address, 'reply'), [kind]: value };
        return requestJson('PUT', route('mail.signatures.defaults'), {
            ...(address === primary ? {} : { address }),
            signature_new: pair.new || null,
            signature_reply: pair.reply || null,
        }).then(reload, fail);
    };
    const picker = (address: string, kind: 'new' | 'reply') => (
        <select
            aria-label={`${kind === 'new' ? 'Signature for new mail' : 'Signature on replies and forwards'} from ${address}`}
            className="border-input bg-background w-full min-w-0 rounded-md border px-2 py-1"
            value={chosen(address, kind)}
            onChange={(event) => void setDefault(address, kind, event.target.value)}
        >
            {address !== primary && <option value="same">Same as {primary}</option>}
            <option value="">No signature</option>
            {signatures.map((signature) => (
                <option key={signature.id} value={signature.id}>
                    {signature.name}
                </option>
            ))}
        </select>
    );

    return (
        <div className="max-h-[65vh] space-y-6 overflow-y-auto pr-1">
            <section className="space-y-3">
                <p className="text-sm font-medium">Signatures</p>
                <ul className="divide-y rounded-lg border">
                    {signatures.map((signature) => (
                        <li key={signature.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                            <span className="flex-1 truncate">{signature.name}</span>
                            <Button
                                variant="ghost"
                                size="icon"
                                className="size-7"
                                aria-label={`Edit ${signature.name}`}
                                onClick={() => setEditing(signature)}
                            >
                                <Pencil />
                            </Button>
                            <Button
                                variant="ghost"
                                size="icon"
                                className="size-7"
                                aria-label={`Delete ${signature.name}`}
                                onClick={() =>
                                    confirm(`Delete “${signature.name}”?`) &&
                                    requestJson('DELETE', route('mail.signatures.destroy', signature.id)).then(reload, fail)
                                }
                            >
                                <Trash2 />
                            </Button>
                        </li>
                    ))}
                    {signatures.length === 0 && <li className="text-muted-foreground px-3 py-2 text-sm">No signatures yet.</li>}
                </ul>
                {editing ? (
                    <div className="space-y-2 rounded-lg border p-3">
                        <Input
                            aria-label="Signature name"
                            placeholder="Name (e.g. Work)"
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                        />
                        <EditorContent editor={editor} />
                        <div className="flex justify-end gap-2">
                            <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                                Cancel
                            </Button>
                            <Button size="sm" onClick={() => void saveSignature()}>
                                Save signature
                            </Button>
                        </div>
                    </div>
                ) : (
                    <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
                        Create new signature
                    </Button>
                )}
                {signatures.length > 0 && (
                    <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-x-3 gap-y-2 text-sm">
                        <span />
                        <span className="text-muted-foreground text-xs">For new mail</span>
                        <span className="text-muted-foreground text-xs">On replies and forwards</span>
                        {[primary, ...aliases].map((address) => (
                            <Fragment key={address}>
                                <span className="text-muted-foreground max-w-40 truncate text-xs" title={address}>
                                    {aliases.length ? address : ''}
                                </span>
                                {picker(address, 'new')}
                                {picker(address, 'reply')}
                            </Fragment>
                        ))}
                    </div>
                )}
            </section>
            <section className="space-y-2">
                <p className="text-sm font-medium">Templates</p>
                <p className="text-muted-foreground text-xs">
                    Save a draft as a template from the composer (the template button), and insert one from there too.
                </p>
                <ul className="divide-y rounded-lg border">
                    {templates.map((template) => (
                        <li key={template.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                            <span className="min-w-0 flex-1 truncate">
                                {template.name}
                                {template.subject && <span className="text-muted-foreground"> · {template.subject}</span>}
                            </span>
                            <Button
                                variant="ghost"
                                size="icon"
                                className="size-7"
                                aria-label={`Delete ${template.name}`}
                                onClick={() =>
                                    confirm(`Delete “${template.name}”?`) &&
                                    requestJson('DELETE', route('mail.templates.destroy', template.id)).then(reload, fail)
                                }
                            >
                                <Trash2 />
                            </Button>
                        </li>
                    ))}
                    {templates.length === 0 && <li className="text-muted-foreground px-3 py-2 text-sm">No templates yet.</li>}
                </ul>
            </section>
            {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
    );
}
