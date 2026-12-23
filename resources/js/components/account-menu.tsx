import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { UserMenuContent } from '@/components/user-menu-content';
import { useInitials } from '@/hooks/use-initials';
import { type SharedData } from '@/types';
import { usePage } from '@inertiajs/react';

export function AccountMenu() {
    const { auth } = usePage<SharedData>().props;
    const initials = useInitials();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger className="hover:bg-muted rounded-full p-1" aria-label="Account">
                <Avatar className="size-8">
                    <AvatarFallback className="bg-primary text-primary-foreground text-sm">{initials(auth.user.name)}</AvatarFallback>
                </Avatar>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-64 rounded-xl" align="end">
                <UserMenuContent user={auth.user} />
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
