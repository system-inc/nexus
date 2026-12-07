/*
 * The one way code states what must be true, in tests and production alike: `Assert`, each assertion checking one claim
 * and failing with a message that says what was expected and what came, in plain words, and `Check`, the same claims
 * answered as values rather than thrown. `Assert.has` checks that a value has what a shape names, and `Shape` makes
 * the matchers a shape may carry where any value of a kind will do.
 *
 * Every failure throws an AssertionError, so a catch can tell a broken claim from an expected failure and rethrow it.
 * In production code an assertion carries its reason, the stated cause the claim is true, which a failure says. In a
 * test the reason is optional, since the case's name says what is being checked.
 *
 * It runs wherever nexus runs, a browser included, so it imports nothing of Node's. Where Node is there, a test runner
 * can listen for every assertion that fails while a piece of work runs (collectAssertionFailures), so a failure that
 * code catches and swallows is still heard.
 */

// Dependencies - Nexus
import { recordIfBug } from '@nexus/source/errors/Bug';
import { describeValue } from '@nexus/source/text/ValueDescription';
import { deepStrictEqual } from '@nexus/source/types/DeepStrictEqual';

// What every assertion throws. Its name tells a broken claim from an error the code meant to throw.
export class AssertionError extends Error {
    // Whether something caught this failure on purpose, to check that an assertion fails, as Assert.throws does. A
    // failure caught and not judged is still heard by whoever was collecting failures when it happened.
    judged = false;

    constructor(message: string) {
        super(message);
        this.name = 'AssertionError';
    }
}

/*
 * Where Node is there, the async context of "a collector is listening": every assertion that fails inside work run
 * by collectAssertionFailures is told to its listener before it throws, however deep in the code it failed and
 * whatever caught it after. Read through process.getBuiltinModule, so no bundle for a browser has a Node module to
 * resolve.
 */
const asyncHooks =
    typeof process === 'object' && typeof process.getBuiltinModule === 'function'
        ? process.getBuiltinModule('node:async_hooks')
        : undefined;
const collectors =
    asyncHooks === undefined ? undefined : new asyncHooks.AsyncLocalStorage<(failure: AssertionError) => void>();

// Runs work with every assertion that fails inside it, and everything it awaits, told to listener as it fails. Where
// Node isn't there, the work runs with nothing told.
export function collectAssertionFailures<Result>(
    listener: (failure: AssertionError) => void,
    work: () => Result,
): Result {
    return collectors === undefined ? work() : collectors.run(listener, work);
}

// Tells the failure to whoever is collecting, then throws it.
function failed(failure: AssertionError): never {
    collectors?.getStore()?.(failure);
    throw failure;
}

// What a thrown error is checked against: its name, its message, or both. A message given as text must equal the error's whole
// message; one given as a pattern must be found in it.
export interface AssertExpectedErrorInterface {
    readonly name?: string;
    readonly message?: string | RegExp;
}

// What a failed result's message is checked against: text it must equal, or a pattern it must match.
export interface AssertExpectedFailureInterface {
    readonly message?: string | RegExp;
}

// A check as a value, in Adamic's host shape: it passed, or it failed saying why.
export type CheckSuccessType = { readonly outcome: 'Success' };
export type CheckFailureType = { readonly outcome: 'Failure'; readonly message: string };
export type CheckType = CheckSuccessType | CheckFailureType;

// A result in Adamic's host shape, as Assert.succeeded and Assert.failed read it: its outcome 'Success' or 'Failure',
// a failure saying why in its message.
export interface AssertResultShapeInterface {
    readonly outcome: string;
}

// A result's shape with room for fields past outcome, so an object literal such as
// { outcome: 'Failure', message: 'no' } is taken without TypeScript refusing its message as an excess property.
interface AssertResultShapeWithFieldsInterface {
    readonly outcome: string;
    readonly [field: string]: unknown;
}

// A result as Check.succeeded and Check.failed take it: a literal with fields past outcome fits the shape with fields,
// and an interface's or a class's value, which carries no index signature, fits the plain shape.
type CheckResultShapeType = AssertResultShapeInterface | AssertResultShapeWithFieldsInterface;

// A collection whose size an assertion reads: text by its length, an array by its length, a set or map by its size.
export type AssertSizedType = string | readonly unknown[] | ReadonlySet<unknown> | ReadonlyMap<unknown, unknown>;

// Any class, abstract ones included, by what its instances are.
export type AssertClassType<Instance> = abstract new (...values: never[]) => Instance;

// The most lines of each side a diff compares; past it, both are shown whole instead, since a quadratic diff of huge
// values would cost more than reading them.
const diffLineLimit = 400;

// The lines of expected and came, each kept, removed or added, by the longest run of lines the two share. Where a line
// is replaced, its removal reads first.
function lineDifference(expectedLines: readonly string[], cameLines: readonly string[]): string[] {
    const rows = expectedLines.length;
    const columns = cameLines.length;
    // shared[row][column] is how many lines the tails from row and column share, read back to front.
    const shared: number[][] = Array.from({ length: rows + 1 }, function() {
        return new Array<number>(columns + 1).fill(0);
    });
    for(let row = rows - 1; row >= 0; row--) {
        for(let column = columns - 1; column >= 0; column--) {
            const below = shared[row + 1]?.[column] ?? 0;
            const right = shared[row]?.[column + 1] ?? 0;
            const diagonal = (shared[row + 1]?.[column + 1] ?? 0) + 1;
            const sharedRow = shared[row];
            if(sharedRow !== undefined) {
                sharedRow[column] = expectedLines[row] === cameLines[column] ? diagonal : Math.max(below, right);
            }
        }
    }
    const lines: string[] = [];
    let row = 0;
    let column = 0;
    while(row < rows || column < columns) {
        const expectedLine = expectedLines[row];
        const cameLine = cameLines[column];
        if(row < rows && column < columns && expectedLine === cameLine) {
            lines.push(`  ${expectedLine ?? ''}`);
            row++;
            column++;
        }
        else if(
            column < columns &&
            (row === rows || (shared[row]?.[column + 1] ?? 0) > (shared[row + 1]?.[column] ?? 0))
        ) {
            lines.push(`+ ${cameLine ?? ''}`);
            column++;
        }
        else {
            lines.push(`- ${expectedLine ?? ''}`);
            row++;
        }
    }
    return lines;
}

// The failure text for two values that should have been equal: both on a line of their own when they're short, and a
// line diff when either spans lines.
function differenceText(expected: unknown, came: unknown): string {
    const expectedText = describeValue(expected);
    const cameText = describeValue(came);
    if(expectedText === cameText) {
        // Equal in print but not in value: a prototype, or a property the description doesn't show.
        return `expected: ${expectedText}\ncame:     ${cameText}\nThey print the same but differ, by prototype or by a property that doesn't print.`;
    }
    const expectedLines = expectedText.split('\n');
    const cameLines = cameText.split('\n');
    if(expectedLines.length === 1 && cameLines.length === 1) {
        return `expected: ${expectedText}\ncame:     ${cameText}`;
    }
    if(expectedLines.length > diffLineLimit || cameLines.length > diffLineLimit) {
        return `expected:\n${expectedText}\ncame:\n${cameText}`;
    }
    return `(- expected, + came)\n${lineDifference(expectedLines, cameLines).join('\n')}`;
}

// Who checked: Check answers a failure as a value, Assert throws it, and each failure says which.
type CheckerType = 'Check' | 'Assert';

const checkSuccess: CheckType = { outcome: 'Success' };

// A failure, its headline in the words of what checked it, with the reason on a line of its own after the headline
// when there is one.
function checkFailure(headline: string, details: string | undefined, reason: string | undefined): CheckFailureType {
    const reasonLine = reason === undefined ? '' : `\nreason: ${reason}`;
    const detailLines = details === undefined ? '' : `\n${details}`;
    return { outcome: 'Failure', message: `${headline}${reasonLine}${detailLines}` };
}

// Throws a check's failure, recorded with whoever is collecting.
function throwIfFailed(check: CheckType): void {
    if(check.outcome === 'Failure') {
        failed(new AssertionError(check.message));
    }
}

// Throws a failure worded as a check's is, for the assertions that answer more than a check.
function failWith(headline: string, details: string | undefined, reason: string | undefined): never {
    return failed(new AssertionError(checkFailure(headline, details, reason).message));
}

