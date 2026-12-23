import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { UserInfo } from '@/components/user-info';
import { useMobileNavigation } from '@/hooks/use-mobile-navigation';
import { type SharedData, type User } from '@/types';
import { Link, usePage } from '@inertiajs/react';
import { Building2, CircleHelp, Code2, Gauge, LogOut, Settings } from 'lucide-react';

interface UserMenuContentProps {
    user: User;
}

export function UserMenuContent({ user }: UserMenuContentProps) {
    const cleanup = useMobileNavigation();
    const { sourceUrl, auth } = usePage<SharedData>().props;

    return (
        <>
            <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                    <UserInfo user={user} showEmail={true} />
                </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
                <DropdownMenuItem asChild>
                    <Link className="block w-full" href={route('profile.edit')} as="button" prefetch onClick={cleanup}>
                        <Settings className="mr-2" />
                        Settings
                    </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                    <Link className="block w-full" href={route('organization.edit')} as="button" prefetch onClick={cleanup}>
                        <Building2 className="mr-2" />
                        {auth.organization?.admin ? 'Admin console' : 'Organization'}
                    </Link>
                </DropdownMenuItem>
                {auth.platform && (
                    <DropdownMenuItem asChild>
                        <Link className="block w-full" href={route('platform.overview')} as="button" prefetch onClick={cleanup}>
                            <Gauge className="mr-2" />
                            Platform console
                        </Link>
                    </DropdownMenuItem>
                )}
                <DropdownMenuItem asChild>
                    <a href={route('help.index')} target="_blank" rel="noreferrer">
                        <CircleHelp className="mr-2" />
                        Help
                    </a>
                </DropdownMenuItem>
                {/* AGPL §13: people using the service over a network must be offered its source. */}
                {sourceUrl && (
                    <DropdownMenuItem asChild>
                        <a href={sourceUrl} target="_blank" rel="noreferrer">
                            <Code2 className="mr-2" />
                            Source code
                        </a>
                    </DropdownMenuItem>
                )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
                <Link className="block w-full" method="post" href={route('logout')} as="button" onClick={cleanup}>
                    <LogOut className="mr-2" />
                    Log out
                </Link>
            </DropdownMenuItem>
        </>
    );
}
