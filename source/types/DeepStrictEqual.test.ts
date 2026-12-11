// Holds deepStrictEqual to each rule Node documents for `isDeepStrictEqual`, with a pair that is equal and one that
// differs, and to Node's own answer over a corpus of pairs.

// Dependencies - Node
import * as NodeUtil from 'node:util';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { deepStrictEqual } from '@nexus/source/types/DeepStrictEqual';

// A class whose instances share a prototype that a plain object doesn't.
class Point {
    readonly x: number;
    readonly y: number;

    constructor(x: number, y: number) {
        this.x = x;
        this.y = y;
    }
}

// An object that holds itself.
function selfHolding(): Record<string, unknown> {
    const value: Record<string, unknown> = { name: 'loop' };
    value.self = value;
    return value;
}

// An object whose child holds the child, so its cycle starts one level down.
function childHolding(): Record<string, unknown> {
    const child: Record<string, unknown> = { name: 'loop' };
    child.self = child;
    return { name: 'loop', self: child };
}

// An array that holds itself.
function selfHoldingArray(): unknown[] {
    const value: unknown[] = [1];
    value.push(value);
    return value;
}

// An object with a key that isn't enumerable, which comparison doesn't see.
function withHiddenKey(hidden: unknown): object {
    const value = { shown: 1 };
    Object.defineProperty(value, 'hidden', { value: hidden, enumerable: false });
    return value;
}

// A regular expression at a given lastIndex.
function regularExpressionAt(lastIndex: number): RegExp {
    const value = /a/gu;
    value.lastIndex = lastIndex;
    return value;
}

// An error with an own enumerable code.
function errorWithCode(code: string): Error {
    return Object.assign(new Error('refused'), { code });
}

// An array with an extra key beside its elements.
function arrayWithKey(extra: number): number[] {
    return Object.assign([1, 2], { extra });
}

// An array of a length with elements only at the given indices, the rest holes.
function sparse(length: number, held: readonly (readonly [number, unknown])[]): unknown[] {
    const array = new Array<unknown>(length);
    for(const entry of held) {
        array[entry[0]] = entry[1];
    }
    return array;
}

// An object with a tag that isn't enumerable, so only its `Object.prototype.toString` tells it apart.
function tagged(tag: string): object {
    const value = {};
    Object.defineProperty(value, Symbol.toStringTag, { value: tag, enumerable: false });
    return value;
}

const sharedSymbol = Symbol('shared');
const sharedFunction = function(): number {
    return 1;
};
const sharedWeakMap = new WeakMap<object, number>();
const sharedPromise = Promise.resolve(1);

// A pair the corpus compares, named by what it holds.
interface CorpusRowInterface {
    readonly name: string;
    readonly actual: unknown;
    readonly expected: unknown;
}