// The size of a sized collection: a text's or an array's length, a set's or a map's size.
function sizeOf(collection: AssertSizedType): number {
    if(typeof collection === 'string') {
        return collection.length;
    }
    // An array has a length and a set or map a size, which tells them apart without narrowing through Array.isArray.
    return 'length' in collection ? collection.length : collection.size;
}

// A size with its unit, singular for one: "1 item", "3 characters".
function sizeWords(collection: AssertSizedType, size: number): string {
    const unit = typeof collection === 'string' ? 'character' : 'item';
    return `${String(size)} ${unit}${size === 1 ? '' : 's'}`;
}

// A noun with its article, as a reader says it: "a Date", "an Error". A capital U opens on a "you" sound in the names
// classes carry (Uint8Array, URL), so it takes "a".
function withArticle(noun: string): string {
    return `${/^(?:[aeio]|u)/iu.test(noun) && !noun.startsWith('U') ? 'an' : 'a'} ${noun}`;
}

// A value's kind as a reader names it: null or undefined as itself, else its class's name or its type, with its article.
function kindOf(value: unknown): string {
    if(value === null || value === undefined) {
        return String(value);
    }
    if(typeof value === 'object') {
        const prototype: unknown = Object.getPrototypeOf(value);
        const constructor: unknown = prototype === null ? undefined : Reflect.get(Object(prototype), 'constructor');
        const name: unknown = typeof constructor === 'function' ? Reflect.get(constructor, 'name') : undefined;
        return withArticle(typeof name === 'string' && name !== '' ? name : 'object');
    }
    return withArticle(typeof value);
}

// A thrown value's own string property, or undefined when it has none, read without assuming the value is an Error.
function stringProperty(value: unknown, property: 'name' | 'message'): string | undefined {
    if((typeof value !== 'object' && typeof value !== 'function') || value === null) {
        return undefined;
    }
    const found: unknown = Reflect.get(value, property);
    return typeof found === 'string' ? found : undefined;
}

// Whether a value is a promise or any other thenable, read without assuming its shape.
function isThenable(value: unknown): boolean {
    if((typeof value !== 'object' && typeof value !== 'function') || value === null) {
        return false;
    }
    return typeof Reflect.get(value, 'then') === 'function';
}

// Whether text matches an expected message: equal to it when given as text, containing a match when given as a pattern.
function messageMatches(message: string, expected: string | RegExp): boolean {
    return typeof expected === 'string' ? message === expected : message.search(expected) !== -1;
}

function messageDifference(expected: string | RegExp, message: string): string {
    const wanted = typeof expected === 'string' ? 'expected' : 'pattern';
    return `${wanted}: ${describeValue(expected)}\ncame:     ${describeValue(message)}`;
}

/*
 * Shapes: what Assert.has checks a value against. A shape names part of a value: the value must have every key the
 * shape names, deeply, and keys the shape doesn't name are ignored. An array in a shape must match in length, item by
 * item. A matcher from Shape stands in for a value where any value of a kind, or text matching a pattern, will do.
 * Matchers are a closed set: each one Shape makes is kept here, so an object that only looks like one, such as a
 * matcher left over from another test library, is refused by name rather than compared as a plain value.
 */

// The classes Shape.any takes: any class, and the primitives' own functions, BigInt and Symbol among them though
// neither can be called with new.
export type AssertAnyKindType = AssertClassType<unknown> | BigIntConstructor | SymbolConstructor;

// A matcher, as a shape carries one. Its one field says which matcher it is, for a failure that prints the shape.
export interface AssertShapeMatcherInterface {
    readonly matcher: string;
}

// A shape for a value of type Value: the value itself, a matcher, or, for an array or object, a shape for each item
// or for any of its keys.
export type AssertShapeType<Value> =
    | Value
    | AssertShapeMatcherInterface
    | (Value extends readonly (infer Item)[]
          ? readonly AssertShapeType<Item>[]
          : Value extends object
            ? { readonly [Key in keyof Value]?: AssertShapeType<Value[Key]> }
            : never);

// What each matcher checks a value for.
type ShapeMatcherRuleType =
    | { readonly kind: 'Any'; readonly type: AssertAnyKindType }
    | { readonly kind: 'Matches'; readonly pattern: RegExp }
    | { readonly kind: 'ContainsPart'; readonly part: string }
    | { readonly kind: 'ContainsItems'; readonly items: readonly unknown[] }
    | { readonly kind: 'Has'; readonly shape: object }
    | { readonly kind: 'Exactly'; readonly value: unknown };

// Every matcher Shape made, with its rule. Only an object found here is a matcher.
const shapeMatcherRules = new WeakMap<object, ShapeMatcherRuleType>();

function shapeMatcher(description: string, rule: ShapeMatcherRuleType): AssertShapeMatcherInterface {
    const matcher: AssertShapeMatcherInterface = Object.freeze({ matcher: description });
    shapeMatcherRules.set(matcher, rule);
    return matcher;
}

// The matchers a shape may carry, named as Assert's own checks are, as one object so a shape reads
// `Shape.any(String)`.
export interface ShapeInterface {
    // Any value of the kind: for String, Number, Boolean, BigInt, Symbol and Function, a primitive of that type or a
    // boxed one; for Object, any object but null; for any other class, an instance of it.
    readonly any: (type: AssertAnyKindType) => AssertShapeMatcherInterface;
    // Text in which the pattern is found, as Assert.matches reads it.
    readonly matches: (pattern: RegExp) => AssertShapeMatcherInterface;
    // Text containing the part, or an array containing at least these items in any order, each compared exactly as
    // Shape.exactly compares, as Assert.contains reads a text or a collection.
    readonly contains: (partOrItems: string | readonly unknown[]) => AssertShapeMatcherInterface;
    // A value that has what the shape names, keys it doesn't name ignored, even inside Shape.exactly or an item of
    // Shape.contains.
    readonly has: (shape: object) => AssertShapeMatcherInterface;
    // The value exactly, every key named on both sides, as Assert.equal compares it, with matchers inside it read.
    readonly exactly: (value: unknown) => AssertShapeMatcherInterface;
}

export const Shape: ShapeInterface = {
    any: function(type: AssertAnyKindType): AssertShapeMatcherInterface {
        return shapeMatcher(`Shape.any(${type.name})`, { kind: 'Any', type });
    },
    matches: function(pattern: RegExp): AssertShapeMatcherInterface {
        return shapeMatcher(`Shape.matches(${String(pattern)})`, { kind: 'Matches', pattern });
    },
    contains: function(partOrItems: string | readonly unknown[]): AssertShapeMatcherInterface {
        const description = `Shape.contains(${describeValue(partOrItems)})`;
        return typeof partOrItems === 'string'
            ? shapeMatcher(description, { kind: 'ContainsPart', part: partOrItems })
            : shapeMatcher(description, { kind: 'ContainsItems', items: partOrItems });
    },
    has: function(shape: object): AssertShapeMatcherInterface {
        return shapeMatcher(`Shape.has(${describeValue(shape)})`, { kind: 'Has', shape });
    },
    exactly: function(value: unknown): AssertShapeMatcherInterface {
        return shapeMatcher(`Shape.exactly(${describeValue(value)})`, { kind: 'Exactly', value });
    },
};

// How a shape is read where it stands: as what the value has, keys it doesn't name ignored, or exactly.
type ShapeModeType = 'Shape' | 'Exactly';

// The keys from the value at the top down to where the value stopped having what the shape names.
type ShapePathType = readonly (string | number | symbol)[];

// Where the walk stands: the path to here, and the shape objects it is inside, so a shape that contains itself ends the
// walk rather than walking forever.
interface ShapePlaceInterface {
    readonly path: ShapePathType;
    readonly shapes: readonly object[];
}

// Where the value stopped having what the shape names, what went wrong there, and the values that show it.
interface ShapeMismatchInterface {
    readonly path: ShapePathType;
    readonly problem: string;
    readonly details: string | undefined;
}

// A key as code reads it after a value: .name, ["a key"], [0], [Symbol(key)].
const identifierPattern = /^[A-Za-z_$][\w$]*$/u;

function pathText(path: ShapePathType): string {
    let text = 'value';
    for(const key of path) {
        if(typeof key === 'number' || typeof key === 'symbol') {
            text += `[${String(key)}]`;
        }
        else {
            text += identifierPattern.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
        }
    }
    return text;
}

