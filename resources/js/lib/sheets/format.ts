/**
 * Number formats: presets (number, percent,
 * currency, scientific, date, time, date time, duration) plus custom patterns
 * in the shared format language, e.g. `#,##0.00;[Red]-#,##0.00`,
 * `0.0%`, `"€" #,##0`, `dd mmm yyyy`, `hh:mm AM/PM`, `[h]:mm:ss`.
 *
 * Separators are written the English way ("1,234.5") for now.
 */

export interface Formatted {
    text: string;
    /** From a colour in the pattern, e.g. [Red]. */
    color?: string;
}

const COLORS: Record<string, string> = {
    black: '#000000',
    blue: '#1155cc',
    cyan: '#00a3c4',
    green: '#38761d',
    magenta: '#a64d79',
    red: '#cc0000',
    white: '#ffffff',
    yellow: '#bf9000',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_MS = 86_400_000;
/** Spreadsheet day 0 (dates are days since 30 December 1899). */
const EPOCH = Date.UTC(1899, 11, 30);

/** Split on `;` outside quotes and escapes. */
function sections(pattern: string): string[] {
    const parts: string[] = [];
    let current = '';
    let quoted = false;
    for (let i = 0; i < pattern.length; i++) {
        const char = pattern[i];
        if (char === '"') quoted = !quoted;
        if (char === '\\' && !quoted) {
            current += char + (pattern[++i] ?? '');
            continue;
        }
        if (char === ';' && !quoted) {
            parts.push(current);
            current = '';
        } else current += char;
    }
    parts.push(current);
    return parts;
}

type Token = { kind: 'literal'; text: string } | { kind: 'code'; text: string };

/** Pull out quoted text, escapes, spacing and fill characters as literals; [Colour] and [h] stay recognisable. */
function tokenize(section: string): { tokens: Token[]; color?: string } {
    const tokens: Token[] = [];
    let color: string | undefined;
    for (let i = 0; i < section.length; i++) {
        const char = section[i];
        if (char === '"') {
            const end = section.indexOf('"', i + 1);
            tokens.push({ kind: 'literal', text: section.slice(i + 1, end === -1 ? undefined : end) });
            i = end === -1 ? section.length : end;
        } else if (char === '\\') {
            tokens.push({ kind: 'literal', text: section[++i] ?? '' });
        } else if (char === '_') {
            tokens.push({ kind: 'literal', text: ' ' });
            i++;
        } else if (char === '*') {
            i++;
        } else if (char === '[') {
            const end = section.indexOf(']', i);
            const inner = section.slice(i + 1, end === -1 ? undefined : end);
            if (/^(h+|m+|s+)$/i.test(inner)) tokens.push({ kind: 'code', text: `[${inner.toLowerCase()}]` });
            else if (COLORS[inner.toLowerCase()]) color = COLORS[inner.toLowerCase()];
            i = end === -1 ? section.length : end;
        } else {
            tokens.push({ kind: 'code', text: char });
        }
    }
    return { tokens, color };
}

const codeText = (tokens: Token[]) =>
    tokens
        .filter((token) => token.kind === 'code')
        .map((token) => token.text)
        .join('');

const isDatePattern = (code: string) => /[dyhs]|\[[hms]+\]|am\/pm|a\/p/i.test(code) || (/m/i.test(code) && !/[0#?]/.test(code));

/** Choose the section for a value: positive;negative;zero;text. */
function pick(pattern: string, value: number | string): { section: string; negativeShown: boolean } {
    const all = sections(pattern);
    if (typeof value === 'string') return { section: all[3] ?? (all.find((part) => part.includes('@')) || '@'), negativeShown: false };
    if (value < 0 && all.length > 1) return { section: all[1], negativeShown: true };
    if (value === 0 && all.length > 2) return { section: all[2], negativeShown: false };
    return { section: all[0], negativeShown: false };
}

function group(digits: string): string {
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatNumberPattern(value: number, tokens: Token[], negativeShown: boolean): string {
    const code = codeText(tokens);
    const percents = (code.match(/%/g) ?? []).length;
    const sign = value < 0 && !negativeShown ? '-' : '';
    const text = (part: Token[]) => part.map((token) => token.text).join('');

    // The number itself runs from the first placeholder to the last; around it is text such as "€ " or "%".
    const isDigit = (token: Token) => token.kind === 'code' && /^[0#?]$/.test(token.text);
    const first = tokens.findIndex((token) => token.kind === 'code' && /^[0#?.]$/.test(token.text));
    if (first === -1) return sign + text(tokens);
    let last = first;
    tokens.forEach((token, index) => isDigit(token) && (last = index));
    while (tokens[last + 1]?.kind === 'code' && tokens[last + 1].text === ',') last++;

    const body = codeText(tokens.slice(first, last + 1));
    const [mantissaPattern, exponentPattern] = body.split(/[eE][+-]?/);
    const scientific = exponentPattern !== undefined;
    const [intPattern, decPattern = ''] = mantissaPattern.split('.');
    const decPlaces = decPattern.replace(/[^0#?]/g, '');
    const minInt = (intPattern.match(/0/g) ?? []).length;
    const grouping = /[0#?],+[0#?]/.test(intPattern);
    // Each trailing comma divides by a thousand: #,##0, shows thousands.
    const scale = 1000 ** (intPattern.match(/,+$/)?.[0].length ?? 0);

    let number = (Math.abs(value) * 100 ** percents) / scale;
    let exponent = 0;
    if (scientific && number !== 0) {
        const intPlaces = Math.max(1, (intPattern.match(/[0#?]/g) ?? []).length);
        exponent = Math.floor(Math.log10(number)) - (intPlaces - 1);
        number /= 10 ** exponent;
    }

    const [intDigits, decDigits = ''] = number.toFixed(decPlaces.length).split('.');
    let intText = intDigits === '0' ? '' : intDigits;
    intText = intText.padStart(minInt, '0');
    if (grouping) intText = group(intText);

    // Decimals: 0 always shows, # drops a trailing zero, ? turns it into a space.
    const decimals = decDigits.split('');
    for (let i = decimals.length - 1; i >= 0 && decimals[i] === '0' && decPlaces[i] !== '0'; i--) decimals[i] = decPlaces[i] === '?' ? ' ' : '';
    let result = intText + (mantissaPattern.includes('.') ? `.${decimals.join('')}` : '');

    if (scientific) {
        const digits = Math.max(1, (exponentPattern.match(/0/g) ?? []).length);
        const plus = /[eE]\+/.test(body);
        result += `E${exponent < 0 ? '-' : plus ? '+' : ''}${String(Math.abs(exponent)).padStart(digits, '0')}`;
    }

    return sign + text(tokens.slice(0, first)) + result + text(tokens.slice(last + 1));
}

function formatDatePattern(value: number, tokens: Token[]): string {
    const date = new Date(EPOCH + Math.round(value * DAY_MS));
    const totalSeconds = Math.round(value * 86_400);
    const twelveHour = tokens.some((token) => token.kind === 'code' && /^a/i.test(token.text)) && /am\/pm|a\/p/i.test(codeText(tokens));

    // Group consecutive identical letters (yyyy, mm, dd…) and recognise AM/PM.
    const parts: { code: string; literal?: boolean }[] = [];
    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        if (token.kind === 'literal') {
            parts.push({ code: token.text, literal: true });
            continue;
        }
        const rest = codeText(tokens.slice(i)).toLowerCase();
        if (rest.startsWith('am/pm')) {
            parts.push({ code: 'am/pm' });
            i += 4;
            continue;
        }
        if (rest.startsWith('a/p')) {
            parts.push({ code: 'a/p' });
            i += 2;
            continue;
        }
        const letter = token.text.toLowerCase();
        if (/[ymdhs]/.test(letter)) {
            let run = token.text;
            while (tokens[i + 1]?.kind === 'code' && tokens[i + 1].text.toLowerCase() === letter) run += tokens[++i].text;
            parts.push({ code: run.toLowerCase() });
        } else if (token.text === '.' && /^0+/.test(codeText(tokens.slice(i + 1)))) {
            let zeros = '';
            while (tokens[i + 1]?.kind === 'code' && tokens[i + 1].text === '0') zeros += tokens[++i].text;
            parts.push({ code: `.${zeros}` });
        } else {
            parts.push({ code: token.text, literal: true });
        }
    }

    // "m" is minutes right after an hour or right before seconds, months otherwise.
    const isMinute = (index: number) => {
        const previous = parts
            .slice(0, index)
            .reverse()
            .find((part) => !part.literal);
        const next = parts.slice(index + 1).find((part) => !part.literal);
        return (previous && /^(h+|\[h+\])$/.test(previous.code)) || (next && /^(s+|\[s+\])$/.test(next.code));
    };

    const hours = date.getUTCHours();
    return parts
        .map((part, index) => {
            if (part.literal) return part.code;
            const { code } = part;
            const pad = (n: number, width: number) => String(n).padStart(width, '0');
            if (code === 'am/pm') return hours < 12 ? 'AM' : 'PM';
            if (code === 'a/p') return hours < 12 ? 'A' : 'P';
            if (code.startsWith('.'))
                return `.${pad(Math.round((value * 86_400 - Math.floor(value * 86_400)) * 10 ** (code.length - 1)), code.length - 1)}`;
            if (code.startsWith('[h')) return pad(Math.floor(totalSeconds / 3600), code.length - 2);
            if (code.startsWith('[m')) return pad(Math.floor(totalSeconds / 60), code.length - 2);
            if (code.startsWith('[s')) return pad(totalSeconds, code.length - 2);
            if (code[0] === 'y') return code.length <= 2 ? pad(date.getUTCFullYear() % 100, 2) : String(date.getUTCFullYear());
            if (code[0] === 'd') {
                if (code.length === 1) return String(date.getUTCDate());
                if (code.length === 2) return pad(date.getUTCDate(), 2);
                return code.length === 3 ? DAYS[date.getUTCDay()].slice(0, 3) : DAYS[date.getUTCDay()];
            }
            if (code[0] === 'h') {
                const hour = twelveHour ? hours % 12 || 12 : hours;
                return code.length === 1 ? String(hour) : pad(hour, 2);
            }
            if (code[0] === 's') return code.length === 1 ? String(date.getUTCSeconds()) : pad(date.getUTCSeconds(), 2);
            if (code[0] === 'm') {
                if (isMinute(index)) return code.length === 1 ? String(date.getUTCMinutes()) : pad(date.getUTCMinutes(), 2);
                const month = date.getUTCMonth();
                if (code.length === 1) return String(month + 1);
                if (code.length === 2) return pad(month + 1, 2);
                if (code.length === 3) return MONTHS[month].slice(0, 3);
                return code.length === 5 ? MONTHS[month][0] : MONTHS[month];
            }
            return code;
        })
        .join('');
}

/** Format a number or text with a custom pattern. */
export function formatPattern(value: number | string, pattern: string): Formatted {
    const { section, negativeShown } = pick(pattern, value);
    const { tokens, color } = tokenize(section);

    if (typeof value === 'string') {
        const text = tokens.map((token) => (token.kind === 'code' && token.text === '@' ? value : token.text)).join('');
        return { text: tokens.some((token) => token.kind === 'code' && token.text === '@') ? text : value, color };
    }

    const code = codeText(tokens);
    if (code.trim().toLowerCase() === 'general' || tokens.length === 0) return { text: formatGeneral(value), color };
    if (isDatePattern(code)) return { text: (value < 0 && !negativeShown ? '-' : '') + formatDatePattern(Math.abs(value), tokens), color };
    return { text: formatNumberPattern(value, tokens, negativeShown), color };
}

export function formatGeneral(value: number): string {
    if (value !== 0 && (Math.abs(value) >= 1e15 || Math.abs(value) < 1e-9)) return value.toExponential(4).replace('e', 'E');
    return value.toLocaleString('en-US', { maximumFractionDigits: 10, useGrouping: false });
}

/** Patterns behind the presets, also used when downloading as .xlsx. */
export const PRESET_PATTERNS = {
    number: (dp: number) => `#,##0${dp > 0 ? `.${'0'.repeat(dp)}` : ''}`,
    percent: (dp: number) => `0${dp > 0 ? `.${'0'.repeat(dp)}` : ''}%`,
    scientific: (dp: number) => `0${dp > 0 ? `.${'0'.repeat(dp)}` : ''}E+00`,
    date: () => 'yyyy-mm-dd',
    time: () => 'h:mm:ss AM/PM',
    datetime: () => 'yyyy-mm-dd h:mm:ss',
    duration: () => '[h]:mm:ss',
};

export const CURRENCIES = [
    { code: 'EUR', label: 'Euro', symbol: '€' },
    { code: 'USD', label: 'US dollar', symbol: '$' },
    { code: 'GBP', label: 'British pound', symbol: '£' },
    { code: 'CHF', label: 'Swiss franc', symbol: 'CHF' },
    { code: 'JPY', label: 'Japanese yen', symbol: '¥' },
    { code: 'SEK', label: 'Swedish krona', symbol: 'kr' },
    { code: 'PLN', label: 'Polish złoty', symbol: 'zł' },
] as const;

/** Patterns offered in Format → Number → Custom, as starting points. */
export const CUSTOM_EXAMPLES = [
    '#,##0.00',
    '#,##0;[Red]-#,##0',
    '0.0%',
    '"€" #,##0.00',
    '0.00E+00',
    'dd-mm-yyyy',
    'd mmmm yyyy',
    'ddd d mmm',
    'hh:mm',
    'h:mm AM/PM',
    '[h]:mm:ss',
    '000000',
];
