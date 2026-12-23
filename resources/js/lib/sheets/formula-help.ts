import { HyperFormula } from 'hyperformula';

/** Every function the formula engine knows, for autocomplete. */
export const FUNCTION_NAMES = HyperFormula.getRegisteredFunctionNames('enGB').sort();

/** Arguments and a line of help for the functions people use most; others show their name only. */
export const SIGNATURES: Record<string, { args: string[]; about: string }> = {
    SUM: { args: ['value1', '[value2, …]'], about: 'Adds up numbers and ranges.' },
    AVERAGE: { args: ['value1', '[value2, …]'], about: 'The mean of the numbers.' },
    COUNT: { args: ['value1', '[value2, …]'], about: 'How many values are numbers.' },
    COUNTA: { args: ['value1', '[value2, …]'], about: 'How many values are not empty.' },
    COUNTBLANK: { args: ['range'], about: 'How many cells are empty.' },
    MAX: { args: ['value1', '[value2, …]'], about: 'The largest number.' },
    MIN: { args: ['value1', '[value2, …]'], about: 'The smallest number.' },
    MEDIAN: { args: ['value1', '[value2, …]'], about: 'The middle number.' },
    ROUND: { args: ['value', '[places]'], about: 'Rounds to a number of decimal places.' },
    ROUNDUP: { args: ['value', '[places]'], about: 'Rounds away from zero.' },
    ROUNDDOWN: { args: ['value', '[places]'], about: 'Rounds towards zero.' },
    ABS: { args: ['value'], about: 'The value without its sign.' },
    IF: { args: ['condition', 'value_if_true', '[value_if_false]'], about: 'One value when the condition holds, another when not.' },
    IFS: { args: ['condition1', 'value1', '[condition2, value2, …]'], about: 'The value for the first condition that holds.' },
    IFERROR: { args: ['value', '[value_if_error]'], about: 'A fallback when the value is an error.' },
    AND: { args: ['logical1', '[logical2, …]'], about: 'TRUE when all are true.' },
    OR: { args: ['logical1', '[logical2, …]'], about: 'TRUE when any is true.' },
    NOT: { args: ['logical'], about: 'The opposite.' },
    SUMIF: { args: ['range', 'criterion', '[sum_range]'], about: 'Adds the cells that meet a criterion.' },
    SUMIFS: {
        args: ['sum_range', 'criteria_range1', 'criterion1', '[criteria_range2, criterion2, …]'],
        about: 'Adds cells that meet several criteria.',
    },
    COUNTIF: { args: ['range', 'criterion'], about: 'How many cells meet a criterion.' },
    COUNTIFS: { args: ['criteria_range1', 'criterion1', '[criteria_range2, criterion2, …]'], about: 'How many cells meet several criteria.' },
    AVERAGEIF: { args: ['range', 'criterion', '[average_range]'], about: 'The mean of the cells that meet a criterion.' },
    VLOOKUP: {
        args: ['search_key', 'range', 'index', '[is_sorted]'],
        about: 'Finds a key in the first column and returns a value from the same row.',
    },
    HLOOKUP: {
        args: ['search_key', 'range', 'index', '[is_sorted]'],
        about: 'Finds a key in the first row and returns a value from the same column.',
    },
    XLOOKUP: {
        args: ['search_key', 'lookup_range', 'result_range', '[if_not_found]', '[match_mode]', '[search_mode]'],
        about: 'Finds a key and returns the matching result.',
    },
    INDEX: { args: ['range', 'row', '[column]'], about: 'The value at a row and column of a range.' },
    MATCH: { args: ['search_key', 'range', '[search_type]'], about: 'The position of a key in a range.' },
    CONCATENATE: { args: ['text1', '[text2, …]'], about: 'Joins text together.' },
    TEXTJOIN: { args: ['delimiter', 'ignore_empty', 'text1', '[text2, …]'], about: 'Joins text with a delimiter.' },
    LEFT: { args: ['text', '[count]'], about: 'Characters from the start.' },
    RIGHT: { args: ['text', '[count]'], about: 'Characters from the end.' },
    MID: { args: ['text', 'start', 'count'], about: 'Characters from the middle.' },
    LEN: { args: ['text'], about: 'The number of characters.' },
    TRIM: { args: ['text'], about: 'Removes extra spaces.' },
    UPPER: { args: ['text'], about: 'Converts to capitals.' },
    LOWER: { args: ['text'], about: 'Converts to small letters.' },
    PROPER: { args: ['text'], about: 'Capitalises each word.' },
    SUBSTITUTE: { args: ['text', 'search_for', 'replace_with', '[occurrence]'], about: 'Replaces text within text.' },
    FIND: { args: ['search_for', 'text', '[start]'], about: 'The position of text (case-sensitive).' },
    SEARCH: { args: ['search_for', 'text', '[start]'], about: 'The position of text (ignoring case).' },
    TEXT: { args: ['value', 'format'], about: 'A number shown with a format.' },
    VALUE: { args: ['text'], about: 'Text turned into a number.' },
    TODAY: { args: [], about: 'Today’s date.' },
    NOW: { args: [], about: 'The current date and time.' },
    DATE: { args: ['year', 'month', 'day'], about: 'A date from its parts.' },
    YEAR: { args: ['date'], about: 'The year of a date.' },
    MONTH: { args: ['date'], about: 'The month of a date.' },
    DAY: { args: ['date'], about: 'The day of the month.' },
    WEEKDAY: { args: ['date', '[type]'], about: 'The day of the week as a number.' },
    EDATE: { args: ['start_date', 'months'], about: 'A date a number of months away.' },
    EOMONTH: { args: ['start_date', 'months'], about: 'The last day of a month.' },
    DATEDIF: { args: ['start_date', 'end_date', 'unit'], about: 'The time between two dates.' },
    NETWORKDAYS: { args: ['start_date', 'end_date', '[holidays]'], about: 'Working days between two dates.' },
    PMT: { args: ['rate', 'periods', 'present_value', '[future_value]', '[end_or_beginning]'], about: 'The payment per period of a loan.' },
    SUMPRODUCT: { args: ['array1', '[array2, …]'], about: 'Multiplies arrays and adds the results.' },
    POWER: { args: ['base', 'exponent'], about: 'A number raised to a power.' },
    SQRT: { args: ['value'], about: 'The square root.' },
    MOD: { args: ['dividend', 'divisor'], about: 'The remainder after dividing.' },
    RAND: { args: [], about: 'A random number between 0 and 1.' },
    RANDBETWEEN: { args: ['low', 'high'], about: 'A random whole number in a range.' },
    ISBLANK: { args: ['value'], about: 'TRUE when the cell is empty.' },
    ISNUMBER: { args: ['value'], about: 'TRUE when the value is a number.' },
    ISTEXT: { args: ['value'], about: 'TRUE when the value is text.' },
    SPARKLINE: { args: ['data', '[options]'], about: 'A small chart inside the cell.' },
};

