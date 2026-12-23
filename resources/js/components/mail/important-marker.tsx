import { cn } from '@/lib/utils';

/** The importance marker: a small arrow-shaped tag, filled when important, outlined in the text colour when not. */
export function ImportantMarker({ on, className }: { on: boolean; className?: string }) {
    return (
        <svg viewBox="0 0 20 12" className={cn('h-3 w-5 shrink-0', className)} aria-hidden="true">
            <path
                d="M1.5 1h12l4.5 5-4.5 5h-12l3.5-5z"
                strokeWidth="1.2"
                strokeLinejoin="round"
                className={on ? 'fill-amber-400 stroke-amber-500' : 'fill-none stroke-current'}
            />
        </svg>
    );
}

/** The marker as a folder icon. */
export const ImportantIcon = ({ className }: { className?: string }) => <ImportantMarker on={false} className={className} />;
