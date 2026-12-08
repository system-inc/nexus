/*
 * Values made into one line of text as `console.log` makes them, written with only what browsers and Node both have,
 * so code that holds what a command prints can make the same text without `node:util`. It follows `util.format`:
 *
 * - When the first value is a string, each `%` directive in it takes the next value: `%s` as a string, `%d` as a
 *   number, `%i` as an integer, `%f` as a decimal, `%j` as JSON, `%o` and `%O` described, `%c` taken and printed as
 *   nothing, since a terminal has no CSS. `%%` is a single `%`. A directive with no value left stays as written, and
 *   any other `%` and the character after it stay too.
 * - The values left after the directives follow, each after a space: a string as it is, any other value described.
 * - A first string with no other value is printed as it is, `%%` included, as util.format does.
 *
 * A value is described by describeValue, so where it describes differently from util's `inspect` this does too: it
 * opens objects 12 levels deep where console stops at 2, and cuts arrays at 300 items and strings at 4000 characters
 * where console cuts at 100 and 10000; it breaks a value across lines at 72 columns where console fits more on one; an
 * error is its first line and not its whole stack. Beyond describeValue, `%s` describes an object whole where
 * util.format stops below its first level, and `%o` describes as `%O` does, without the hidden keys inspect's
 * `showHidden` adds, like an array's `[length]`.
 */

// Dependencies - Nexus
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { describeValue } from '@nexus/source/text/ValueDescription';

/*
 * The classes the language itself defines, by name, as util.format reads them off the global object before Node adds
 * its own, so a URL, which Node adds, is a string to `%s` and a Map is described.
 */
const languageConstructorNames = new Set([
    'AggregateError',
    'Array',
    'ArrayBuffer',
    'AsyncDisposableStack',
    'BigInt',
    'BigInt64Array',
    'BigUint64Array',
    'Boolean',
    'DataView',
    'Date',
    'DisposableStack',
    'Error',
    'EvalError',
    'FinalizationRegistry',
    'Float16Array',
    'Float32Array',
    'Float64Array',
    'Function',
    'Int16Array',
    'Int32Array',
    'Int8Array',
    'Iterator',
    'Map',
    'Number',
    'Object',
    'Promise',
    'Proxy',
    'RangeError',
    'ReferenceError',
    'RegExp',
    'Set',
    'SharedArrayBuffer',
    'String',
    'SuppressedError',
    'Symbol',
    'SyntaxError',
    'TypeError',
    'URIError',
    'Uint16Array',
    'Uint32Array',
    'Uint8Array',
    'Uint8ClampedArray',
    'WeakMap',
    'WeakRef',
    'WeakSet',
]);

// A number as util.format prints it, with the sign of a negative zero kept, which `String` drops.
function formattedNumber(value: number): string {
    return Object.is(value, -0) ? '-0' : String(value);
}

/*
 * Whether an object turns into a string only as a class of the language's own would turn it, which `%s` describes
 * rather than calls. An object with a `toString` or a `Symbol.toPrimitive` of its own, or one whose nearest
 * prototype holding either was made by a class of the code's own, turns into a string its own way, which `%s` calls.
 */
function hasBuiltInToString(value: object): boolean {
    const hasToString = typeof Reflect.get(value, 'toString') === 'function';
    const hasToPrimitive = typeof Reflect.get(value, Symbol.toPrimitive) === 'function';
    if(!hasToString && !hasToPrimitive) {
        return true;
    }
    // Whether an object holds, as its own, one of the conversions the value has.
    function holdsConversion(candidate: object): boolean {
        return (
            (hasToString && Object.hasOwn(candidate, 'toString')) ||
            (hasToPrimitive && Object.hasOwn(candidate, Symbol.toPrimitive))
        );
    }
    if(holdsConversion(value)) {
        return false;
    }
    let holder = Reflect.getPrototypeOf(value);
    while(holder !== null && !holdsConversion(holder)) {
        holder = Reflect.getPrototypeOf(holder);
    }
    const constructor: unknown =
        holder === null ? undefined : Object.getOwnPropertyDescriptor(holder, 'constructor')?.value;
    if(typeof constructor !== 'function') {
        return false;
    }
    const name: unknown = Reflect.get(constructor, 'name');
    return typeof name === 'string' && languageConstructorNames.has(name);
}

