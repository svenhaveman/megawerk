import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { type Collaborator } from '@/hooks/use-collaboration';
import { useInitials } from '@/hooks/use-initials';

const SHOWN = 4;

/** Avatars of the other people in this document right now. */
export function Presence({ people }: { people: Collaborator[] }) {
    const initials = useInitials();
    if (!people.length) return null;

    return (
        <div className="flex items-center -space-x-1.5" aria-label={`${people.length} other ${people.length === 1 ? 'person' : 'people'} here`}>
            {people.slice(0, SHOWN).map((person) => (
                <Tooltip key={person.clientId}>
                    <TooltipTrigger asChild>
                        <span
                            className="flex size-8 items-center justify-center rounded-full border-2 border-white text-xs font-medium text-white"
                            style={{ background: person.color }}
                        >
                            {initials(person.name)}
                        </span>
                    </TooltipTrigger>
                    <TooltipContent className="border-none bg-neutral-800 px-2 py-1 text-xs text-white">{person.name}</TooltipContent>
                </Tooltip>
            ))}
            {people.length > SHOWN && (
                <span className="bg-muted flex size-8 items-center justify-center rounded-full border-2 border-white text-xs">
                    +{people.length - SHOWN}
                </span>
            )}
        </div>
    );
}
