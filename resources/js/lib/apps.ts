import { BookUser, CalendarDays, FileText, HardDrive, ListTodo, Mail, Presentation, Sheet, Video, type LucideIcon } from 'lucide-react';

export type AppKey = 'mail' | 'drive' | 'docs' | 'sheets' | 'slides' | 'calendar' | 'meet' | 'contacts' | 'tasks';

export interface App {
    key: AppKey;
    name: string;
    icon: LucideIcon;
    /** Tailwind classes for the app's coloured tile. */
    tile: string;
    /** Null until the app ships. */
    route: string | null;
}

export const apps: App[] = [
    { key: 'drive', name: 'Drive', icon: HardDrive, tile: 'bg-amber-500', route: 'drive.index' },
    { key: 'docs', name: 'Docs', icon: FileText, tile: 'bg-blue-600', route: 'docs.index' },
    { key: 'sheets', name: 'Sheets', icon: Sheet, tile: 'bg-emerald-600', route: 'sheets.index' },
    { key: 'slides', name: 'Slides', icon: Presentation, tile: 'bg-orange-500', route: 'slides.index' },
    { key: 'calendar', name: 'Calendar', icon: CalendarDays, tile: 'bg-sky-600', route: 'calendar.index' },
    { key: 'mail', name: 'Mail', icon: Mail, tile: 'bg-rose-600', route: 'mail.index' },
    { key: 'meet', name: 'Meet', icon: Video, tile: 'bg-teal-600', route: 'meet.index' },
    { key: 'contacts', name: 'Contacts', icon: BookUser, tile: 'bg-indigo-600', route: 'contacts.index' },
    { key: 'tasks', name: 'Tasks', icon: ListTodo, tile: 'bg-blue-500', route: 'tasks.index' },
];

export const appByKey = (key: AppKey) => apps.find((app) => app.key === key)!;