// Pairs across every rule, equal and not, for which Node's answer is the one to match.
const corpusRows: readonly CorpusRowInterface[] = [
    { name: 'equal numbers', actual: 1, expected: 1 },
    { name: 'different numbers', actual: 1, expected: 2 },
    { name: 'zero and negative zero', actual: 0, expected: -0 },
    { name: 'two NaN', actual: Number.NaN, expected: Number.NaN },
    { name: 'a number and its string', actual: 1, expected: '1' },
    { name: 'equal strings', actual: 'tree', expected: 'tree' },
    { name: 'equal bigints', actual: 10n, expected: 10n },
    { name: 'a bigint and its number', actual: 10n, expected: 10 },
    { name: 'null and undefined', actual: null, expected: undefined },
    { name: 'null and an empty object', actual: null, expected: {} },
    { name: 'true and one', actual: true, expected: 1 },
    { name: 'one symbol', actual: sharedSymbol, expected: sharedSymbol },
    { name: 'two symbols of one name', actual: Symbol('a'), expected: Symbol('a') },
    { name: 'one function', actual: sharedFunction, expected: sharedFunction },
    { name: 'two functions of one source', actual: (): number => 1, expected: (): number => 1 },
    { name: 'empty objects', actual: {}, expected: {} },
    { name: 'keys in another order', actual: { a: 1, b: 2 }, expected: { b: 2, a: 1 } },
    { name: 'a missing key', actual: { a: 1 }, expected: { a: 1, b: 2 } },
    { name: 'an undefined key and no key', actual: { a: undefined }, expected: {} },
    { name: 'nested objects', actual: { a: { b: [1, { c: 2 }] } }, expected: { a: { b: [1, { c: 2 }] } } },
    {
        name: 'nested objects that differ deep',
        actual: { a: { b: [1, { c: 2 }] } },
        expected: { a: { b: [1, { c: 3 }] } },
    },
    { name: 'equal symbol keys', actual: { [sharedSymbol]: 1 }, expected: { [sharedSymbol]: 1 } },
    { name: 'different symbol key values', actual: { [sharedSymbol]: 1 }, expected: { [sharedSymbol]: 2 } },
    { name: 'a symbol key on one side', actual: { [sharedSymbol]: 1 }, expected: {} },
    { name: 'hidden keys that differ', actual: withHiddenKey(1), expected: withHiddenKey(2) },
    { name: 'a hidden key and a shown one', actual: withHiddenKey(1), expected: { shown: 1, hidden: 1 } },
    { name: 'equal arrays', actual: [1, 2, 3], expected: [1, 2, 3] },
    { name: 'arrays in another order', actual: [1, 2], expected: [2, 1] },
    { name: 'arrays of different length', actual: [1], expected: [1, undefined] },
    {
        name: 'a hole and undefined',
        actual: sparse(3, [
            [0, 1],
            [2, 3],
        ]),
        expected: [1, undefined, 3],
    },
    {
        name: 'two holes',
        actual: sparse(3, [
            [0, 1],
            [2, 3],
        ]),
        expected: sparse(3, [
            [0, 1],
            [2, 3],
        ]),
    },
    { name: 'arrays of holes of different length', actual: sparse(2, []), expected: sparse(3, []) },
    { name: 'arrays with equal extra keys', actual: arrayWithKey(1), expected: arrayWithKey(1) },
    { name: 'arrays with different extra keys', actual: arrayWithKey(1), expected: arrayWithKey(2) },
    { name: 'an array and an object of its keys', actual: [1], expected: { 0: 1 } },
    { name: 'objects of one hidden tag', actual: tagged('Leaf'), expected: tagged('Leaf') },
    { name: 'objects of different hidden tags', actual: tagged('Leaf'), expected: tagged('Root') },
    { name: 'a hidden tag and no tag', actual: tagged('Leaf'), expected: {} },
    { name: 'an array of zero and of negative zero', actual: [0], expected: [-0] },
    { name: 'instances of one class', actual: new Point(1, 2), expected: new Point(1, 2) },
    { name: 'an instance and a plain object', actual: new Point(1, 2), expected: { x: 1, y: 2 } },
    { name: 'null prototypes', actual: Object.create(null), expected: Object.create(null) },
    { name: 'a null prototype and a plain object', actual: Object.create(null), expected: {} },
    {
        name: 'equal maps in another order',
        actual: new Map([
            ['a', 1],
            ['b', 2],
        ]),
        expected: new Map([
            ['b', 2],
            ['a', 1],
        ]),
    },
    { name: 'maps with a different value', actual: new Map([['a', 1]]), expected: new Map([['a', 2]]) },
    { name: 'maps with a different key', actual: new Map([['a', 1]]), expected: new Map([['b', 1]]) },
    {
        name: 'maps with undefined at different keys',
        actual: new Map([['a', undefined]]),
        expected: new Map([['b', undefined]]),
    },
    { name: 'maps keyed by zero and negative zero', actual: new Map([[0, 'a']]), expected: new Map([[-0, 'a']]) },
    { name: 'maps with equal object keys', actual: new Map([[{ a: 1 }, 'x']]), expected: new Map([[{ a: 1 }, 'x']]) },
    {
        name: 'maps with object keys whose values differ',
        actual: new Map([[{ a: 1 }, 'x']]),
        expected: new Map([[{ a: 1 }, 'y']]),
    },
    { name: 'maps of different size', actual: new Map([['a', 1]]), expected: new Map() },
    { name: 'equal sets in another order', actual: new Set([1, 2, 3]), expected: new Set([3, 1, 2]) },
    { name: 'sets with a different member', actual: new Set([1, 2]), expected: new Set([1, 3]) },
    { name: 'sets of equal objects', actual: new Set([{ a: 1 }, { a: 2 }]), expected: new Set([{ a: 2 }, { a: 1 }]) },
    {
        name: 'sets of objects that differ',
        actual: new Set([{ a: 1 }, { a: 1 }]),
        expected: new Set([{ a: 1 }, { a: 2 }]),
    },
    { name: 'sets holding NaN', actual: new Set([Number.NaN]), expected: new Set([Number.NaN]) },
    { name: 'a set and an array', actual: new Set([1]), expected: [1] },
    { name: 'a map and a set', actual: new Map(), expected: new Set() },
    { name: 'equal dates', actual: new Date(0), expected: new Date(0) },
    { name: 'different dates', actual: new Date(0), expected: new Date(1) },
    { name: 'a date and its time', actual: new Date(0), expected: 0 },
    { name: 'equal regular expressions', actual: /a/gu, expected: /a/gu },
    { name: 'regular expressions with different flags', actual: /a/gu, expected: /a/u },
    { name: 'regular expressions with different sources', actual: /a/u, expected: /b/u },
    {
        name: 'regular expressions at different lastIndex',
        actual: regularExpressionAt(1),
        expected: regularExpressionAt(0),
    },
    { name: 'equal byte arrays', actual: new Uint8Array([1, 2]), expected: new Uint8Array([1, 2]) },
    { name: 'different byte arrays', actual: new Uint8Array([1, 2]), expected: new Uint8Array([1, 3]) },
    { name: 'byte arrays of different types', actual: new Uint8Array([1]), expected: new Int8Array([1]) },
    {
        name: 'a byte array view and a whole array',
        actual: new Uint8Array([1, 2, 3]).subarray(1),
        expected: new Uint8Array([2, 3]),
    },
    { name: 'floats of zero and negative zero', actual: new Float64Array([0]), expected: new Float64Array([-0]) },
    { name: 'floats of NaN', actual: new Float32Array([Number.NaN]), expected: new Float32Array([Number.NaN]) },
    {
        name: 'equal data views',
        actual: new DataView(new Uint8Array([1]).buffer),
        expected: new DataView(new Uint8Array([1]).buffer),
    },
    {
        name: 'different data views',
        actual: new DataView(new Uint8Array([1]).buffer),
        expected: new DataView(new Uint8Array([2]).buffer),
    },
    { name: 'equal array buffers', actual: new Uint8Array([1]).buffer, expected: new Uint8Array([1]).buffer },
    { name: 'different array buffers', actual: new Uint8Array([1]).buffer, expected: new Uint8Array([2]).buffer },
    { name: 'a shared and an unshared buffer', actual: new SharedArrayBuffer(1), expected: new ArrayBuffer(1) },
    { name: 'boxed numbers', actual: Object(1), expected: Object(1) },
    { name: 'boxed zero and negative zero', actual: Object(0), expected: Object(-0) },
    { name: 'boxed NaN', actual: Object(Number.NaN), expected: Object(Number.NaN) },
    { name: 'boxed strings that differ', actual: Object('a'), expected: Object('b') },
    { name: 'boxed booleans that differ', actual: Object(true), expected: Object(false) },
    { name: 'boxed bigints', actual: Object(1n), expected: Object(1n) },
    { name: 'a boxed number and its number', actual: Object(1), expected: 1 },
    { name: 'boxed symbols of one symbol', actual: Object(sharedSymbol), expected: Object(sharedSymbol) },
    { name: 'equal errors', actual: new Error('refused'), expected: new Error('refused') },
    { name: 'errors with different messages', actual: new Error('refused'), expected: new Error('accepted') },
    { name: 'errors of different classes', actual: new TypeError('refused'), expected: new Error('refused') },
    { name: 'errors with different codes', actual: errorWithCode('A'), expected: errorWithCode('B') },
    {
        name: 'errors with different causes',
        actual: new Error('a', { cause: 1 }),
        expected: new Error('a', { cause: 2 }),
    },
    { name: 'an undefined cause and no cause', actual: new Error('a', { cause: undefined }), expected: new Error('a') },
    {
        name: 'aggregate errors that differ',
        actual: new AggregateError([1], 'm'),
        expected: new AggregateError([2], 'm'),
    },
    { name: 'two weak maps', actual: new WeakMap(), expected: new WeakMap() },
    { name: 'one weak map', actual: sharedWeakMap, expected: sharedWeakMap },
    { name: 'two weak sets', actual: new WeakSet(), expected: new WeakSet() },
    { name: 'equal URLs', actual: new URL('https://example.com/a'), expected: new URL('https://example.com/a') },
    { name: 'different URLs', actual: new URL('https://example.com/a'), expected: new URL('https://example.com/b') },
    { name: 'cycles of one shape', actual: selfHolding(), expected: selfHolding() },
    { name: 'cycles that start at different depths', actual: selfHolding(), expected: childHolding() },
    { name: 'arrays that hold themselves', actual: selfHoldingArray(), expected: selfHoldingArray() },
    {
        name: 'a cycle inside a map',
        actual: new Map([['loop', selfHolding()]]),
        expected: new Map([['loop', selfHolding()]]),
    },
];

