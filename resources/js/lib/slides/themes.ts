import { type BoxText, type LayoutKey, type PlaceholderRole, type SlideElement } from './model';

/** A theme: the slides' background, text colours and fonts, and colours for new shapes. */
export interface Theme {
    key: string;
    name: string;
    background: string;
    title: string;
    text: string;
    accent: string[];
    titleFont: string;
    bodyFont: string;
}

export const THEMES: Theme[] = [
    {
        key: 'paper',
        name: 'Paper',
        background: '#ffffff',
        title: '#111827',
        text: '#374151',
        accent: ['#2563eb', '#f97316', '#16a34a', '#dc2626', '#9333ea', '#0891b2'],
        titleFont: 'Arial',
        bodyFont: 'Arial',
    },
    {
        key: 'midnight',
        name: 'Midnight',
        background: '#111827',
        title: '#ffffff',
        text: '#d1d5db',
        accent: ['#60a5fa', '#fbbf24', '#34d399', '#f87171', '#c084fc', '#22d3ee'],
        titleFont: 'Inter',
        bodyFont: 'Inter',
    },
    {
        key: 'coral',
        name: 'Coral',
        background: '#fff7ed',
        title: '#c2410c',
        text: '#431407',
        accent: ['#ea580c', '#0f766e', '#be123c', '#a16207', '#4338ca', '#15803d'],
        titleFont: 'Georgia',
        bodyFont: 'Verdana',
    },
    {
        key: 'forest',
        name: 'Forest',
        background: '#f0fdf4',
        title: '#166534',
        text: '#1f2937',
        accent: ['#16a34a', '#ca8a04', '#0369a1', '#b91c1c', '#7c3aed', '#0d9488'],
        titleFont: 'Trebuchet MS',
        bodyFont: 'Trebuchet MS',
    },
    {
        key: 'ocean',
        name: 'Ocean',
        background: '#0c4a6e',
        title: '#ffffff',
        text: '#e0f2fe',
        accent: ['#38bdf8', '#fde047', '#4ade80', '#fb7185', '#a78bfa', '#2dd4bf'],
        titleFont: 'Verdana',
        bodyFont: 'Verdana',
    },
    {
        key: 'sunrise',
        name: 'Sunrise',
        background: '#fef3c7',
        title: '#b45309',
        text: '#422006',
        accent: ['#d97706', '#be185d', '#0e7490', '#4d7c0f', '#6d28d9', '#b91c1c'],
        titleFont: 'Garamond',
        bodyFont: 'Tahoma',
    },
    {
        key: 'slate',
        name: 'Slate',
        background: '#334155',
        title: '#fbbf24',
        text: '#f1f5f9',
        accent: ['#fbbf24', '#38bdf8', '#4ade80', '#f472b6', '#a78bfa', '#fb923c'],
        titleFont: 'Tahoma',
        bodyFont: 'Tahoma',
    },
    {
        key: 'mono',
        name: 'Typewriter',
        background: '#fafafa',
        title: '#000000',
        text: '#262626',
        accent: ['#262626', '#737373', '#dc2626', '#2563eb', '#16a34a', '#a3a3a3'],
        titleFont: 'Courier New',
        bodyFont: 'Arial',
    },
];

export const themeByKey = (key: string): Theme => THEMES.find((theme) => theme.key === key) ?? THEMES[0];

export const FONTS = ['Arial', 'Georgia', 'Inter', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS', 'Garamond', 'Tahoma'];

export const FONT_SIZES = [8, 9, 10, 11, 12, 14, 18, 24, 30, 36, 48, 60, 72, 96];

/** A box's text colour and font when it doesn't set its own. */
export function textDefaults(theme: Theme, element: Pick<SlideElement, 'role' | 'kind' | 'fill'>): { color: string; font: string } {
    if (element.kind === 'shape' && element.fill) return { color: '#ffffff', font: theme.bodyFont };
    return element.role === 'title' ? { color: theme.title, font: theme.titleFont } : { color: theme.text, font: theme.bodyFont };
}

interface Placeholder {
    role: PlaceholderRole;
    x: number;
    y: number;
    w: number;
    h: number;
    text: BoxText;
}

const box = (
    role: PlaceholderRole,
    x: number,
    y: number,
    w: number,
    h: number,
    size: number,
    align: BoxText['align'],
    valign: BoxText['valign'],
): Placeholder => ({
    role,
    x,
    y,
    w,
    h,
    text: { size, align, valign },
});

export const LAYOUTS: { key: LayoutKey; name: string; placeholders: Placeholder[] }[] = [
    {
        key: 'title',
        name: 'Title slide',
        placeholders: [box('title', 80, 160, 800, 130, 44, 'center', 'bottom'), box('subtitle', 80, 300, 800, 70, 22, 'center', 'top')],
    },
    { key: 'section', name: 'Section header', placeholders: [box('title', 80, 190, 800, 160, 40, 'left', 'middle')] },
    {
        key: 'title_body',
        name: 'Title and body',
        placeholders: [box('title', 60, 30, 840, 80, 32, 'left', 'bottom'), box('body', 60, 130, 840, 370, 18, 'left', 'top')],
    },
    {
        key: 'title_two_columns',
        name: 'Title and two columns',
        placeholders: [
            box('title', 60, 30, 840, 80, 32, 'left', 'bottom'),
            box('body', 60, 130, 410, 370, 18, 'left', 'top'),
            box('body2', 490, 130, 410, 370, 18, 'left', 'top'),
        ],
    },
    { key: 'title_only', name: 'Title only', placeholders: [box('title', 60, 30, 840, 80, 32, 'left', 'bottom')] },
    {
        key: 'one_column',
        name: 'One column text',
        placeholders: [box('title', 60, 40, 340, 110, 28, 'left', 'bottom'), box('body', 60, 170, 340, 330, 16, 'left', 'top')],
    },
    { key: 'main_point', name: 'Main point', placeholders: [box('title', 80, 110, 800, 320, 40, 'left', 'middle')] },
    {
        key: 'big_number',
        name: 'Big number',
        placeholders: [box('title', 60, 110, 840, 200, 96, 'center', 'bottom'), box('body', 60, 330, 840, 100, 22, 'center', 'top')],
    },
    { key: 'caption', name: 'Caption', placeholders: [box('body', 60, 440, 840, 70, 18, 'left', 'middle')] },
    { key: 'blank', name: 'Blank', placeholders: [] },
];

export const layoutByKey = (key: LayoutKey) => LAYOUTS.find((layout) => layout.key === key) ?? LAYOUTS[LAYOUTS.length - 1];

export const PLACEHOLDER_HINTS: Record<PlaceholderRole, string> = {
    title: 'Click to add title',
    subtitle: 'Click to add subtitle',
    body: 'Click to add text',
    body2: 'Click to add text',
};
