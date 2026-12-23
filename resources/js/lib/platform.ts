/** "12 Nov 2026", or an empty string for none. */
export const formatDay = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';

/** "3 days ago", "just now", or "Never". */
export function ago(iso: string | null): string {
    if (!iso) return 'Never';
    const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
    const units: [Intl.RelativeTimeFormatUnit, number][] = [
        ['year', 31536000],
        ['month', 2592000],
        ['week', 604800],
        ['day', 86400],
        ['hour', 3600],
        ['minute', 60],
    ];
    const [unit, size] = units.find(([, size]) => seconds >= size) ?? ['second', 1];
    if (unit === 'second') return 'Just now';
    return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-Math.floor(seconds / size), unit);
}

export const euros = (cents: number) =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency: 'EUR', minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
