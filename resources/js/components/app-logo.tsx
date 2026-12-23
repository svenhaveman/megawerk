import { type SharedData } from '@/types';
import { usePage } from '@inertiajs/react';
import AppLogoIcon from './app-logo-icon';

export default function AppLogo() {
    const { name } = usePage<SharedData>().props;

    return (
        <span className="flex items-center gap-2">
            <span className="bg-primary flex size-8 items-center justify-center rounded-lg">
                <AppLogoIcon className="fill-primary-foreground size-5" />
            </span>
            <span className="text-lg font-semibold tracking-tight">{name}</span>
        </span>
    );
}
