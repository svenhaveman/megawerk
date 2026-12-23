import { describe, expect, it } from 'vitest';
import { DEFAULT_SETUP, isDefault, printCss, readSetup } from './page-setup';

describe('page setup', () => {
    it('falls back to the default for anything missing or odd', () => {
        expect(readSetup(null)).toEqual(DEFAULT_SETUP);
        expect(isDefault(readSetup({ size: 'huge', margins: { top: 'x', left: 99 }, color: 'red', pageNumbers: 'sideways' }))).toBe(false);
        expect(readSetup({ margins: { left: 99 } }).margins.left).toBe(10);
        expect(readSetup({ color: 'red' }).color).toBe('#ffffff');
    });

    it('prints paper, margins, headers, footers and page numbers', () => {
        const css = printCss(
            readSetup({
                size: 'letter',
                orientation: 'landscape',
                header: 'Report "Q3"',
                headerAlign: 'right',
                pageNumbers: 'header',
                numbersAlign: 'right',
                numberFirstPage: false,
            }),
        );
        expect(css).toContain('size: 279.4mm 215.9mm');
        expect(css).toContain('@top-right { content: "Report \\"Q3\\"" "  " counter(page);');
        expect(css).toContain('@page :first { @top-right { content: "Report \\"Q3\\""; } }');
    });

    it('keeps header text from closing the style element', () => {
        expect(printCss(readSetup({ footer: '</style><script>alert(1)</script>' }))).not.toContain('</style>');
    });
});