// The object a value is, or undefined for a primitive or null. A function is an object here, since it has keys.
function objectOf(value: unknown): object | undefined {
    if((typeof value === 'object' && value !== null) || typeof value === 'function') {
        return value;
    }
    return undefined;
}

function matcherRuleOf(value: unknown): ShapeMatcherRuleType | undefined {
    const object = objectOf(value);
    return object === undefined ? undefined : shapeMatcherRules.get(object);
}

// Whether an object is another library's matcher: Jest's and Vitest's carry asymmetricMatch, or Jest's mark.
function isForeignMatcher(object: object): boolean {
    return (
        typeof Reflect.get(object, 'asymmetricMatch') === 'function' ||
        Reflect.get(object, '$$typeof') === Symbol.for('jest.asymmetricMatcher')
    );
}

// An object's own enumerable string and symbol keys, the keys a shape names.
function shapeKeys(object: object): (string | symbol)[] {
    const keys: (string | symbol)[] = Object.keys(object);
    for(const symbol of Object.getOwnPropertySymbols(object)) {
        if(Object.prototype.propertyIsEnumerable.call(object, symbol)) {
            keys.push(symbol);
        }
    }
    return keys;
}

// Whether a value in a shape is compared whole, by Assert.equal's rules, rather than key by key: a value whose
// meaning isn't in its own keys, such as a Date, a Map or bytes.
function comparedWhole(object: object): boolean {
    return (
        object instanceof Date ||
        object instanceof RegExp ||
        object instanceof Error ||
        object instanceof Map ||
        object instanceof Set ||
        object instanceof WeakMap ||
        object instanceof WeakSet ||
        object instanceof ArrayBuffer ||
        ArrayBuffer.isView(object) ||
        object instanceof Number ||
        object instanceof String ||
        object instanceof Boolean ||
        (typeof URL === 'function' && object instanceof URL)
    );
}

// Whether a value contains a matcher, Shape's or another library's, anywhere inside it. Bytes contain none. The objects
// it is inside are carried down, so a cycle ends the walk.
function containsMatcher(value: unknown, ancestors: readonly object[]): boolean {
    const object = objectOf(value);
    if(object === undefined || ArrayBuffer.isView(object) || ancestors.includes(object)) {
        return false;
    }
    if(shapeMatcherRules.has(object) || isForeignMatcher(object)) {
        return true;
    }
    const inside = [...ancestors, object];
    if(object instanceof Map) {
        const entries: Iterable<readonly [unknown, unknown]> = object;
        for(const entry of entries) {
            if(containsMatcher(entry[0], inside) || containsMatcher(entry[1], inside)) {
                return true;
            }
        }
        return false;
    }
    if(object instanceof Set) {
        const members: Iterable<unknown> = object;
        for(const member of members) {
            if(containsMatcher(member, inside)) {
                return true;
            }
        }
        return false;
    }
    for(const key of shapeKeys(object)) {
        if(containsMatcher(Reflect.get(object, key), inside)) {
            return true;
        }
    }
    return false;
}

function shapeMismatch(path: ShapePathType, problem: string, details: string | undefined): ShapeMismatchInterface {
    return { path, problem, details };
}

// A value compared with a shape value that contains no matcher, by Assert.equal's rules.
function isEqualAt(actual: unknown, expected: unknown, place: ShapePlaceInterface): ShapeMismatchInterface | undefined {
    if(deepStrictEqual(actual, expected)) {
        return undefined;
    }
    return shapeMismatch(place.path, 'the values differ', differenceText(expected, actual));
}

// A value compared whole, which a matcher inside can't be read in, so one there is refused rather than compared.
function isWholeAt(actual: unknown, shape: object, place: ShapePlaceInterface): ShapeMismatchInterface | undefined {
    if(containsMatcher(shape, [])) {
        return shapeMismatch(
            place.path,
            `the shape has a matcher inside ${kindOf(shape)}, which is compared whole and can't read one`,
            `shape: ${describeValue(shape)}`,
        );
    }
    return isEqualAt(actual, shape, place);
}

function notAnObject(actual: unknown, place: ShapePlaceInterface): ShapeMismatchInterface {
    return shapeMismatch(place.path, `expected an object, came ${kindOf(actual)}`, `came: ${describeValue(actual)}`);
}

function notAnArray(actual: unknown, place: ShapePlaceInterface): ShapeMismatchInterface {
    return shapeMismatch(place.path, `expected an array, came ${kindOf(actual)}`, `came: ${describeValue(actual)}`);
}

// The place one key or index further in, inside one more shape object.
function placeAt(place: ShapePlaceInterface, key: string | number | symbol, shape: object): ShapePlaceInterface {
    return { path: [...place.path, key], shapes: [...place.shapes, shape] };
}

// An array compared with an array in a shape: the same length, each item read in the mode the shape is read in.
function hasArray(
    actual: unknown,
    shape: readonly unknown[],
    place: ShapePlaceInterface,
    mode: ShapeModeType,
): ShapeMismatchInterface | undefined {
    if(!Array.isArray(actual)) {
        return notAnArray(actual, place);
    }
    const actualLength: number = actual.length;
    if(actualLength !== shape.length) {
        return shapeMismatch(
            place.path,
            `the array has ${String(actualLength)} item${actualLength === 1 ? '' : 's'}, not ${String(shape.length)}`,
            `expected: ${describeValue(shape)}\ncame:     ${describeValue(actual)}`,
        );
    }
    for(let index = 0; index < shape.length; index++) {
        const item: unknown = Reflect.get(actual, index);
        const mismatch = hasIn(mode, item, shape[index], placeAt(place, index, shape));
        if(mismatch !== undefined) {
            return mismatch;
        }
    }
    return undefined;
}

// An object's key compared with the shape's value for it: missing, or read in the mode the shape is read in.
function hasKey(
    actual: object,
    shape: object,
    key: string | symbol,
    place: ShapePlaceInterface,
    mode: ShapeModeType,
): ShapeMismatchInterface | undefined {
    const keyPlace = placeAt(place, key, shape);
    const expected: unknown = Reflect.get(shape, key);
    // A shape finds a key wherever the value has it, a getter on its class included; an exact shape, only among the
    // value's own keys, as Assert.equal reads them.
    const present =
        mode === 'Shape' ? Reflect.has(actual, key) : Object.prototype.propertyIsEnumerable.call(actual, key);
    if(!present) {
        return shapeMismatch(
            keyPlace.path,
            'the key is missing',
            `expected: ${describeValue(expected)}\nin:       ${describeValue(actual)}`,
        );
    }
    return hasIn(mode, Reflect.get(actual, key), expected, keyPlace);
}

// Whether a value is of the kind Shape.any names.
function isAnyOf(type: AssertAnyKindType, value: unknown): boolean {
    if(type === String) {
        return typeof value === 'string' || value instanceof String;
    }
    if(type === Number) {
        return typeof value === 'number' || value instanceof Number;
    }
    if(type === Boolean) {
        return typeof value === 'boolean' || value instanceof Boolean;
    }
    if(type === BigInt) {
        return typeof value === 'bigint' || value instanceof BigInt;
    }
    if(type === Symbol) {
        return typeof value === 'symbol' || value instanceof Symbol;
    }
    if(type === Function) {
        return typeof value === 'function';
    }
    if(type === Object) {
        return typeof value === 'object' && value !== null;
    }
    return value instanceof type;
}

// An array containing at least the items, in any order, each found by an item it contains exactly.
function containsItems(
    items: readonly unknown[],
    actual: unknown,
    place: ShapePlaceInterface,
): ShapeMismatchInterface | undefined {
    if(!Array.isArray(actual)) {
        return notAnArray(actual, place);
    }
    const candidates: readonly unknown[] = actual;
    for(const item of items) {
        const found = candidates.some(function(candidate) {
            return hasExactly(candidate, item, place) === undefined;
        });
        if(!found) {
            return shapeMismatch(
                place.path,
                'the array contains no item like one the shape wants',
                `item:  ${describeValue(item)}\narray: ${describeValue(actual)}`,
            );
        }
    }
    return undefined;
}

