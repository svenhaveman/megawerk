import { formatDay } from '@/lib/platform';
import { type SharedData } from '@/types';
import { Link, usePage } from '@inertiajs/react';

/** On the demo, above every page: what it is, when it ends, and how to run your own. */
export function DemoBar() {
    const { demo } = usePage<SharedData>().props;
    if (!demo) return null;

    return (
        <div role="note" className="bg-amber-100 px-4 py-1.5 text-center text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
            <span className="font-medium">This is a demo.</span>{' '}
            {demo.ends_at
                ? `Your team and everything in it is deleted on ${formatDay(demo.ends_at)}. `
                : `Teams are deleted after ${demo.days} days. `}
            <Link href={route('help.show', 'self-hosting')} className="font-medium underline underline-offset-2">
                Install your own MegaWerk
            </Link>
        </div>
    );
}
