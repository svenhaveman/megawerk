import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const GROUPS: { title: string; keys: [string, string][] }[] = [
    {
        title: 'Jumping',
        keys: [
            ['g then i', 'Go to Inbox'],
            ['g then s', 'Go to Starred'],
            ['g then b', 'Go to Snoozed'],
            ['g then t', 'Go to Sent'],
            ['g then d', 'Go to Drafts'],
            ['g then a', 'Go to All mail'],
            ['/', 'Search mail'],
        ],
    },
    {
        title: 'Threads',
        keys: [
            ['j / k', 'Newer / older conversation'],
            ['o or Enter', 'Open conversation'],
            ['u or Esc', 'Back to the list'],
            ['x', 'Select conversation'],
            ['* then a / n', 'Select all / none'],
            ['* then r / u', 'Select read / unread'],
        ],
    },
    {
        title: 'Actions',
        keys: [
            ['c', 'Compose'],
            ['r / a / f', 'Reply / reply all / forward'],
            ['e', 'Archive'],
            ['#', 'Delete'],
            ['!', 'Report spam'],
            ['s', 'Star'],
            ['b', 'Snooze'],
            ['m', 'Mute'],
            ['+ or =', 'Mark as important'],
            ['-', 'Mark as not important'],
            ['Shift+I / Shift+U', 'Mark as read / unread'],
            ['⌘Enter', 'Send (in the composer)'],
            ['⌘⇧C / ⌘⇧B', 'Add Cc / Bcc (in the composer)'],
            ['?', 'These shortcuts'],
        ],
    },
];

export function ShortcutsHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="sm:max-w-3xl">
                <DialogHeader>
                    <DialogTitle>Keyboard shortcuts</DialogTitle>
                    <DialogDescription>Press ? any time to see these.</DialogDescription>
                </DialogHeader>
                <div className="grid max-h-[70vh] gap-6 overflow-y-auto sm:grid-cols-3">
                    {GROUPS.map((group) => (
                        <section key={group.title}>
                            <h3 className="mb-2 text-sm font-medium">{group.title}</h3>
                            <dl className="space-y-1.5 text-sm">
                                {group.keys.map(([key, action]) => (
                                    <div key={key} className="flex gap-3">
                                        <dt className="w-28 shrink-0">
                                            <kbd className="bg-muted rounded px-1.5 py-0.5 font-mono text-xs">{key}</kbd>
                                        </dt>
                                        <dd className="text-muted-foreground">{action}</dd>
                                    </div>
                                ))}
                            </dl>
                        </section>
                    ))}
                </div>
            </DialogContent>
        </Dialog>
    );
}