// A matcher's rule checked against a value.
function hasMatcherRule(
    rule: ShapeMatcherRuleType,
    actual: unknown,
    place: ShapePlaceInterface,
): ShapeMismatchInterface | undefined {
    switch(rule.kind) {
        case 'Any':
            return isAnyOf(rule.type, actual)
                ? undefined
                : shapeMismatch(
                      place.path,
                      `expected any ${rule.type.name}, came ${kindOf(actual)}`,
                      `came: ${describeValue(actual)}`,
                  );
        case 'Matches':
            if(typeof actual === 'string' && actual.search(rule.pattern) !== -1) {
                return undefined;
            }
            return shapeMismatch(
                place.path,
                typeof actual === 'string'
                    ? "the pattern isn't in the text"
                    : `expected text matching a pattern, came ${kindOf(actual)}`,
                `pattern: ${String(rule.pattern)}\ncame:    ${describeValue(actual)}`,
            );
        case 'ContainsPart':
            if(typeof actual === 'string' && actual.includes(rule.part)) {
                return undefined;
            }
            return shapeMismatch(
                place.path,
                typeof actual === 'string'
                    ? "the text doesn't contain the part"
                    : `expected text containing a part, came ${kindOf(actual)}`,
                `part: ${describeValue(rule.part)}\ncame: ${describeValue(actual)}`,
            );
        case 'ContainsItems':
            return containsItems(rule.items, actual, place);
        case 'Has':
            return hasShape(actual, rule.shape, place);
        case 'Exactly':
            return hasExactly(actual, rule.value, place);
        default: {
            // Every rule has its case, so a rule added without one doesn't compile here.
            const unknownRule: never = rule;
            return shapeMismatch(place.path, 'the shape has a matcher with no rule', describeValue(unknownRule));
        }
    }
}

function hasIn(
    mode: ShapeModeType,
    actual: unknown,
    shape: unknown,
    place: ShapePlaceInterface,
): ShapeMismatchInterface | undefined {
    return mode === 'Shape' ? hasShape(actual, shape, place) : hasExactly(actual, shape, place);
}

/*
 * What a shape object is, where the walk reads it: a matcher, a value compared by Assert.equal's rules (a primitive,
 * a function, or a shape the walk is already inside), another library's matcher, an array, a value compared whole,
 * or an object read key by key.
 */
type ShapeReadingType =
    | { readonly kind: 'Matcher'; readonly rule: ShapeMatcherRuleType }
    | { readonly kind: 'Equal' }
    | { readonly kind: 'Foreign'; readonly shape: object }
    | { readonly kind: 'Array'; readonly items: readonly unknown[] }
    | { readonly kind: 'Whole'; readonly shape: object }
    | { readonly kind: 'Keyed'; readonly shape: object };

function shapeReading(shape: unknown, place: ShapePlaceInterface): ShapeReadingType {
    const rule = matcherRuleOf(shape);
    if(rule !== undefined) {
        return { kind: 'Matcher', rule };
    }
    const shapeObject = objectOf(shape);
    if(shapeObject === undefined || typeof shapeObject === 'function' || place.shapes.includes(shapeObject)) {
        return { kind: 'Equal' };
    }
    if(isForeignMatcher(shapeObject)) {
        return { kind: 'Foreign', shape: shapeObject };
    }
    if(Array.isArray(shapeObject)) {
        const items: readonly unknown[] = shapeObject;
        return { kind: 'Array', items };
    }
    return comparedWhole(shapeObject) ? { kind: 'Whole', shape: shapeObject } : { kind: 'Keyed', shape: shapeObject };
}

function foreignMatcherMismatch(shape: object, place: ShapePlaceInterface): ShapeMismatchInterface {
    return shapeMismatch(
        place.path,
        "the shape has a matcher Shape doesn't know, such as another test library's",
        `shape: ${describeValue(shape)}`,
    );
}

// Whether a value has what a shape names: every key the shape names, deeply, and keys it doesn't name ignored.
function hasShape(actual: unknown, shape: unknown, place: ShapePlaceInterface): ShapeMismatchInterface | undefined {
    const reading = shapeReading(shape, place);
    switch(reading.kind) {
        case 'Matcher':
            return hasMatcherRule(reading.rule, actual, place);
        case 'Equal':
            return isEqualAt(actual, shape, place);
        case 'Foreign':
            return foreignMatcherMismatch(reading.shape, place);
        case 'Array':
            return hasArray(actual, reading.items, place, 'Shape');
        case 'Whole':
            return isWholeAt(actual, reading.shape, place);
        case 'Keyed': {
            const actualObject = objectOf(actual);
            if(actualObject === undefined) {
                return notAnObject(actual, place);
            }
            for(const key of shapeKeys(reading.shape)) {
                const mismatch = hasKey(actualObject, reading.shape, key, place, 'Shape');
                if(mismatch !== undefined) {
                    return mismatch;
                }
            }
            return undefined;
        }
        default: {
            // Every reading has its case, so a reading added without one doesn't compile here.
            const unknownReading: never = reading;
            return shapeMismatch(place.path, 'the shape is of no kind the walk reads', describeValue(unknownReading));
        }
    }
}

// An object compared exactly with an object in a shape: the same prototype, the same own keys, each exact.
function hasKeysExactly(
    actual: unknown,
    shape: object,
    place: ShapePlaceInterface,
): ShapeMismatchInterface | undefined {
    const actualObject = objectOf(actual);
    if(actualObject === undefined) {
        return notAnObject(actual, place);
    }
    if(Object.getPrototypeOf(actualObject) !== Object.getPrototypeOf(shape)) {
        return shapeMismatch(
            place.path,
            `expected ${kindOf(shape)}, came ${kindOf(actualObject)}`,
            `came: ${describeValue(actual)}`,
        );
    }
    const expectedKeys = shapeKeys(shape);
    for(const key of shapeKeys(actualObject)) {
        if(!expectedKeys.includes(key)) {
            return shapeMismatch(
                [...place.path, key],
                "the key is one the exact shape doesn't name",
                `came: ${describeValue(Reflect.get(actualObject, key))}`,
            );
        }
    }
    for(const key of expectedKeys) {
        const mismatch = hasKey(actualObject, shape, key, place, 'Exactly');
        if(mismatch !== undefined) {
            return mismatch;
        }
    }
    return undefined;
}

/*
 * Whether a value is exactly the shape, as Assert.equal compares, with any matchers inside the shape read where they
 * stand. The walk goes key by key to name where the two part. Where the shape contains no matcher, Assert.equal's own rules have
 * the last word, so a difference the walk can't see, such as a hole against an undefined, still fails, here.
 */
function hasExactly(actual: unknown, shape: unknown, place: ShapePlaceInterface): ShapeMismatchInterface | undefined {
    const readsMatchers = containsMatcher(shape, []);
    if(!readsMatchers && deepStrictEqual(actual, shape)) {
        return undefined;
    }
    const reading = shapeReading(shape, place);
    let mismatch: ShapeMismatchInterface | undefined;
    switch(reading.kind) {
        case 'Matcher':
            return hasMatcherRule(reading.rule, actual, place);
        case 'Equal':
            return isEqualAt(actual, shape, place);
        case 'Foreign':
            return foreignMatcherMismatch(reading.shape, place);
        case 'Whole':
            return isWholeAt(actual, reading.shape, place);
        case 'Array':
            mismatch = hasArray(actual, reading.items, place, 'Exactly');
            break;
        case 'Keyed':
            mismatch = hasKeysExactly(actual, reading.shape, place);
            break;
        default: {
            // Every reading has its case, so a reading added without one doesn't compile here.
            const unknownReading: never = reading;
            return shapeMismatch(place.path, 'the shape is of no kind the walk reads', describeValue(unknownReading));
        }
    }
    if(mismatch !== undefined || readsMatchers) {
        return mismatch;
    }
    return isEqualAt(actual, shape, place);
}

// The checks, each a function of who checked; Check and Assert are both built from these.

function checkTrue(checker: CheckerType, condition: boolean, reason?: string): CheckType {
    return condition ? checkSuccess : checkFailure(`${checker}.true failed: the condition is false`, undefined, reason);
}

function checkFalse(checker: CheckerType, condition: boolean, reason?: string): CheckType {
    return condition ? checkFailure(`${checker}.false failed: the condition is true`, undefined, reason) : checkSuccess;
}

function checkExists(checker: CheckerType, value: unknown, reason?: string): CheckType {
    if(value !== null && value !== undefined) {
        return checkSuccess;
    }
    return checkFailure(`${checker}.exists failed: the value is ${String(value)}`, undefined, reason);
}

