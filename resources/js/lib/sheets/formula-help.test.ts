import { closeBrackets, formulaContext, suggest } from '@/lib/sheets/formula-help';
import { formulaRanges } from '@/lib/sheets/references';
import { describe, expect, it } from 'vitest';

const at = (text: string) => formulaContext(text, text.length);

describe('formula help', () => {
    it('knows the function being typed, the call and argument the caret is in, and when a reference may follow', () => {
        expect(at('=SU').token).toEqual({ start: 1, text: 'SU' });
        expect(at('=SUM(A1, VLO').token?.text).toBe('VLO');
        expect(at('=A1').token).toBeNull();
        expect(at('=IF(A1>2, "x, y", ').call).toEqual({ name: 'IF', arg: 2 });
        expect(at('=SUM(MAX(1,').call).toEqual({ name: 'MAX', arg: 1 });
        expect(at('=SUM(').expectsReference).toBe(true);
        expect(at('=A1+').expectsReference).toBe(true);
        expect(at('=A1').expectsReference).toBe(false);
        expect(at('="abc').call).toBeNull();
        expect(at('plain').token).toBeNull();
    });

    it('suggests matching functions', () => {
        expect(suggest('vloo')).toEqual(['VLOOKUP']);
        expect(suggest('su').slice(0, 2)).toEqual(['SUM', 'SUMIF']);
        expect(suggest('sum')[0]).toBe('SUM');
        expect(closeBrackets('=SUM(A1:A3')).toBe('=SUM(A1:A3)');
        expect(closeBrackets('=SPARKLINE(A1:A3,{"charttype","bar"')).toBe('=SPARKLINE(A1:A3,{"charttype","bar"})');
        expect(closeBrackets('=IF(A1="(x", MAX(1')).toBe('=IF(A1="(x", MAX(1))');
        expect(suggest('SUMI')).toEqual(expect.arrayContaining(['SUMIF', 'SUMIFS']));
    });

    it('finds the ranges a formula refers to on its own sheet', () => {
        expect(formulaRanges('=SUM(A1:B3)+Data!C1+Sheet1!D4+$E$5', 'Sheet1')).toEqual([
            { top: 0, left: 0, bottom: 2, right: 1 },
            { top: 3, left: 3, bottom: 3, right: 3 },
            { top: 4, left: 4, bottom: 4, right: 4 },
        ]);
    });
});
