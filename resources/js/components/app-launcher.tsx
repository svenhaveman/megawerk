import { AppIcon } from '@/components/app-icon';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { apps } from '@/lib/apps';
import { Link } from '@inertiajs/react';
import { Grip } from 'lucide-react';

export function AppLauncher() {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-10 rounded-full" aria-label="Apps">
                    <Grip className="size-5" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80 rounded-2xl p-3">
                <div className="grid grid-cols-3 gap-1">
                    {apps.map((app) =>
                        app.route ? (
                            <Link
                                key={app.key}
                                href={route(app.route)}
                                className="hover:bg-muted focus-visible:bg-muted flex flex-col items-center gap-2 rounded-xl px-2 py-3 text-sm focus-visible:outline-none"
                            >
                                <AppIcon app={app} className="size-11" />
                                {app.name}
                            </Link>
                        ) : (
                            <div
                                key={app.key}
                                className="text-muted-foreground flex flex-col items-center gap-2 px-2 py-3 text-sm"
                                title="Coming soon"
                            >
                                <AppIcon app={app} className="size-11 opacity-40 grayscale" />
                                {app.name}
                                <span className="-mt-1.5 text-[10px] tracking-wide uppercase">Soon</span>
                            </div>
                        ),
                    )}
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
