export const fonts = ['Arial', 'Georgia', 'Inter', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS', 'Garamond', 'Tahoma'];

export const fontSizes = [8, 9, 10, 11, 12, 14, 18, 24, 30, 36, 48, 60, 72, 96];

export const DEFAULT_FONT = 'Arial';
export const DEFAULT_FONT_SIZE = 11;

export const lineHeights = [
    { label: 'Single', value: '1' },
    { label: '1.15', value: '1.15' },
    { label: '1.5', value: '1.5' },
    { label: 'Double', value: '2' },
];

export const styles = [
    { label: 'Normal text', style: 'normal', shortcut: '⌘⌥0' },
    { label: 'Title', style: 'title', shortcut: null },
    { label: 'Subtitle', style: 'subtitle', shortcut: null },
    { label: 'Heading 1', style: 1, shortcut: '⌘⌥1' },
    { label: 'Heading 2', style: 2, shortcut: '⌘⌥2' },
    { label: 'Heading 3', style: 3, shortcut: '⌘⌥3' },
    { label: 'Heading 4', style: 4, shortcut: '⌘⌥4' },
] as const;

/** The colour grid: greys, then pure hues, then three tints and two shades. */
export const palette = [
    ['#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cccccc', '#d9d9d9', '#efefef', '#f3f3f3', '#ffffff'],
    ['#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8', '#0000ff', '#9900ff', '#ff00ff'],
    ['#e6b8af', '#f4cccc', '#fce5cd', '#fff2cc', '#d9ead3', '#d0e0e3', '#c9daf8', '#cfe2f3', '#d9d2e9', '#ead1dc'],
    ['#dd7e6b', '#ea9999', '#f9cb9c', '#ffe599', '#b6d7a8', '#a2c4c9', '#a4c2f4', '#9fc5e8', '#b4a7d6', '#d5a6bd'],
    ['#cc4125', '#e06666', '#f6b26b', '#ffd966', '#93c47d', '#76a5af', '#6d9eeb', '#6fa8dc', '#8e7cc3', '#c27ba0'],
    ['#a61c00', '#cc0000', '#e69138', '#f1c232', '#6aa84f', '#45818e', '#3c78d8', '#3d85c6', '#674ea7', '#a64d79'],
    ['#5b0f00', '#660000', '#783f04', '#7f6000', '#274e13', '#0c343d', '#1c4587', '#073763', '#20124d', '#4c1130'],
];
