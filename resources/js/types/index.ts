import { LucideIcon } from 'lucide-react';

export interface Auth {
    user: User;
    organization: { id: number; name: string; admin: boolean } | null;
    /** The people who run an install with several organizations (MEGAWERK_PLATFORM_ADMINS) see the platform console. */
    platform: boolean;
}

export interface BreadcrumbItem {
    title: string;
    href: string;
}

export interface NavGroup {
    title: string;
    items: NavItem[];
}

export interface NavItem {
    title: string;
    url: string;
    icon?: LucideIcon | null;
    isActive?: boolean;
}

export interface Demo {
    days: number;
    members: number;
    /** Bytes per person. */
    storage: number;
    meeting_minutes: number;
    meeting_people: number;
    ends_at: string | null;
}

export interface SharedData {
    name: string;
    quote: { message: string; author: string };
    auth: Auth;
    edition: 'cloud' | 'demo' | 'self-hosted';
    registrationOpen: boolean;
    /** On an organization's own web address: its name, and whether it signs in with SSO. */
    site: { name: string; sso: boolean } | null;
    /** Where this install's source code is (AGPL-3.0 §13). */
    sourceUrl: string | null;
    /** A one-off message from the previous request, e.g. after importing a file. */
    notice: string | null;
    /** On the demo: its limits, and when this team is deleted. */
    demo: Demo | null;
    /** How many notifications the bell in the top bar has that haven't been read. */
    unreadNotifications: number;
    [key: string]: unknown;
}

export interface User {
    id: number;
    name: string;
    email: string;
    avatar?: string;
    email_verified_at: string | null;
    created_at: string;
    updated_at: string;
    [key: string]: unknown; // This allows for additional properties...
}