Test.group('deepStrictEqual', function() {
    Test.case('compares primitives by `Object.is`', function() {
        Assert.true(deepStrictEqual(Number.NaN, Number.NaN));
        Assert.true(deepStrictEqual('tree', 'tree'));
        Assert.false(deepStrictEqual(0, -0));
        Assert.false(deepStrictEqual(1, '1'));
    });

    Test.case('requires the same prototype and tag on both sides', function() {
        Assert.true(deepStrictEqual(new Point(1, 2), new Point(1, 2)));
        Assert.true(deepStrictEqual(tagged('Leaf'), tagged('Leaf')));
        Assert.false(deepStrictEqual(new Point(1, 2), { x: 1, y: 2 }));
        Assert.false(deepStrictEqual(Object.create(null), {}));
        Assert.false(deepStrictEqual(tagged('Leaf'), {}));
    });

    // Node compares an inherited `.constructor` in place of the prototype, so to it these two are equal. Its
    // documentation says the prototype is compared, which is the rule held here.
    Test.case('compares the prototype itself where Node compares the constructor', function() {
        Assert.false(deepStrictEqual(Object.create({}), {}));
    });

    Test.case('compares own enumerable string and symbol keys in any order', function() {
        Assert.true(deepStrictEqual({ a: 1, b: 2, [sharedSymbol]: 3 }, { [sharedSymbol]: 3, b: 2, a: 1 }));
        Assert.true(deepStrictEqual(withHiddenKey(1), withHiddenKey(2)));
        Assert.false(deepStrictEqual({ [sharedSymbol]: 1 }, { [sharedSymbol]: 2 }));
        Assert.false(deepStrictEqual({ a: undefined }, {}));
    });

    Test.case('compares arrays by index and length, a hole counting as missing', function() {
        Assert.true(
            deepStrictEqual(
                sparse(3, [
                    [0, 1],
                    [2, 3],
                ]),
                sparse(3, [
                    [0, 1],
                    [2, 3],
                ]),
            ),
        );
        Assert.false(
            deepStrictEqual(
                sparse(3, [
                    [0, 1],
                    [2, 3],
                ]),
                [1, undefined, 3],
            ),
        );
        Assert.false(deepStrictEqual([1], [1, undefined]));
        Assert.false(deepStrictEqual(arrayWithKey(1), arrayWithKey(2)));
    });

    Test.case('compares `Map` entries in any order, keys compared deeply', function() {
        Assert.true(
            deepStrictEqual(
                new Map([
                    ['a', 1],
                    ['b', 2],
                ]),
                new Map([
                    ['b', 2],
                    ['a', 1],
                ]),
            ),
        );
        Assert.true(deepStrictEqual(new Map([[{ a: 1 }, 'x']]), new Map([[{ a: 1 }, 'x']])));
        Assert.false(deepStrictEqual(new Map([[{ a: 1 }, 'x']]), new Map([[{ a: 2 }, 'x']])));
        Assert.false(deepStrictEqual(new Map([['a', undefined]]), new Map([['b', undefined]])));
    });

    Test.case('compares `Set` members in any order, members compared deeply', function() {
        Assert.true(deepStrictEqual(new Set([{ a: 1 }, { a: 2 }]), new Set([{ a: 2 }, { a: 1 }])));
        Assert.false(deepStrictEqual(new Set([{ a: 1 }, { a: 1 }]), new Set([{ a: 1 }, { a: 2 }])));
        Assert.false(deepStrictEqual(new Set([1, 2]), new Set([1, 3])));
    });

    // Two invalid dates, whose time is NaN, are equal, as NaN is to NaN. Node before 25 holds them unequal, so they stay
    // out of the rows held to what the running Node answers.
    Test.case('compares a `Date` by its time, as a primitive', function() {
        Assert.true(deepStrictEqual(new Date(0), new Date(0)));
        Assert.false(deepStrictEqual(new Date(0), new Date(1)));
        Assert.true(deepStrictEqual(new Date(Number.NaN), new Date(Number.NaN)));
        Assert.false(deepStrictEqual(new Date(Number.NaN), new Date(0)));
    });

    Test.case('compares a `RegExp` by source, flags and lastIndex', function() {
        Assert.true(deepStrictEqual(/a/gu, /a/gu));
        Assert.false(deepStrictEqual(/a/gu, /a/u));
        Assert.false(deepStrictEqual(/a/u, /b/u));
        Assert.false(deepStrictEqual(regularExpressionAt(1), regularExpressionAt(0)));
    });

    Test.case('compares typed arrays, `DataView` and `ArrayBuffer` by their bytes and their type', function() {
        Assert.true(deepStrictEqual(new Uint8Array([1, 2, 3]).subarray(1), new Uint8Array([2, 3])));
        Assert.true(
            deepStrictEqual(new DataView(new Uint8Array([1]).buffer), new DataView(new Uint8Array([1]).buffer)),
        );
        Assert.true(deepStrictEqual(new Uint8Array([1]).buffer, new Uint8Array([1]).buffer));
        Assert.false(deepStrictEqual(new Uint8Array([1]), new Int8Array([1])));
        Assert.false(deepStrictEqual(new Float64Array([0]), new Float64Array([-0])));
        Assert.false(deepStrictEqual(new Uint8Array([1]).buffer, new Uint8Array([2]).buffer));
    });

    Test.case('compares boxed primitives by their value', function() {
        Assert.true(deepStrictEqual(Object(Number.NaN), Object(Number.NaN)));
        Assert.true(deepStrictEqual(Object('a'), Object('a')));
        Assert.false(deepStrictEqual(Object(0), Object(-0)));
        Assert.false(deepStrictEqual(Object(1n), Object(2n)));
        Assert.false(deepStrictEqual(Object(1), 1));
    });

    Test.case('compares an `Error` by name and message as well as own keys', function() {
        Assert.true(deepStrictEqual(errorWithCode('A'), errorWithCode('A')));
        Assert.false(deepStrictEqual(new Error('refused'), new Error('accepted')));
        Assert.false(deepStrictEqual(new TypeError('refused'), new Error('refused')));
        Assert.false(deepStrictEqual(errorWithCode('A'), errorWithCode('B')));
        Assert.false(deepStrictEqual(new Error('a', { cause: 1 }), new Error('a', { cause: 2 })));
    });

    Test.case('compares functions and symbols only by identity', function() {
        Assert.true(deepStrictEqual(sharedFunction, sharedFunction));
        Assert.true(deepStrictEqual(sharedSymbol, sharedSymbol));
        Assert.false(
            deepStrictEqual(
                function(): number {
                    return 1;
                },
                function(): number {
                    return 1;
                },
            ),
        );
        Assert.false(deepStrictEqual(Symbol('a'), Symbol('a')));
    });

    Test.case('compares `WeakMap` and `WeakSet` only by identity', function() {
        Assert.true(deepStrictEqual(sharedWeakMap, sharedWeakMap));
        Assert.false(deepStrictEqual(new WeakMap(), new WeakMap()));
        Assert.false(deepStrictEqual(new WeakSet(), new WeakSet()));
    });

    // Node before 25 holds two distinct promises equal, so they stay out of the rows held to what the running Node
    // answers.
    Test.case("compares a `Promise` only by identity, since what it holds can't be read", function() {
        Assert.true(deepStrictEqual(sharedPromise, sharedPromise));
        Assert.false(deepStrictEqual(Promise.resolve(1), Promise.resolve(1)));
    });

    Test.case('compares a `URL` by its href', function() {
        Assert.true(deepStrictEqual(new URL('https://example.com/a'), new URL('https://example.com/a')));
        Assert.false(deepStrictEqual(new URL('https://example.com/a'), new URL('https://example.com/b')));
    });

    Test.case('ends at a cycle without looping', function() {
        Assert.true(deepStrictEqual(selfHolding(), selfHolding()));
        Assert.true(deepStrictEqual(selfHoldingArray(), selfHoldingArray()));
        Assert.false(deepStrictEqual(selfHolding(), childHolding()));
    });

    Test.table('answers what `isDeepStrictEqual` answers', corpusRows, function(testContext, row) {
        Assert.equal(
            deepStrictEqual(row.actual, row.expected),
            NodeUtil.isDeepStrictEqual(row.actual, row.expected),
            'actual against expected',
        );
        Assert.equal(
            deepStrictEqual(row.expected, row.actual),
            NodeUtil.isDeepStrictEqual(row.expected, row.actual),
            'expected against actual',
        );
    });
});
