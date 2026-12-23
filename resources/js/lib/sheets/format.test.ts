import { formatGeneral, formatPattern } from '@/lib/sheets/format';
import { describe, expect, it } from 'vitest';

const f = (value: number | string, pattern: string) => formatPattern(value, pattern).text;
// 2025-03-07 14:05:09 as a spreadsheet serial number.
const MARCH_7 = 45723 + (14 * 3600 + 5 * 60 + 9) / 86400;

describe('number patterns', () => {
    it('handles grouping, decimals, padding and optional digits', () => {
        expect(f(1234567.891, '#,##0.00')).toBe('1,234,567.89');
        expect(f(1234.5, '0')).toBe('1235');
        expect(f(0.5, '#.##')).toBe('.5');
        expect(f(3.1, '0.0#')).toBe('3.1');
        expect(f(42, '000000')).toBe('000042');
        expect(f(0, '#,##0')).toBe('0');
        expect(f(-1234.5, '#,##0.0')).toBe('-1,234.5');
    });

    it('shows percentages, thousands, currency text and scientific notation', () => {
        expect(f(0.1234, '0.0%')).toBe('12.3%');
        expect(f(1234567, '#,##0,"k"')).toBe('1,235k');
        expect(f(1500, '"€" #,##0.00')).toBe('€ 1,500.00');
        expect(f(12345, '0.00E+00')).toBe('1.23E+04');
        expect(f(0.00012, '0.0E+0')).toBe('1.2E-4');
    });

    it('picks the section for negatives, zero and text, with colours', () => {
        expect(formatPattern(-5, '#,##0;[Red]-#,##0')).toEqual({ text: '-5', color: '#cc0000' });
        expect(f(-5, '0;(0)')).toBe('(5)');
        expect(f(0, '0;-0;"nil"')).toBe('nil');
        expect(f('abc', '0;-0;0;"Note: "@')).toBe('Note: abc');
        expect(f('abc', '0.00')).toBe('abc');
    });
});

describe('date and time patterns', () => {
    it('formats days, months and years, with m as months', () => {
        expect(f(MARCH_7, 'yyyy-mm-dd')).toBe('2025-03-07');
        expect(f(MARCH_7, 'd mmmm yyyy')).toBe('7 March 2025');
        expect(f(MARCH_7, 'ddd d mmm yy')).toBe('Fri 7 Mar 25');
        expect(f(MARCH_7, 'dddd')).toBe('Friday');
    });

    it('formats times, with m as minutes next to hours or seconds', () => {
        expect(f(MARCH_7, 'hh:mm')).toBe('14:05');
        expect(f(MARCH_7, 'h:mm AM/PM')).toBe('2:05 PM');
        expect(f(MARCH_7, 'mm:ss')).toBe('05:09');
        expect(f(MARCH_7, 'dd-mm-yyyy hh:mm:ss')).toBe('07-03-2025 14:05:09');
    });

    it('counts elapsed hours for durations', () => {
        expect(f(1.5 + 30 / 86400, '[h]:mm:ss')).toBe('36:00:30');
    });
});

describe('general', () => {
    it('shows plain numbers without float noise and huge ones in scientific notation', () => {
        expect(formatGeneral(0.1 + 0.2)).toBe('0.3');
        expect(formatGeneral(1234.5)).toBe('1234.5');
        expect(formatGeneral(1e20)).toBe('1.0000E+20');
    });
});