function checkMissing(checker: CheckerType, value: unknown, reason?: string): CheckType {
    if(value === null || value === undefined) {
        return checkSuccess;
    }
    return checkFailure(`${checker}.missing failed: the value exists`, `came: ${describeValue(value)}`, reason);
}

function checkEqual<Value>(checker: CheckerType, actual: Value, expected: Value, reason?: string): CheckType {
    if(deepStrictEqual(actual, expected)) {
        return checkSuccess;
    }
    return checkFailure(`${checker}.equal failed: the values differ`, differenceText(expected, actual), reason);
}

function checkNotEqual<Value>(checker: CheckerType, actual: Value, unexpected: Value, reason?: string): CheckType {
    if(!deepStrictEqual(actual, unexpected)) {
        return checkSuccess;
    }
    return checkFailure(`${checker}.notEqual failed: the values are equal`, `both: ${describeValue(actual)}`, reason);
}

function checkSame<Value>(checker: CheckerType, actual: Value, expected: Value, reason?: string): CheckType {
    if(Object.is(actual, expected)) {
        return checkSuccess;
    }
    const equalNotSame = deepStrictEqual(actual, expected);
    return checkFailure(
        `${checker}.same failed: ${equalNotSame ? 'the values are equal but not the very same' : 'the values differ'}`,
        equalNotSame ? `both: ${describeValue(actual)}` : differenceText(expected, actual),
        reason,
    );
}

function checkNotSame<Value>(checker: CheckerType, actual: Value, unexpected: Value, reason?: string): CheckType {
    if(!Object.is(actual, unexpected)) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.notSame failed: both are the very same value`,
        `both: ${describeValue(actual)}`,
        reason,
    );
}

function checkInstanceOf<Instance>(
    checker: CheckerType,
    value: unknown,
    type: AssertClassType<Instance>,
    reason?: string,
): CheckType {
    if(value instanceof type) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.instanceOf failed: the value is ${kindOf(value)}, not ${withArticle(type.name)}`,
        `came: ${describeValue(value)}`,
        reason,
    );
}

function checkOneOf<Value>(checker: CheckerType, value: Value, allowed: readonly Value[], reason?: string): CheckType {
    for(const candidate of allowed) {
        if(deepStrictEqual(value, candidate)) {
            return checkSuccess;
        }
    }
    return checkFailure(
        `${checker}.oneOf failed: the value is none of those allowed`,
        `allowed: ${describeValue(allowed)}\ncame:    ${describeValue(value)}`,
        reason,
    );
}

function checkCount(checker: CheckerType, collection: AssertSizedType, count: number, reason?: string): CheckType {
    const size = sizeOf(collection);
    if(size === count) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.count failed: it has ${sizeWords(collection, size)}, not ${String(count)}`,
        `collection: ${describeValue(collection)}`,
        reason,
    );
}

function checkEmpty(checker: CheckerType, collection: AssertSizedType, reason?: string): CheckType {
    const size = sizeOf(collection);
    if(size === 0) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.empty failed: it has ${sizeWords(collection, size)}`,
        `collection: ${describeValue(collection)}`,
        reason,
    );
}

function checkNotEmpty(checker: CheckerType, collection: AssertSizedType, reason?: string): CheckType {
    return sizeOf(collection) > 0
        ? checkSuccess
        : checkFailure(`${checker}.notEmpty failed: it is empty`, undefined, reason);
}

function checkContains<Item>(
    checker: CheckerType,
    collection: string | Iterable<Item>,
    item: string | Item,
    reason?: string,
): CheckType {
    if(typeof collection === 'string') {
        if(typeof item === 'string' && collection.includes(item)) {
            return checkSuccess;
        }
        return checkFailure(
            `${checker}.contains failed: the text doesn't contain the part`,
            `part: ${describeValue(item)}\ntext: ${describeValue(collection)}`,
            reason,
        );
    }
    for(const member of collection) {
        if(deepStrictEqual(member, item)) {
            return checkSuccess;
        }
    }
    return checkFailure(
        `${checker}.contains failed: the collection doesn't contain the item`,
        `item:       ${describeValue(item)}\ncollection: ${describeValue(collection)}`,
        reason,
    );
}

function checkDoesNotContain<Item>(
    checker: CheckerType,
    collection: string | Iterable<Item>,
    item: string | Item,
    reason?: string,
): CheckType {
    if(typeof collection === 'string') {
        if(typeof item === 'string' && collection.includes(item)) {
            return checkFailure(
                `${checker}.doesNotContain failed: the text contains the part`,
                `part: ${describeValue(item)}\ntext: ${describeValue(collection)}`,
                reason,
            );
        }
        return checkSuccess;
    }
    for(const member of collection) {
        if(deepStrictEqual(member, item)) {
            return checkFailure(
                `${checker}.doesNotContain failed: the collection contains the item`,
                `item:       ${describeValue(item)}\ncollection: ${describeValue(collection)}`,
                reason,
            );
        }
    }
    return checkSuccess;
}

function checkAtLeast<Value extends number | bigint>(
    checker: CheckerType,
    value: Value,
    bound: Value,
    reason?: string,
): CheckType {
    if(value >= bound) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.atLeast failed: ${String(value)} is below ${String(bound)}`,
        `at least: ${String(bound)}\ncame:     ${String(value)}`,
        reason,
    );
}

function checkAtMost<Value extends number | bigint>(
    checker: CheckerType,
    value: Value,
    bound: Value,
    reason?: string,
): CheckType {
    if(value <= bound) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.atMost failed: ${String(value)} is above ${String(bound)}`,
        `at most: ${String(bound)}\ncame:    ${String(value)}`,
        reason,
    );
}

function checkBetween<Value extends number | bigint>(
    checker: CheckerType,
    value: Value,
    low: Value,
    high: Value,
    reason?: string,
): CheckType {
    if(value >= low && value <= high) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.between failed: ${String(value)} is ${value < low ? 'below' : value > high ? 'above' : 'outside'} ${String(low)} to ${String(high)}`,
        `between: ${String(low)} and ${String(high)}, both included\ncame:    ${String(value)}`,
        reason,
    );
}

function checkNear(
    checker: CheckerType,
    actual: number,
    expected: number,
    tolerance: number,
    reason?: string,
): CheckType {
    const difference = Math.abs(actual - expected);
    if(difference <= tolerance) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.near failed: ${String(actual)} is ${String(difference)} from ${String(expected)}, past ${String(tolerance)}`,
        `expected: ${String(expected)}, give or take ${String(tolerance)}\ncame:     ${String(actual)}`,
        reason,
    );
}

function checkMatches(checker: CheckerType, text: string, pattern: RegExp, reason?: string): CheckType {
    if(text.search(pattern) !== -1) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.matches failed: the pattern isn't in the text`,
        `pattern: ${String(pattern)}\ntext:    ${describeValue(text)}`,
        reason,
    );
}

function checkDoesNotMatch(checker: CheckerType, text: string, pattern: RegExp, reason?: string): CheckType {
    if(text.search(pattern) === -1) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.doesNotMatch failed: the pattern is in the text`,
        `pattern: ${String(pattern)}\ntext:    ${describeValue(text)}`,
        reason,
    );
}

function checkStartsWith(checker: CheckerType, text: string, part: string, reason?: string): CheckType {
    if(text.startsWith(part)) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.startsWith failed: the text doesn't start with the part`,
        `part: ${describeValue(part)}\ntext: ${describeValue(text)}`,
        reason,
    );
}

function checkEndsWith(checker: CheckerType, text: string, part: string, reason?: string): CheckType {
    if(text.endsWith(part)) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.endsWith failed: the text doesn't end with the part`,
        `part: ${describeValue(part)}\ntext: ${describeValue(text)}`,
        reason,
    );
}