export interface FormulaContext {
    /** A function name being typed, and where it starts. */
    token: { start: number; text: string } | null;
    /** The innermost function call the caret is in, and which argument. */
    call: { name: string; arg: number } | null;
    /** Clicking a cell now inserts its reference, as after "=", "(", "," or an operator. */
    expectsReference: boolean;
}

/** What the caret is in, in a formula being typed. */
export function formulaContext(text: string, caret: number): FormulaContext {
    const empty: FormulaContext = { token: null, call: null, expectsReference: false };
    if (!text.startsWith('=')) return empty;
    const before = text.slice(0, caret);

    // Track strings and open calls from the start.
    const calls: { name: string; arg: number }[] = [];
    let quoted = false;
    for (let i = 1; i < before.length; i++) {
        const char = before[i];
        if (char === '"') quoted = !quoted;
        if (quoted) continue;
        if (char === '(')
            calls.push({
                name:
                    before
                        .slice(0, i)
                        .match(/([A-Za-z][A-Za-z0-9._]*)$/)?.[1]
                        ?.toUpperCase() ?? '',
                arg: 0,
            });
        else if (char === ')') calls.pop();
        else if (char === ',' && calls.length) calls[calls.length - 1].arg++;
    }
    if (quoted) return empty;

    const word = before.match(/(^|[=(,+\-*/^&<>:;\s])([A-Za-z][A-Za-z0-9._]*)$/);
    const token = word && !/^[A-Za-z]{1,3}\d+$/.test(word[2]) ? { start: caret - word[2].length, text: word[2] } : null;
    const call = [...calls].reverse().find((each) => each.name !== '') ?? null;

    return { token, call, expectsReference: /[=(,+\-*/^&<>:;]\s*$/.test(before) };
}

/** Functions whose names start with what's typed: an exact match first, then the common ones, then the shortest. */
export function suggest(prefix: string, limit = 8): string[] {
    const upper = prefix.toUpperCase();
    const rank = (name: string) => (name === upper ? 0 : SIGNATURES[name] ? 1 : 2);
    return FUNCTION_NAMES.filter((name) => name.startsWith(upper))
        .sort((a, b) => rank(a) - rank(b) || a.length - b.length || a.localeCompare(b))
        .slice(0, limit);
}

/** Close the brackets left open when a formula is entered. */
export function closeBrackets(formula: string): string {
    if (!formula.startsWith('=')) return formula;
    const open: string[] = [];
    let quoted = false;
    for (const char of formula) {
        if (char === '"') quoted = !quoted;
        else if (!quoted && (char === '(' || char === '{')) open.push(char === '(' ? ')' : '}');
        else if (!quoted && (char === ')' || char === '}') && open[open.length - 1] === char) open.pop();
    }
    return formula + (quoted ? '"' : '') + open.reverse().join('');
}
