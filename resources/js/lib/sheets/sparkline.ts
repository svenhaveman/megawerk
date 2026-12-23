import { FunctionArgumentType, FunctionPlugin, HyperFormula } from 'hyperformula';

type Args = Parameters<FunctionPlugin['runFunction']>;

/**
 * SPARKLINE(data, [options]) draws a small chart in its cell.
 * The formula engine only needs to accept it (it shows nothing);
 * the grid draws the chart from the formula.
 */
class SparklinePlugin extends FunctionPlugin {
    public static implementedFunctions = {
        SPARKLINE: {
            method: 'sparkline',
            parameters: [{ argumentType: FunctionArgumentType.RANGE }, { argumentType: FunctionArgumentType.RANGE, optionalArg: true }],
        },
    };

    public sparkline(ast: { args: Args[0] }, state: Args[1]) {
        return this.runFunction(ast.args, state, this.metadata('SPARKLINE'), () => '');
    }
}

let registered = false;
export function registerSparkline(): void {
    if (registered) return;
    registered = true;
    HyperFormula.registerFunctionPlugin(SparklinePlugin, { enGB: { SPARKLINE: 'SPARKLINE' } });
}

export interface SparklineSpec {
    /** The data argument, e.g. "A1:A10" or "Data!B2:M2". */
    data: string;
    type: 'line' | 'column' | 'bar' | 'winloss';
    color: string | null;
    negcolor: string | null;
    ymin: number | null;
    ymax: number | null;
}

/** Split a call's arguments at top-level commas, outside strings and brackets. */
function splitArgs(inner: string): string[] {
    const args: string[] = [];
    let depth = 0;
    let quoted = false;
    let current = '';
    for (const char of inner) {
        if (char === '"') quoted = !quoted;
        if (!quoted && (char === '(' || char === '{')) depth++;
        if (!quoted && (char === ')' || char === '}')) depth--;
        if (!quoted && depth === 0 && char === ',') {
            args.push(current.trim());
            current = '';
        } else current += char;
    }
    if (current.trim()) args.push(current.trim());
    return args;
}

/** Read =SPARKLINE(data, {"charttype","column";"color","red"}), or null for other formulas. */
export function parseSparkline(formula: string): SparklineSpec | null {
    const match = formula.match(/^=\s*SPARKLINE\s*\((.*)\)\s*$/is);
    if (!match) return null;
    const [data, options = ''] = splitArgs(match[1]);
    if (!data) return null;
    const settings = new Map<string, string>();
    for (const pair of options.matchAll(/"([a-z]+)"\s*,\s*("?)([^";}]*)\2/gi)) settings.set(pair[1].toLowerCase(), pair[3].trim());
    const type = settings.get('charttype')?.toLowerCase();
    const number = (key: string) => (settings.has(key) && Number.isFinite(Number(settings.get(key))) ? Number(settings.get(key)) : null);
    return {
        data,
        type: type === 'column' || type === 'bar' || type === 'winloss' ? type : 'line',
        color: settings.get('color') ?? null,
        negcolor: settings.get('negcolor') ?? null,
        ymin: number('ymin'),
        ymax: number('ymax'),
    };
}