function checkHas(checker: CheckerType, actual: unknown, shape: unknown, reason?: string): CheckType {
    const mismatch = hasShape(actual, shape, { path: [], shapes: [] });
    if(mismatch === undefined) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.has failed: at ${pathText(mismatch.path)}, ${mismatch.problem}`,
        mismatch.details,
        reason,
    );
}

// The message a failed result carries, or undefined when it carries none.
function resultMessage(result: AssertResultShapeInterface): string | undefined {
    const message: unknown = Reflect.get(result, 'message');
    return typeof message === 'string' ? message : undefined;
}

function checkSucceeded(checker: CheckerType, result: AssertResultShapeInterface, reason?: string): CheckType {
    if(result.outcome === 'Success') {
        return checkSuccess;
    }
    const message = resultMessage(result);
    return checkFailure(
        `${checker}.succeeded failed: the result is a ${result.outcome}`,
        message === undefined ? `result: ${describeValue(result)}` : `message: ${describeValue(message)}`,
        reason,
    );
}

function checkFailed(
    checker: CheckerType,
    result: AssertResultShapeInterface,
    expected: AssertExpectedFailureInterface | undefined,
    reason?: string,
): CheckType {
    if(result.outcome !== 'Failure') {
        return checkFailure(
            `${checker}.failed didn't pass: the result is a ${result.outcome}`,
            `result: ${describeValue(result)}`,
            reason,
        );
    }
    if(expected?.message === undefined) {
        return checkSuccess;
    }
    const message = resultMessage(result);
    if(message === undefined) {
        return checkFailure(
            `${checker}.failed didn't pass: the failure has no message`,
            `result: ${describeValue(result)}`,
            reason,
        );
    }
    if(messageMatches(message, expected.message)) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.failed didn't pass: the failure's message ${typeof expected.message === 'string' ? 'differs' : "doesn't match"}`,
        messageDifference(expected.message, message),
        reason,
    );
}

// Checks what was thrown against what was expected of it, failing in the assertion's own words.
function judgeThrown(
    assertion: string,
    thrown: unknown,
    expected: AssertExpectedErrorInterface | undefined,
    reason: string | undefined,
): void {
    if(expected === undefined) {
        return;
    }
    const name = stringProperty(thrown, 'name');
    const message = stringProperty(thrown, 'message');
    if(expected.name !== undefined && name !== expected.name) {
        failWith(
            `${assertion} failed: the error's name differs`,
            `expected: ${describeValue(expected.name)}\ncame:     ${describeValue(name)}\nthrown:   ${describeValue(thrown)}`,
            reason,
        );
    }
    if(expected.message === undefined) {
        return;
    }
    if(message === undefined) {
        failWith(`${assertion} failed: what was thrown has no message`, `thrown: ${describeValue(thrown)}`, reason);
    }
    if(!messageMatches(message, expected.message)) {
        failWith(
            `${assertion} failed: the error's message ${typeof expected.message === 'string' ? 'differs' : "doesn't match"}`,
            messageDifference(expected.message, message),
            reason,
        );
    }
}

function throws(call: () => unknown, expected?: AssertExpectedErrorInterface, reason?: string): unknown {
    let returned: unknown;
    try {
        returned = call();
    }
    catch(thrown) {
        // A bug thrown on purpose is what a check of it expects, so it is judged as any throw is. An assertion's
        // failure is one, and is marked judged first, so whoever collected it lets it stand.
        if(
            recordIfBug(thrown, function() {
                if(thrown instanceof AssertionError) {
                    thrown.judged = true;
                }
                judgeThrown('Assert.throws', thrown, expected, reason);
            })
        ) {
            return thrown;
        }
        judgeThrown('Assert.throws', thrown, expected, reason);
        return thrown;
    }
    if(isThenable(returned)) {
        // The promise is left settling on its own; a rejection it carries is the caller's to await with Assert.rejects.
        return failWith(
            'Assert.throws failed: the call returned a promise, which rejects rather than throws; use Assert.rejects',
            undefined,
            reason,
        );
    }
    return failWith(
        'Assert.throws failed: the call returned without throwing',
        `returned: ${describeValue(returned)}`,
        reason,
    );
}

// Fails an assertion whose call threw before it returned a promise, naming what it threw.
function failedBeforePromise(assertion: string, thrown: unknown, reason: string | undefined): never {
    return failWith(
        `${assertion} failed: the call threw before it returned a promise`,
        `thrown: ${describeValue(thrown)}`,
        reason,
    );
}

// The promise to await, from a promise or a call that returns one; a call that throws first fails in the assertion's
// words, since that is a throw and not a settled promise.
function promiseOf<Value>(
    assertion: string,
    promiseOrCall: Promise<Value> | (() => Promise<Value>),
    reason: string | undefined,
): Promise<Value> {
    if(typeof promiseOrCall !== 'function') {
        return promiseOrCall;
    }
    try {
        return promiseOrCall();
    }
    catch(thrown) {
        // A bug thrown before the promise fails the assertion the same way, naming it; failing throws, so the
        // assertion's failure leaves from inside the record.
        if(
            recordIfBug(thrown, function(bug) {
                failedBeforePromise(assertion, bug, reason);
            })
        ) {
            return failedBeforePromise(assertion, thrown, reason);
        }
        return failedBeforePromise(assertion, thrown, reason);
    }
}

async function rejects(
    promiseOrCall: Promise<unknown> | (() => Promise<unknown>),
    expected?: AssertExpectedErrorInterface,
    reason?: string,
): Promise<unknown> {
    const promise = promiseOf('Assert.rejects', promiseOrCall, reason);
    let resolved: unknown;
    try {
        resolved = await promise;
    }
    catch(rejection) {
        // A bug rejected with on purpose is what a check of it expects, so it is judged as any rejection is. An
        // assertion's failure is one, and is marked judged first, so whoever collected it lets it stand.
        if(
            recordIfBug(rejection, function() {
                if(rejection instanceof AssertionError) {
                    rejection.judged = true;
                }
                judgeThrown('Assert.rejects', rejection, expected, reason);
            })
        ) {
            return rejection;
        }
        judgeThrown('Assert.rejects', rejection, expected, reason);
        return rejection;
    }
    return failWith('Assert.rejects failed: the promise resolved', `resolved: ${describeValue(resolved)}`, reason);
}

// Fails Assert.resolves for a promise that rejected, naming what it rejected with.
function failedWithRejection(rejection: unknown, reason: string | undefined): never {
    return failWith('Assert.resolves failed: the promise rejected', `rejection: ${describeValue(rejection)}`, reason);
}

async function resolves<Value>(
    promiseOrCall: Promise<Value> | (() => Promise<Value>),
    reason?: string,
): Promise<Value> {
    const promise = promiseOf('Assert.resolves', promiseOrCall, reason);
    try {
        return await promise;
    }
    catch(rejection) {
        // A bug rejected with fails the assertion the same way, naming it; failing throws, so the assertion's failure
        // leaves from inside the record.
        if(
            recordIfBug(rejection, function(bug) {
                failedWithRejection(bug, reason);
            })
        ) {
            return failedWithRejection(rejection, reason);
        }
        return failedWithRejection(rejection, reason);
    }
}

