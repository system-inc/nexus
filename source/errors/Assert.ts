/*
 * The one way code states what must hold, in tests and production alike: `Assert`, each assertion checking one claim
 * and failing with a message that says what was expected and what came, in plain words, and `Check`, the same claims
 * answered as values rather than thrown.
 *
 * Every failure throws an AssertionError, so a catch can tell a broken claim from an expected failure and rethrow it.
 * In production code an assertion carries its reason, the stated cause the claim holds, which a failure says. In a
 * test the reason is optional, since the case's name says what is being held.
 *
 * It runs wherever nexus runs, a browser included, so it imports nothing of Node's. Where Node is there, a test runner
 * can listen for every assertion that fails while a piece of work runs (collectAssertionFailures), so a failure that
 * code catches and swallows is still heard.
 */

// Dependencies - Nexus
import { describeValue } from '@nexus/source/text/ValueDescription';
import { deepStrictEqual } from '@nexus/source/types/DeepStrictEqual';

// What every assertion throws. Its name tells a broken claim from an error the code meant to throw.
export class AssertionError extends Error {
    // Whether something caught this failure on purpose, to hold an assertion to failing, as Assert.throws does. A
    // failure caught and not judged is still heard by whoever was collecting failures when it happened.
    judged = false;

    constructor(message: string) {
        super(message);
        this.name = 'AssertionError';
    }
}

/*
 * The first call in a catch that expects a failure: a broken claim is never the failure a catch means, so an
 * AssertionError goes on up, and any other value comes back for the catch to handle. It throws the same error, not a
 * new one, and tells no collector again, since the assertion told them when it failed.
 */
