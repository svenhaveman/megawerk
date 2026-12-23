import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { formatBytes, previewKind, requestJson } from '@/lib/drive';
import { type Attachment } from '@/lib/mail';
import { Download, FileText, HardDriveUpload, Paperclip } from 'lucide-react';
import { useState } from 'react';

const inline = (attachment: Attachment) => route('mail.attachments.show', { attachment: attachment.id, inline: 1 });

/** A message's attachments as cards (pictures as thumbnails): a click previews what the browser can show, or downloads. */
export function Attachments({ attachments, onNotice }: { attachments: Attachment[]; onNotice: (text: string) => void }) {
    const [open, setOpen] = useState<Attachment | null>(null);
    const save = (attachment: Attachment) =>
        requestJson<{ name: string }>('POST', route('mail.attachments.save', attachment.id)).then(
            ({ name }) => onNotice(`${name} is saved in My Drive.`),
            (error) => onNotice((error as Error).message),
        );

    return (
        <>
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Attachments">
                {attachments.map((attachment) => {
                    const kind = previewKind(attachment);
                    return (
                        <li key={attachment.id} className="group relative w-44 overflow-hidden rounded-lg border text-sm">
                            <a
                                href={route('mail.attachments.show', attachment.id)}
                                className="hover:bg-muted block"
                                title={kind ? `Preview ${attachment.name}` : `Download ${attachment.name}`}
                                onClick={(event) => {
                                    if (!kind) return;
                                    event.preventDefault();
                                    setOpen(attachment);
                                }}
                            >
                                {kind === 'image' ? (
                                    <img src={inline(attachment)} alt="" loading="lazy" className="bg-muted h-24 w-full object-cover" />
                                ) : (
                                    <span className="bg-muted/50 flex h-24 items-center justify-center">
                                        {kind ? (
                                            <FileText className="text-muted-foreground size-8" />
                                        ) : (
                                            <Paperclip className="text-muted-foreground size-8" />
                                        )}
                                    </span>
                                )}
                                <span className="block border-t px-2 py-1.5">
                                    <span className="block truncate">{attachment.name}</span>
                                    <span className="text-muted-foreground text-xs">{formatBytes(attachment.size)}</span>
                                </span>
                            </a>
                            <span className="absolute top-1 right-1 flex gap-1 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100">
                                <Button variant="secondary" size="icon" className="size-7" asChild>
                                    <a
                                        href={route('mail.attachments.show', attachment.id)}
                                        aria-label={`Download ${attachment.name}`}
                                        title="Download"
                                    >
                                        <Download className="size-4" />
                                    </a>
                                </Button>
                                <Button
                                    variant="secondary"
                                    size="icon"
                                    className="size-7"
                                    aria-label={`Save ${attachment.name} to Drive`}
                                    title="Save to Drive"
                                    onClick={() => void save(attachment)}
                                >
                                    <HardDriveUpload className="size-4" />
                                </Button>
                            </span>
                        </li>
                    );
                })}
            </ul>
            <Dialog open={open !== null} onOpenChange={(value) => !value && setOpen(null)}>
                <DialogContent className="flex h-[90vh] max-w-5xl flex-col gap-3 sm:max-w-5xl">
                    {open && (
                        <>
                            <div className="flex items-center gap-2 pr-8">
                                <div className="min-w-0 flex-1">
                                    <DialogTitle className="truncate">{open.name}</DialogTitle>
                                    <DialogDescription>{formatBytes(open.size)}</DialogDescription>
                                </div>
                                <Button variant="outline" size="sm" onClick={() => void save(open)}>
                                    <HardDriveUpload /> Save to Drive
                                </Button>
                                <Button variant="outline" size="sm" asChild>
                                    <a href={route('mail.attachments.show', open.id)}>
                                        <Download /> Download
                                    </a>
                                </Button>
                            </div>
                            <Preview attachment={open} />
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}

function Preview({ attachment }: { attachment: Attachment }) {
    const kind = previewKind(attachment);
    const src = inline(attachment);

    return (
        <div className="bg-muted flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md">
            {kind === 'image' && <img src={src} alt={attachment.name} className="max-h-full max-w-full object-contain" />}
            {kind === 'video' && <video src={src} controls className="max-h-full max-w-full" />}
            {kind === 'audio' && <audio src={src} controls />}
            {(kind === 'pdf' || kind === 'text') && <iframe src={src} title={attachment.name} className="size-full bg-white" />}
        </div>
    );
}
