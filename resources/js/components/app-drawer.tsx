import { AppIcon } from '@/components/app-icon';
import AppLogo from '@/components/app-logo';
import { Button } from '@/components/ui/button';
import { apps, type AppKey } from '@/lib/apps';
import { navigationLinks } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import { type SharedData } from '@/types';
import { Link, usePage } from '@inertiajs/react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Menu, X } from 'lucide-react';
import { useState } from 'react';

const item = 'flex h-11 items-center gap-4 rounded-r-full pr-4 pl-5 text-sm font-medium focus-visible:outline-none';
const idle = 'text-foreground hover:bg-muted focus-visible:bg-muted';

/**
 * The hamburger at the top left of every app: a drawer from the left for
 * jumping between apps. Radix Dialog gives it the focus trap, Escape and
 * click-outside closing, and restores focus to the button afterwards.
 */
export function AppDrawer({ current }: { current?: AppKey }) {
    const { auth } = usePage<SharedData>().props;
    const [open, setOpen] = useState(false);
    const close = () => setOpen(false);

    return (
        <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
            <DialogPrimitive.Trigger asChild>
                <Button variant="ghost" size="icon" className="size-10 shrink-0 rounded-full" aria-label="Main menu" title="Main menu">
                    <Menu className="size-5" />
                </Button>
            </DialogPrimitive.Trigger>
            <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/40" />
                <DialogPrimitive.Content
                    aria-describedby={undefined}
                    className="bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left-full data-[state=open]:slide-in-from-left-full fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col overflow-y-auto rounded-r-2xl pb-4 shadow-xl duration-200 dark:border-r"
                >
                    <div className="flex h-16 shrink-0 items-center justify-between pr-3 pl-5">
                        <DialogPrimitive.Title asChild>
                            <h2>
                                <AppLogo />
                            </h2>
                        </DialogPrimitive.Title>
                        <DialogPrimitive.Close asChild>
                            <Button variant="ghost" size="icon" className="size-10 rounded-full" aria-label="Close menu">
                                <X className="size-5" />
                            </Button>
                        </DialogPrimitive.Close>
                    </div>
                    <nav aria-label="Apps" className="pr-3">
                        <ul>
                            {apps.map((app) => {
                                const active = app.key === current;
                                return (
                                    <li key={app.key}>
                                        {app.route ? (
                                            <Link
                                                href={route(app.route)}
                                                onClick={close}
                                                aria-current={active ? 'page' : undefined}
                                                className={cn(item, active ? 'bg-primary/10 text-primary dark:bg-primary/20' : idle)}
                                            >
                                                <AppIcon app={app} className="size-7 rounded-md" />
                                                {app.name}
                                            </Link>
                                        ) : (
                                            <span className={cn(item, 'text-muted-foreground')}>
                                                <AppIcon app={app} className="size-7 rounded-md opacity-40 grayscale" />
                                                {app.name}
                                                <span className="ml-auto text-[10px] tracking-wide uppercase">Soon</span>
                                            </span>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </nav>
                    <hr className="my-3 mr-3 ml-5" />
                    <nav aria-label="Account" className="pr-3">
                        <ul>
                            {navigationLinks(auth).map((link) => {
                                const icon = (
                                    <span className="flex size-7 shrink-0 items-center justify-center">
                                        <link.icon className="text-muted-foreground size-5" />
                                    </span>
                                );
                                return (
                                    <li key={link.route}>
                                        {link.newTab ? (
                                            <a href={route(link.route)} target="_blank" rel="noreferrer" onClick={close} className={cn(item, idle)}>
                                                {icon}
                                                {link.label}
                                            </a>
                                        ) : (
                                            <Link href={route(link.route)} onClick={close} className={cn(item, idle)}>
                                                {icon}
                                                {link.label}
                                            </Link>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </nav>
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    );
}
