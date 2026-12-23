import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useForm } from '@inertiajs/react';
import { FormEventHandler, useEffect } from 'react';

interface Props {
    open: boolean;
    title: string;
    submitLabel: string;
    initialName: string;
    method: 'post' | 'patch';
    url: string;
    extra?: Record<string, string | null>;
    onClose: () => void;
}

export function NameDialog({ open, title, submitLabel, initialName, method, url, extra = {}, onClose }: Props) {
    const { data, setData, submit, processing, errors, reset, clearErrors } = useForm({ name: initialName, ...extra });

    useEffect(() => {
        if (open) {
            setData({ name: initialName, ...extra });
            clearErrors();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, initialName]);

    const onSubmit: FormEventHandler = (event) => {
        event.preventDefault();
        submit(method, url, { preserveScroll: true, onSuccess: () => (reset(), onClose()) });
    };

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-sm" aria-describedby={undefined}>
                <form onSubmit={onSubmit} className="grid gap-4">
                    <DialogHeader>
                        <DialogTitle>{title}</DialogTitle>
                    </DialogHeader>
                    <div>
                        <Input
                            autoFocus
                            value={data.name}
                            onChange={(event) => setData('name', event.target.value)}
                            onFocus={(event) => {
                                // Select the name without its extension, like Drive does.
                                const dot = event.target.value.lastIndexOf('.');
                                event.target.setSelectionRange(0, dot > 0 ? dot : event.target.value.length);
                            }}
                        />
                        <InputError message={errors.name} className="mt-2" />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button disabled={processing || !data.name.trim()}>{submitLabel}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
