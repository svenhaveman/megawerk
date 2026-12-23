import { type Auth } from '@/types';
import { CircleHelp, Gauge, Settings, ShieldCheck, type LucideIcon } from 'lucide-react';

export interface NavigationLink {
    label: string;
    route: string;
    icon: LucideIcon;
    /** Help lives outside the app shell, so it opens in its own tab. */
    newTab?: boolean;
}

/** The links under the app list in the navigation drawer, for this person. */
export function navigationLinks(auth: Pick<Auth, 'organization' | 'platform'>): NavigationLink[] {
    return [
        { label: 'Settings', route: 'profile.edit', icon: Settings },
        ...(auth.organization?.admin ? [{ label: 'Admin console', route: 'organization.edit', icon: ShieldCheck }] : []),
        ...(auth.platform ? [{ label: 'Platform console', route: 'platform.overview', icon: Gauge }] : []),
        { label: 'Help', route: 'help.index', icon: CircleHelp, newTab: true },
    ];
}