// The assertions, as one object so a call reads `Assert.equal(...)`. Each throws an AssertionError when its claim
// fails, and every one but fail and impossible takes an optional reason last, said with its failure: required by the
// house in production code, where it states why the claim is true.
export interface AssertInterface {
    // The condition is true: the boolean, not a truthy value, so `Assert.true(text)` doesn't compile. Narrows on it.
    readonly true: (condition: boolean, reason?: string) => asserts condition;
    readonly false: (condition: boolean, reason?: string) => asserts condition is false;
    // The value is neither null nor undefined (0, '' and false exist), and is answered, narrowed, for an expression.
    readonly exists: <Value>(value: Value, reason?: string) => NonNullable<Value>;
    // The value is exactly null or undefined.
    readonly missing: <Value>(value: Value, reason?: string) => asserts value is Extract<Value, null | undefined>;
    // A value the code was written never to see: the check in the default of a switch over every variant, typed never
    // so a variant added without a case doesn't compile, and naming the value when one arrives anyway.
    readonly impossible: (value: never) => never;
    // Fails here, saying why.
    readonly fail: (message: string) => never;
    // The two are deeply and strictly equal: the same primitives by Object.is, the same prototypes, the same own
    // properties, the same entries of a Map or Set, the same bytes of a typed array. Both sides share one type.
    readonly equal: <Value>(actual: Value, expected: Value, reason?: string) => void;
    readonly notEqual: <Value>(actual: Value, unexpected: Value, reason?: string) => void;
    // The two are the very same value, by Object.is: the same object, not an equal one. Narrows actual to expected's type,
    // as `===` does in an if, so a discriminant asserted to be one literal narrows the union it's read from.
    readonly same: <Value, Expected extends Value>(
        actual: Value,
        expected: Expected,
        reason?: string,
    ) => asserts actual is Expected;
    readonly notSame: <Value>(actual: Value, unexpected: Value, reason?: string) => void;
    // The value is an instance of the class, narrowed to it.
    readonly instanceOf: <Instance>(
        value: unknown,
        type: AssertClassType<Instance>,
        reason?: string,
    ) => asserts value is Instance;
    // The value is deeply equal to one of those allowed, narrowed to them.
    readonly oneOf: <Value, Allowed extends Value>(
        value: Value,
        allowed: readonly Allowed[],
        reason?: string,
    ) => asserts value is Allowed;
    // The collection has exactly count items, or the text count characters.
    readonly count: (collection: AssertSizedType, count: number, reason?: string) => void;
    readonly empty: (collection: AssertSizedType, reason?: string) => void;
    readonly notEmpty: (collection: AssertSizedType, reason?: string) => void;
    // The text contains the part, or the collection contains an item deeply and strictly equal to the item.
    readonly contains: {
        (text: string, part: string, reason?: string): void;
        <Item>(collection: Iterable<Item>, item: Item, reason?: string): void;
    };
    readonly doesNotContain: {
        (text: string, part: string, reason?: string): void;
        <Item>(collection: Iterable<Item>, item: Item, reason?: string): void;
    };
    // The value is the bound or past it; the bound or under it; between low and high, both included.
    readonly atLeast: <Value extends number | bigint>(value: Value, bound: Value, reason?: string) => void;
    readonly atMost: <Value extends number | bigint>(value: Value, bound: Value, reason?: string) => void;
    readonly between: <Value extends number | bigint>(value: Value, low: Value, high: Value, reason?: string) => void;
    // The number is within tolerance of expected, both ends included.
    readonly near: (actual: number, expected: number, tolerance: number, reason?: string) => void;
    // The pattern is found in the text, or nowhere in it.
    readonly matches: (text: string, pattern: RegExp, reason?: string) => void;
    readonly doesNotMatch: (text: string, pattern: RegExp, reason?: string) => void;
    readonly startsWith: (text: string, part: string, reason?: string) => void;
    readonly endsWith: (text: string, part: string, reason?: string) => void;
    // The call throws, and what it throws is checked against expected when given. Answers what was thrown. A call that returns
    // a promise fails: a promise rejects rather than throws, which is Assert.rejects.
    readonly throws: (call: () => unknown, expected?: AssertExpectedErrorInterface, reason?: string) => unknown;
    // The promise rejects, or the call returns one that rejects, checked against expected when given. Answers the rejection.
    readonly rejects: (
        promiseOrCall: Promise<unknown> | (() => Promise<unknown>),
        expected?: AssertExpectedErrorInterface,
        reason?: string,
    ) => Promise<unknown>;
    // The promise resolves, or the call returns one that does. Answers the value.
    readonly resolves: <Value>(
        promiseOrCall: Promise<Value> | (() => Promise<Value>),
        reason?: string,
    ) => Promise<Value>;
    // The value has what the shape names: every key the shape names, deeply, keys it doesn't name ignored, an array
    // of the same length item by item, and whatever a matcher from Shape accepts where it stands. "Assert the job has
    // state Done." A failure names the path where the value stopped having it. Typed by actual, so a key the value
    // can't have doesn't compile; name the type argument as unknown for a shape the types can't see.
    readonly has: <Value>(actual: Value, shape: NoInfer<AssertShapeType<Value>>, reason?: string) => void;
    // The check passed: a helper answers a CheckType, and the caller asserts it here.
    readonly passes: (check: CheckType, reason?: string) => void;
    // The result is a success, or a failure whose message is checked against expected when given; narrowed to it.
    readonly succeeded: <Result extends AssertResultShapeInterface>(
        result: Result,
        reason?: string,
    ) => asserts result is Extract<Result, { readonly outcome: 'Success' }>;
    readonly failed: <Result extends AssertResultShapeInterface>(
        result: Result,
        expected?: AssertExpectedFailureInterface,
        reason?: string,
    ) => asserts result is Extract<Result, { readonly outcome: 'Failure' }>;
}

export const Assert: AssertInterface = {
    true: function(condition: boolean, reason?: string): asserts condition {
        throwIfFailed(checkTrue('Assert', condition, reason));
    },
    false: function(condition: boolean, reason?: string): asserts condition is false {
        throwIfFailed(checkFalse('Assert', condition, reason));
    },
    exists: function<Value>(value: Value, reason?: string): NonNullable<Value> {
        if(value === null || value === undefined) {
            return failWith(`Assert.exists failed: the value is ${String(value)}`, undefined, reason);
        }
        return value;
    },
    missing: function<Value>(value: Value, reason?: string): asserts value is Extract<Value, null | undefined> {
        throwIfFailed(checkMissing('Assert', value, reason));
    },
    impossible: function(value: never): never {
        return failWith(
            'Assert.impossible failed: a value the code was written never to see came',
            `came: ${describeValue(value)}`,
            undefined,
        );
    },
    fail: function(message: string): never {
        return failed(new AssertionError(`Assert.fail: ${message}`));
    },
    equal: function<Value>(actual: Value, expected: Value, reason?: string): void {
        throwIfFailed(checkEqual('Assert', actual, expected, reason));
    },
    notEqual: function<Value>(actual: Value, unexpected: Value, reason?: string): void {
        throwIfFailed(checkNotEqual('Assert', actual, unexpected, reason));
    },
    same: function<Value, Expected extends Value>(
        actual: Value,
        expected: Expected,
        reason?: string,
    ): asserts actual is Expected {
        throwIfFailed(checkSame<Value>('Assert', actual, expected, reason));
    },
    notSame: function<Value>(actual: Value, unexpected: Value, reason?: string): void {
        throwIfFailed(checkNotSame('Assert', actual, unexpected, reason));
    },
    instanceOf: function<Instance>(
        value: unknown,
        type: AssertClassType<Instance>,
        reason?: string,
    ): asserts value is Instance {
        throwIfFailed(checkInstanceOf('Assert', value, type, reason));
    },
    oneOf: function<Value, Allowed extends Value>(
        value: Value,
        allowed: readonly Allowed[],
        reason?: string,
    ): asserts value is Allowed {
        throwIfFailed(checkOneOf<Value>('Assert', value, allowed, reason));
    },
    count: function(collection: AssertSizedType, count: number, reason?: string): void {
        throwIfFailed(checkCount('Assert', collection, count, reason));
    },
    empty: function(collection: AssertSizedType, reason?: string): void {
        throwIfFailed(checkEmpty('Assert', collection, reason));
    },
    notEmpty: function(collection: AssertSizedType, reason?: string): void {
        throwIfFailed(checkNotEmpty('Assert', collection, reason));
    },
    contains: function<Item>(collection: string | Iterable<Item>, item: string | Item, reason?: string): void {
        throwIfFailed(checkContains('Assert', collection, item, reason));
    },
    doesNotContain: function<Item>(collection: string | Iterable<Item>, item: string | Item, reason?: string): void {
        throwIfFailed(checkDoesNotContain('Assert', collection, item, reason));
    },
    atLeast: function<Value extends number | bigint>(value: Value, bound: Value, reason?: string): void {
        throwIfFailed(checkAtLeast('Assert', value, bound, reason));
    },
    atMost: function<Value extends number | bigint>(value: Value, bound: Value, reason?: string): void {
        throwIfFailed(checkAtMost('Assert', value, bound, reason));
    },
    between: function<Value extends number | bigint>(value: Value, low: Value, high: Value, reason?: string): void {
        throwIfFailed(checkBetween('Assert', value, low, high, reason));
    },
    near: function(actual: number, expected: number, tolerance: number, reason?: string): void {
        throwIfFailed(checkNear('Assert', actual, expected, tolerance, reason));
    },
    matches: function(text: string, pattern: RegExp, reason?: string): void {
        throwIfFailed(checkMatches('Assert', text, pattern, reason));
    },
    doesNotMatch: function(text: string, pattern: RegExp, reason?: string): void {
        throwIfFailed(checkDoesNotMatch('Assert', text, pattern, reason));
    },
    startsWith: function(text: string, part: string, reason?: string): void {
        throwIfFailed(checkStartsWith('Assert', text, part, reason));
    },
    endsWith: function(text: string, part: string, reason?: string): void {
        throwIfFailed(checkEndsWith('Assert', text, part, reason));
    },
    has: function<Value>(actual: Value, shape: NoInfer<AssertShapeType<Value>>, reason?: string): void {
        throwIfFailed(checkHas('Assert', actual, shape, reason));
    },
    throws,
    rejects,
    resolves,
    passes: function(check: CheckType, reason?: string): void {
        if(check.outcome === 'Failure') {
            // The check's own failure, said under the assertion that checked it, the reason after the headline as anywhere.
            const [headline = '', ...details] = check.message.split('\n');
            throwIfFailed(
                checkFailure(
                    `Assert.passes failed: ${headline}`,
                    details.length === 0 ? undefined : details.join('\n'),
                    reason,
                ),
            );
        }
    },
    succeeded: function<Result extends AssertResultShapeInterface>(
        result: Result,
        reason?: string,
    ): asserts result is Extract<Result, { readonly outcome: 'Success' }> {
        throwIfFailed(checkSucceeded('Assert', result, reason));
    },
    failed: function<Result extends AssertResultShapeInterface>(
        result: Result,
        expected?: AssertExpectedFailureInterface,
        reason?: string,
    ): asserts result is Extract<Result, { readonly outcome: 'Failure' }> {
        throwIfFailed(checkFailed('Assert', result, expected, reason));
    },
};

