import { type App } from '@/lib/apps';
import { cn } from '@/lib/utils';

export function AppIcon({ app, className }: { app: App; className?: string }) {
    return (
        <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg text-white', app.tile, className)}>
            <app.icon className="size-[60%]" strokeWidth={2.25} />
        </span>
    );
}