export function rethrowAssertionError(error: unknown): void {
    if(error instanceof AssertionError) {
        throw error;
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

// What a thrown error is held to: its name, its message, or both. A message given as text must equal the error's whole
// message; one given as a pattern must be found in it.
export interface AssertExpectedErrorInterface {
    readonly name?: string;
    readonly message?: string | RegExp;
}

// What a failed result's message is held to: text it must equal, or a pattern it must hold.
export interface AssertExpectedFailureInterface {
    readonly message?: string | RegExp;
}

// A check as a value, in Adamic's host shape: it held, or it failed saying why.
export type CheckSuccessType = { readonly kind: 'Success' };
export type CheckFailureType = { readonly kind: 'Failure'; readonly message: string };
export type CheckType = CheckSuccessType | CheckFailureType;

// A result in Adamic's host shape, as Assert.succeeded and Assert.failed hold it: kind 'Success' or 'Failure', a
// failure saying why in its message.
export interface AssertResultShapeInterface {
    readonly kind: string;
}

// A result's shape with room for fields past kind, so an object literal such as { kind: 'Failure', message: 'no' } is
// taken without TypeScript refusing its message as an excess property.
interface AssertResultShapeWithFieldsInterface {
    readonly kind: string;
    readonly [field: string]: unknown;
}

// A result as Check.succeeded and Check.failed take it: a literal with fields past kind fits the shape with fields, and
// an interface's or a class's value, which carries no index signature, fits the plain shape.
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

const checkSuccess: CheckType = { kind: 'Success' };

// A failure, its headline in the words of what checked it, with the reason on a line of its own after the headline
// when there is one.
function checkFailure(headline: string, details: string | undefined, reason: string | undefined): CheckFailureType {
    const reasonLine = reason === undefined ? '' : `\nreason: ${reason}`;
    const detailLines = details === undefined ? '' : `\n${details}`;
    return { kind: 'Failure', message: `${headline}${reasonLine}${detailLines}` };
}

// Throws a check's failure, recorded with whoever is collecting.
function hold(check: CheckType): void {
    if(check.kind === 'Failure') {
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

// Whether text holds a message: equal to it when given as text, holding it when given as a pattern.
function messageHolds(message: string, expected: string | RegExp): boolean {
    return typeof expected === 'string' ? message === expected : message.search(expected) !== -1;
}

function messageDifference(expected: string | RegExp, message: string): string {
    const wanted = typeof expected === 'string' ? 'expected' : 'pattern';
    return `${wanted}: ${describeValue(expected)}\ncame:     ${describeValue(message)}`;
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
        `${checker}.count failed: it holds ${sizeWords(collection, size)}, not ${String(count)}`,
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
        `${checker}.empty failed: it holds ${sizeWords(collection, size)}`,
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
            `${checker}.contains failed: the text doesn't hold the part`,
            `part: ${describeValue(item)}\ntext: ${describeValue(collection)}`,
            reason,
        );
    }
    for(const held of collection) {
        if(deepStrictEqual(held, item)) {
            return checkSuccess;
        }
    }
    return checkFailure(
        `${checker}.contains failed: the collection doesn't hold the item`,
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
                `${checker}.doesNotContain failed: the text holds the part`,
                `part: ${describeValue(item)}\ntext: ${describeValue(collection)}`,
                reason,
            );
        }
        return checkSuccess;
    }
    for(const held of collection) {
        if(deepStrictEqual(held, item)) {
            return checkFailure(
                `${checker}.doesNotContain failed: the collection holds the item`,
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

// The message a failed result carries, or undefined when it carries none.
function resultMessage(result: AssertResultShapeInterface): string | undefined {
    const message: unknown = Reflect.get(result, 'message');
    return typeof message === 'string' ? message : undefined;
}

function checkSucceeded(checker: CheckerType, result: AssertResultShapeInterface, reason?: string): CheckType {
    if(result.kind === 'Success') {
        return checkSuccess;
    }
    const message = resultMessage(result);
    return checkFailure(
        `${checker}.succeeded failed: the result is a ${result.kind}`,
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
    if(result.kind !== 'Failure') {
        return checkFailure(
            `${checker}.failed didn't hold: the result is a ${result.kind}`,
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
            `${checker}.failed didn't hold: the failure has no message`,
            `result: ${describeValue(result)}`,
            reason,
        );
    }
    if(messageHolds(message, expected.message)) {
        return checkSuccess;
    }
    return checkFailure(
        `${checker}.failed didn't hold: the failure's message ${typeof expected.message === 'string' ? 'differs' : "doesn't match"}`,
        messageDifference(expected.message, message),
        reason,
    );
}

// Holds what was thrown to what was expected of it, failing in the assertion's own words.
function holdThrown(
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
    if(!messageHolds(message, expected.message)) {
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
        // An assertion's failure caught here on purpose is judged, so whoever collected it lets it stand.
        if(thrown instanceof AssertionError) {
            thrown.judged = true;
        }
        holdThrown('Assert.throws', thrown, expected, reason);
        return thrown;
    }
    if(isThenable(returned)) {
        // The promise is left settling on its own; a rejection it holds is the caller's to await with Assert.rejects.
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
        return failWith(
            `${assertion} failed: the call threw before it returned a promise`,
            `thrown: ${describeValue(thrown)}`,
            reason,
        );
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
        // An assertion's failure caught here on purpose is judged, so whoever collected it lets it stand.
        if(rejection instanceof AssertionError) {
            rejection.judged = true;
        }
        holdThrown('Assert.rejects', rejection, expected, reason);
        return rejection;
    }
    return failWith('Assert.rejects failed: the promise resolved', `resolved: ${describeValue(resolved)}`, reason);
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
        return failWith(
            'Assert.resolves failed: the promise rejected',
            `rejection: ${describeValue(rejection)}`,
            reason,
        );
    }
}

// The assertions, as one object so a call reads `Assert.equal(...)`. Each throws an AssertionError when its claim
// fails, and every one but fail and impossible takes an optional reason last, said with its failure: required by the
// house in production code, where it states why the claim holds.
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
    // as `===` does in an if, so a discriminant held to one literal narrows the union it's read from.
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
    // The collection holds exactly count items, or the text count characters.
    readonly count: (collection: AssertSizedType, count: number, reason?: string) => void;
    readonly empty: (collection: AssertSizedType, reason?: string) => void;
    readonly notEmpty: (collection: AssertSizedType, reason?: string) => void;
    // The text holds the part, or the collection holds an item deeply and strictly equal to the item.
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
    // The call throws, and what it throws is held to expected when given. Answers what was thrown. A call that returns
    // a promise fails: a promise rejects rather than throws, which is Assert.rejects.
    readonly throws: (call: () => unknown, expected?: AssertExpectedErrorInterface, reason?: string) => unknown;
    // The promise rejects, or the call returns one that rejects, held to expected when given. Answers the rejection.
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
    // The check passed: a helper answers a CheckType, and the caller holds it here.
    readonly passes: (check: CheckType, reason?: string) => void;
    // The result is a success, or a failure whose message is held to expected when given; narrowed to it.
    readonly succeeded: <Result extends AssertResultShapeInterface>(
        result: Result,
        reason?: string,
    ) => asserts result is Extract<Result, { readonly kind: 'Success' }>;
    readonly failed: <Result extends AssertResultShapeInterface>(
        result: Result,
        expected?: AssertExpectedFailureInterface,
        reason?: string,
    ) => asserts result is Extract<Result, { readonly kind: 'Failure' }>;
}

export const Assert: AssertInterface = {
    true: function(condition: boolean, reason?: string): asserts condition {
        hold(checkTrue('Assert', condition, reason));
    },
    false: function(condition: boolean, reason?: string): asserts condition is false {
        hold(checkFalse('Assert', condition, reason));
    },
    exists: function<Value>(value: Value, reason?: string): NonNullable<Value> {
        if(value === null || value === undefined) {
            return failWith(`Assert.exists failed: the value is ${String(value)}`, undefined, reason);
        }
        return value;
    },
    missing: function<Value>(value: Value, reason?: string): asserts value is Extract<Value, null | undefined> {
        hold(checkMissing('Assert', value, reason));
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
        hold(checkEqual('Assert', actual, expected, reason));
    },
    notEqual: function<Value>(actual: Value, unexpected: Value, reason?: string): void {
        hold(checkNotEqual('Assert', actual, unexpected, reason));
    },
    same: function<Value, Expected extends Value>(
        actual: Value,
        expected: Expected,
        reason?: string,
    ): asserts actual is Expected {
        hold(checkSame<Value>('Assert', actual, expected, reason));
    },
    notSame: function<Value>(actual: Value, unexpected: Value, reason?: string): void {
        hold(checkNotSame('Assert', actual, unexpected, reason));
    },
    instanceOf: function<Instance>(
        value: unknown,
        type: AssertClassType<Instance>,
        reason?: string,
    ): asserts value is Instance {
        hold(checkInstanceOf('Assert', value, type, reason));
    },
    oneOf: function<Value, Allowed extends Value>(
        value: Value,
        allowed: readonly Allowed[],
        reason?: string,
    ): asserts value is Allowed {
        hold(checkOneOf<Value>('Assert', value, allowed, reason));
    },
    count: function(collection: AssertSizedType, count: number, reason?: string): void {
        hold(checkCount('Assert', collection, count, reason));
    },
    empty: function(collection: AssertSizedType, reason?: string): void {
        hold(checkEmpty('Assert', collection, reason));
    },
    notEmpty: function(collection: AssertSizedType, reason?: string): void {
        hold(checkNotEmpty('Assert', collection, reason));
    },
    contains: function<Item>(collection: string | Iterable<Item>, item: string | Item, reason?: string): void {
        hold(checkContains('Assert', collection, item, reason));
    },
    doesNotContain: function<Item>(collection: string | Iterable<Item>, item: string | Item, reason?: string): void {
        hold(checkDoesNotContain('Assert', collection, item, reason));
    },
    atLeast: function<Value extends number | bigint>(value: Value, bound: Value, reason?: string): void {
        hold(checkAtLeast('Assert', value, bound, reason));
    },
    atMost: function<Value extends number | bigint>(value: Value, bound: Value, reason?: string): void {
        hold(checkAtMost('Assert', value, bound, reason));
    },
    between: function<Value extends number | bigint>(value: Value, low: Value, high: Value, reason?: string): void {
        hold(checkBetween('Assert', value, low, high, reason));
    },
    near: function(actual: number, expected: number, tolerance: number, reason?: string): void {
        hold(checkNear('Assert', actual, expected, tolerance, reason));
    },
    matches: function(text: string, pattern: RegExp, reason?: string): void {
        hold(checkMatches('Assert', text, pattern, reason));
    },
    doesNotMatch: function(text: string, pattern: RegExp, reason?: string): void {
        hold(checkDoesNotMatch('Assert', text, pattern, reason));
    },
    startsWith: function(text: string, part: string, reason?: string): void {
        hold(checkStartsWith('Assert', text, part, reason));
    },
    endsWith: function(text: string, part: string, reason?: string): void {
        hold(checkEndsWith('Assert', text, part, reason));
    },
    throws,
    rejects,
    resolves,
    passes: function(check: CheckType, reason?: string): void {
        if(check.kind === 'Failure') {
            // The check's own failure, said under the assertion that held it, the reason after the headline as anywhere.
            const [headline = '', ...details] = check.message.split('\n');
            hold(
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
    ): asserts result is Extract<Result, { readonly kind: 'Success' }> {
        hold(checkSucceeded('Assert', result, reason));
    },
    failed: function<Result extends AssertResultShapeInterface>(
        result: Result,
        expected?: AssertExpectedFailureInterface,
        reason?: string,
    ): asserts result is Extract<Result, { readonly kind: 'Failure' }> {
        hold(checkFailed('Assert', result, expected, reason));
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
            if(check.kind === 'Failure') {
                messages.push(check.message);
            }
        }
        return messages.length === 0 ? checkSuccess : { kind: 'Failure', message: messages.join('\n\n') };
    },
};