// A value as `%s` prints it: a number or bigint as source writes it, an object described, anything else as a string.
function formattedString(value: unknown): string {
    if(typeof value === 'number') {
        return formattedNumber(value);
    }
    if(typeof value === 'bigint') {
        return `${value}n`;
    }
    if(typeof value === 'object' && value !== null && hasBuiltInToString(value)) {
        return describeValue(value);
    }
    return String(value);
}

// Whether an object can be reached again from inside itself, which is the one TypeError JSON reads as circular.
function holdsItself(value: unknown): boolean {
    // The objects the walk is inside, so meeting one again is the cycle.
    const ancestors: object[] = [];
    function reachesAncestor(member: unknown): boolean {
        if(typeof member !== 'object' || member === null) {
            return false;
        }
        if(ancestors.includes(member)) {
            return true;
        }
        ancestors.push(member);
        const found = Object.values(member).some(reachesAncestor);
        ancestors.pop();
        return found;
    }
    return reachesAncestor(value);
}

/*
 * A value as `%j` prints it: its JSON, `undefined` where JSON has nothing for it, and `[Circular]` for a value that
 * holds itself. Any other refusal throws, as a bigint does, since util.format throws there too.
 */
function formattedJson(value: unknown): string {
    try {
        return String(encodeJson(value));
    }
    catch(error) {
        if(error instanceof TypeError && holdsItself(value)) {
            return '[Circular]';
        }
        throw error;
    }
}

/*
 * A value as `%i` reads it: the integer its text begins with, in hex after `0x` and in decimal otherwise, as
 * `parseInt` reads text it is given no base for.
 */
function parsedInteger(value: unknown): number {
    const text = String(value);
    return Number.parseInt(text, /^\s*[-+]?0x/iu.test(text) ? 16 : 10);
}

// The text a directive's letter makes of its value, or undefined for a letter that is no directive.
function directiveText(letter: string, value: unknown): string | undefined {
    switch(letter) {
        case 's':
            return formattedString(value);
        case 'd':
            if(typeof value === 'bigint') {
                return `${value}n`;
            }
            return typeof value === 'symbol' ? 'NaN' : formattedNumber(Number(value));
        case 'i':
            if(typeof value === 'bigint') {
                return `${value}n`;
            }
            return typeof value === 'symbol' ? 'NaN' : formattedNumber(parsedInteger(value));
        case 'f':
            return typeof value === 'symbol' ? 'NaN' : formattedNumber(Number.parseFloat(String(value)));
        case 'j':
            return formattedJson(value);
        case 'o':
        case 'O':
            return describeValue(value);
        case 'c':
            return '';
        default:
            return undefined;
    }
}

/**
 * Makes values into one line of text as `console.log` prints them, the first string's `%` directives filled from the
 * values after it and the rest joined with spaces, as Node's `util.format` does, without importing anything from Node.
 *
 * @param values The values console.log was given.
 */
export function formatAsConsoleDoes(...values: unknown[]): string {
    const first = values[0];
    let text = '';
    // The index of the next value to print after the directives, and what goes before it.
    let next = 0;
    let separator = '';
    if(typeof first === 'string') {
        if(values.length === 1) {
            return first;
        }
        // Where the template's text not yet copied begins; still 0 when no directive was filled.
        let copiedTo = 0;
        for(let index = 0; index < first.length - 1; index++) {
            if(first.charAt(index) !== '%') {
                continue;
            }
            index++;
            const letter = first.charAt(index);
            if(letter === '%') {
                text += first.slice(copiedTo, index);
                copiedTo = index + 1;
                continue;
            }
            if(next + 1 === values.length) {
                continue;
            }
            const filled = directiveText(letter, values[next + 1]);
            if(filled === undefined) {
                continue;
            }
            next++;
            text += first.slice(copiedTo, index - 1) + filled;
            copiedTo = index + 1;
        }
        if(copiedTo !== 0) {
            next++;
            separator = ' ';
            text += first.slice(copiedTo);
        }
    }
    for(const value of values.slice(next)) {
        text += separator + (typeof value === 'string' ? value : describeValue(value));
        separator = ' ';
    }
    return text;
}