// The checks as values, one for each assertion that judges a value. Each answers a CheckType; nothing here throws.
export interface CheckInterface {
    readonly true: (condition: boolean, reason?: string) => CheckType;
    readonly false: (condition: boolean, reason?: string) => CheckType;
    readonly exists: (value: unknown, reason?: string) => CheckType;
    readonly missing: (value: unknown, reason?: string) => CheckType;
    readonly equal: <Value>(actual: Value, expected: Value, reason?: string) => CheckType;
    readonly notEqual: <Value>(actual: Value, unexpected: Value, reason?: string) => CheckType;
    readonly same: <Value>(actual: Value, expected: Value, reason?: string) => CheckType;
    readonly notSame: <Value>(actual: Value, unexpected: Value, reason?: string) => CheckType;
    readonly instanceOf: <Instance>(value: unknown, type: AssertClassType<Instance>, reason?: string) => CheckType;
    readonly oneOf: <Value>(value: Value, allowed: readonly Value[], reason?: string) => CheckType;
    readonly count: (collection: AssertSizedType, count: number, reason?: string) => CheckType;
    readonly empty: (collection: AssertSizedType, reason?: string) => CheckType;
    readonly notEmpty: (collection: AssertSizedType, reason?: string) => CheckType;
    readonly contains: {
        (text: string, part: string, reason?: string): CheckType;
        <Item>(collection: Iterable<Item>, item: Item, reason?: string): CheckType;
    };
    readonly doesNotContain: {
        (text: string, part: string, reason?: string): CheckType;
        <Item>(collection: Iterable<Item>, item: Item, reason?: string): CheckType;
    };
    readonly atLeast: <Value extends number | bigint>(value: Value, bound: Value, reason?: string) => CheckType;
    readonly atMost: <Value extends number | bigint>(value: Value, bound: Value, reason?: string) => CheckType;
    readonly between: <Value extends number | bigint>(
        value: Value,
        low: Value,
        high: Value,
        reason?: string,
    ) => CheckType;
    readonly near: (actual: number, expected: number, tolerance: number, reason?: string) => CheckType;
    readonly matches: (text: string, pattern: RegExp, reason?: string) => CheckType;
    readonly doesNotMatch: (text: string, pattern: RegExp, reason?: string) => CheckType;
    readonly startsWith: (text: string, part: string, reason?: string) => CheckType;
    readonly endsWith: (text: string, part: string, reason?: string) => CheckType;
    readonly has: <Value>(actual: Value, shape: NoInfer<AssertShapeType<Value>>, reason?: string) => CheckType;
    readonly succeeded: (result: CheckResultShapeType, reason?: string) => CheckType;
    readonly failed: (
        result: CheckResultShapeType,
        expected?: AssertExpectedFailureInterface,
        reason?: string,
    ) => CheckType;
    // Every check passed, or one failure saying each that didn't, in order.
    readonly all: (checks: Iterable<CheckType>) => CheckType;
}

export const Check: CheckInterface = {
    true: function(condition: boolean, reason?: string): CheckType {
        return checkTrue('Check', condition, reason);
    },
    false: function(condition: boolean, reason?: string): CheckType {
        return checkFalse('Check', condition, reason);
    },
    exists: function(value: unknown, reason?: string): CheckType {
        return checkExists('Check', value, reason);
    },
    missing: function(value: unknown, reason?: string): CheckType {
        return checkMissing('Check', value, reason);
    },
    equal: function<Value>(actual: Value, expected: Value, reason?: string): CheckType {
        return checkEqual('Check', actual, expected, reason);
    },
    notEqual: function<Value>(actual: Value, unexpected: Value, reason?: string): CheckType {
        return checkNotEqual('Check', actual, unexpected, reason);
    },
    same: function<Value>(actual: Value, expected: Value, reason?: string): CheckType {
        return checkSame('Check', actual, expected, reason);
    },
    notSame: function<Value>(actual: Value, unexpected: Value, reason?: string): CheckType {
        return checkNotSame('Check', actual, unexpected, reason);
    },
    instanceOf: function<Instance>(value: unknown, type: AssertClassType<Instance>, reason?: string): CheckType {
        return checkInstanceOf('Check', value, type, reason);
    },
    oneOf: function<Value>(value: Value, allowed: readonly Value[], reason?: string): CheckType {
        return checkOneOf('Check', value, allowed, reason);
    },
    count: function(collection: AssertSizedType, count: number, reason?: string): CheckType {
        return checkCount('Check', collection, count, reason);
    },
    empty: function(collection: AssertSizedType, reason?: string): CheckType {
        return checkEmpty('Check', collection, reason);
    },
    notEmpty: function(collection: AssertSizedType, reason?: string): CheckType {
        return checkNotEmpty('Check', collection, reason);
    },
    contains: function<Item>(collection: string | Iterable<Item>, item: string | Item, reason?: string): CheckType {
        return checkContains('Check', collection, item, reason);
    },
    doesNotContain: function<Item>(
        collection: string | Iterable<Item>,
        item: string | Item,
        reason?: string,
    ): CheckType {
        return checkDoesNotContain('Check', collection, item, reason);
    },
    atLeast: function<Value extends number | bigint>(value: Value, bound: Value, reason?: string): CheckType {
        return checkAtLeast('Check', value, bound, reason);
    },
    atMost: function<Value extends number | bigint>(value: Value, bound: Value, reason?: string): CheckType {
        return checkAtMost('Check', value, bound, reason);
    },
    between: function<Value extends number | bigint>(
        value: Value,
        low: Value,
        high: Value,
        reason?: string,
    ): CheckType {
        return checkBetween('Check', value, low, high, reason);
    },
    near: function(actual: number, expected: number, tolerance: number, reason?: string): CheckType {
        return checkNear('Check', actual, expected, tolerance, reason);
    },
    matches: function(text: string, pattern: RegExp, reason?: string): CheckType {
        return checkMatches('Check', text, pattern, reason);
    },
    doesNotMatch: function(text: string, pattern: RegExp, reason?: string): CheckType {
        return checkDoesNotMatch('Check', text, pattern, reason);
    },
    startsWith: function(text: string, part: string, reason?: string): CheckType {
        return checkStartsWith('Check', text, part, reason);
    },
    endsWith: function(text: string, part: string, reason?: string): CheckType {
        return checkEndsWith('Check', text, part, reason);
    },
    has: function<Value>(actual: Value, shape: NoInfer<AssertShapeType<Value>>, reason?: string): CheckType {
        return checkHas('Check', actual, shape, reason);
    },
    succeeded: function(result: CheckResultShapeType, reason?: string): CheckType {
        return checkSucceeded('Check', result, reason);
    },
    failed: function(
        result: CheckResultShapeType,
        expected?: AssertExpectedFailureInterface,
        reason?: string,
    ): CheckType {
        return checkFailed('Check', result, expected, reason);
    },
    all: function(checks: Iterable<CheckType>): CheckType {
        const messages: string[] = [];
        for(const check of checks) {
            if(check.outcome === 'Failure') {
                messages.push(check.message);
            }
        }
        return messages.length === 0 ? checkSuccess : { outcome: 'Failure', message: messages.join('\n\n') };
    },
};
