import { describe, expect, it } from 'vitest';
import { adjustForStructure, shiftFormula } from './references';

describe('shiftFormula (copy, fill, paste)', () => {
    it('moves relative references and keeps absolute ones', () => {
        expect(shiftFormula('=A1+$B$2+C$3+$D4', 2, 1)).toBe('=B3+$B$2+D$3+$D6');
    });

    it('moves both ends of a range, and whole rows and columns', () => {
        expect(shiftFormula('=SUM(A1:B2)+SUM(C:C)+SUM(4:5)', 1, 1)).toBe('=SUM(B2:C3)+SUM(D:D)+SUM(5:6)');
    });

    it('gives #REF! when a reference would move off the sheet', () => {
        expect(shiftFormula('=A1*2', -1, 0)).toBe('=#REF!*2');
    });

    it('leaves text, function names and non-formulas alone', () => {
        expect(shiftFormula('="A1 is "&A1&LOG10(B1)', 1, 0)).toBe('="A1 is "&A2&LOG10(B2)');
        expect(shiftFormula('A1', 1, 0)).toBe('A1');
    });

    it('keeps sheet prefixes, quoted or not', () => {
        expect(shiftFormula("=Sheet2!A1+'Q1 Budget'!B2", 1, 0)).toBe("=Sheet2!A2+'Q1 Budget'!B3");
    });

    it('reads lowercase references and writes them uppercase', () => {
        expect(shiftFormula('=sum(a1:a3)', 1, 0)).toBe('=sum(A2:A4)');
    });
});

describe('adjustForStructure (insert and delete)', () => {
    const rows = (index: number, count: number) => ({ sheet: 'Sheet1', axis: 'row' as const, index, count });
    const cols = (index: number, count: number) => ({ sheet: 'Sheet1', axis: 'col' as const, index, count });

    it('pushes references at or below inserted rows down, absolute ones too', () => {
        expect(adjustForStructure('=A1+A5+$A$5', 'Sheet1', rows(2, 3))).toBe('=A1+A8+$A$8');
    });

    it('grows a range when rows are inserted inside it', () => {
        expect(adjustForStructure('=SUM(A1:A10)', 'Sheet1', rows(4, 2))).toBe('=SUM(A1:A12)');
    });

    it('pulls references up after deleted rows and breaks references to deleted cells', () => {
        expect(adjustForStructure('=A10+A3', 'Sheet1', rows(2, -2))).toBe('=A8+#REF!');
    });

    it('shrinks a range around deleted rows, and breaks it when all of it is gone', () => {
        expect(adjustForStructure('=SUM(A1:A10)', 'Sheet1', rows(4, -3))).toBe('=SUM(A1:A7)');
        expect(adjustForStructure('=SUM(A3:A4)', 'Sheet1', rows(1, -5))).toBe('=SUM(#REF!)');
        expect(adjustForStructure('=SUM(A3:A9)', 'Sheet1', rows(1, -5))).toBe('=SUM(A2:A4)');
    });

    it('shifts columns and whole-column ranges', () => {
        expect(adjustForStructure('=B1+SUM(C:D)', 'Sheet1', cols(1, 1))).toBe('=C1+SUM(D:E)');
        expect(adjustForStructure('=D1', 'Sheet1', cols(0, -2))).toBe('=B1');
    });

    it('only touches references to the changed sheet', () => {
        expect(adjustForStructure('=A5+Sheet2!A5', 'Sheet1', rows(0, 1))).toBe('=A6+Sheet2!A5');
        expect(adjustForStructure('=A5+Sheet1!A5', 'Sheet2', rows(0, 1))).toBe('=A5+Sheet1!A6');
    });

    it('leaves whole-row ranges alone when columns change', () => {
        expect(adjustForStructure('=SUM(2:3)', 'Sheet1', cols(0, 2))).toBe('=SUM(2:3)');
    });
});
