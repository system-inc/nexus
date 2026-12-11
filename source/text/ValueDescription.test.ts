// Holds describeValue to each form a failure message describes a value in, and to how it breaks a value across lines
// and cuts one too deep or too long.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { describeValue } from '@nexus/source/text/ValueDescription';

// A class whose instances are described by its name.
class Point {
    readonly x: number;
    readonly y: number;

    constructor(x: number, y: number) {
        this.x = x;
        this.y = y;
    }
}

// A function with a name of its own.
function named(): number {
    return 1;
}

// An object that holds itself.
function selfHolding(): Record<string, unknown> {
    const value: Record<string, unknown> = { name: 'loop' };
    value.self = value;
    return value;
}

// An error whose stack holds only frames, as a browser writes it, without the name and message first.
function errorWithFramesOnly(): Error {
    const error = new RangeError('out of range');
    Object.defineProperty(error, 'stack', { value: 'refuse@https://example.com/app.js:1:2' });
    return error;
}

// Objects nested a given number of levels below the outermost, the innermost holding `end: 1`.
function nested(levels: number): Record<string, unknown> {
    let value: Record<string, unknown> = { end: 1 };
    for(let level = 0; level < levels; level++) {
        value = { inner: value };
    }
    return value;
}

// An array of a length with elements only at the given indices, the rest holes.
function sparse(length: number, held: readonly (readonly [number, unknown])[]): unknown[] {
    const array = new Array<unknown>(length);
    for(const entry of held) {
        array[entry[0]] = entry[1];
    }
    return array;
}

// An object that holds items and a getter counting them, which describing it never calls.
function withSizeGetter(items: readonly number[]): object {
    return {
        items,
        get size(): number {
            return items.length;
        },
    };
}

// A value and how it is described.
interface FormRowInterface {
    readonly name: string;
    readonly value: unknown;
    readonly description: string;
}

const formRows: readonly FormRowInterface[] = [
    { name: 'a string', value: 'tree', description: "'tree'" },
    { name: 'a string with a single quote', value: "it's", description: '"it\'s"' },
    { name: 'a string with both quotes', value: 'it\'s "here"', description: '`it\'s "here"`' },
    { name: 'a string with every quote', value: 'it\'s "here" `now`', description: "'it\\'s \"here\" `now`'" },
    { name: 'a string with control characters', value: 'a\nb\tc\u0000', description: "'a\\nb\\tc\\x00'" },
    { name: 'a string with a backslash', value: 'a\\b', description: "'a\\\\b'" },
    { name: 'a string with a lone surrogate', value: 'a\ud83d', description: "'a\\ud83d'" },
    { name: 'a string with a surrogate pair', value: 'a\u{1f333}', description: "'a\u{1f333}'" },
    { name: 'a number', value: 42, description: '42' },
    { name: 'negative zero', value: -0, description: '-0' },
    { name: 'NaN', value: Number.NaN, description: 'NaN' },
    { name: 'a bigint', value: 1n, description: '1n' },
    { name: 'true', value: true, description: 'true' },
    { name: 'undefined', value: undefined, description: 'undefined' },
    { name: 'null', value: null, description: 'null' },
    { name: 'a symbol', value: Symbol('name'), description: 'Symbol(name)' },
    { name: 'an array', value: [1, 2], description: '[ 1, 2 ]' },
    { name: 'an empty array', value: [], description: '[]' },
    {
        name: 'an array with holes',
        value: sparse(4, [
            [0, 1],
            [3, 4],
        ]),
        description: '[ 1, <2 empty items>, 4 ]',
    },
    { name: 'an array with a key', value: Object.assign([1], { extra: 2 }), description: '[ 1, extra: 2 ]' },
    { name: 'an object', value: { a: 1 }, description: '{ a: 1 }' },
    { name: 'an empty object', value: {}, description: '{}' },
    { name: 'an object with keys to quote', value: { 'a-b': 1, $c: 2 }, description: "{ 'a-b': 1, '$c': 2 }" },
    { name: 'an object with a symbol key', value: { [Symbol.for('k')]: 1 }, description: '{ Symbol(k): 1 }' },
    {
        name: 'an object with a getter',
        value: withSizeGetter([1]),
        description: '{ items: [ 1 ], size: [Getter] }',
    },
    { name: 'an object with no prototype', value: Object.create(null), description: '[Object: null prototype] {}' },
    { name: 'a map', value: new Map([['a', 1]]), description: "Map(1) { 'a' => 1 }" },
    { name: 'an empty map', value: new Map(), description: 'Map(0) {}' },
    { name: 'a set', value: new Set([1, 2]), description: 'Set(2) { 1, 2 }' },
    { name: 'a byte array', value: new Uint8Array([1, 2]), description: 'Uint8Array(2) [ 1, 2 ]' },
    { name: 'an empty byte array', value: new Uint8Array(), description: 'Uint8Array(0) []' },
    { name: 'a float array with negative zero', value: new Float64Array([-0]), description: 'Float64Array(1) [ -0 ]' },
    {
        name: 'an array buffer',
        value: new Uint8Array([1, 255]).buffer,
        description: 'ArrayBuffer { [Uint8Contents]: <01 ff>, [byteLength]: 2 }',
    },
    { name: 'a date', value: new Date(0), description: '1970-01-01T00:00:00.000Z' },
    { name: 'an invalid date', value: new Date(Number.NaN), description: 'Invalid Date' },
    { name: 'a regular expression', value: /re/u, description: '/re/u' },
    { name: 'a named function', value: named, description: '[Function: named]' },
    { name: 'an anonymous function', value: [(): number => 1][0], description: '[Function (anonymous)]' },
    {
        name: 'an async function',
        value: async function load(): Promise<void> {
            await Promise.resolve();
        },
        description: '[AsyncFunction: load]',
    },
    { name: 'a class', value: Point, description: '[class Point]' },
    { name: 'a class instance', value: new Point(1, 2), description: 'Point { x: 1, y: 2 }' },
    { name: 'an error', value: new TypeError('refused'), description: 'TypeError: refused' },
    {
        name: 'an error with a key',
        value: Object.assign(new Error('refused'), { code: 'E' }),
        description: "Error: refused { code: 'E' }",
    },
    {
        name: 'an error with a cause',
        value: new Error('refused', { cause: 'late' }),
        description: "Error: refused { [cause]: 'late' }",
    },
    {
        name: 'an error whose stack holds only frames',
        value: errorWithFramesOnly(),
        description: 'RangeError: out of range',
    },
    { name: 'a boxed number', value: Object(-0), description: '[Number: -0]' },
    { name: 'a boxed string', value: Object('ab'), description: "[String: 'ab']" },
    { name: 'a weak map', value: new WeakMap(), description: 'WeakMap { <items unknown> }' },
    { name: 'a cycle', value: selfHolding(), description: "<ref *1> { name: 'loop', self: [Circular *1] }" },
];

Test.group('describeValue', function() {
    Test.table('describes each form', formRows, function(testContext, row) {
        Assert.equal(describeValue(row.value), row.description);
    });

    Test.case('keeps a value on one line when it fits in 72 columns', function() {
        const value = { first: 'a'.repeat(30), second: 'b'.repeat(17) };
        Assert.equal(describeValue(value), `{ first: '${'a'.repeat(30)}', second: '${'b'.repeat(17)}' }`);
        Assert.count(describeValue(value), 72);
    });

    Test.case('puts each entry on a line of its own when the value is wider than 72 columns', function() {
        const value = { first: 'a'.repeat(30), second: 'b'.repeat(18) };
        Assert.equal(
            describeValue(value),
            ['{', `  first: '${'a'.repeat(30)}',`, `  second: '${'b'.repeat(18)}'`, '}'].join('\n'),
        );
    });

    Test.case('breaks a value whose entry spans lines, indenting two spaces a level', function() {
        const value = { outer: { first: 'a'.repeat(40), second: 'b'.repeat(40) }, after: 1 };
        Assert.equal(
            describeValue(value),
            [
                '{',
                '  outer: {',
                `    first: '${'a'.repeat(40)}',`,
                `    second: '${'b'.repeat(40)}'`,
                '  },',
                '  after: 1',
                '}',
            ].join('\n'),
        );
    });

    Test.case('names an object or array past depth 12', function() {
        Assert.contains(describeValue(nested(12)), 'end: 1');
        Assert.contains(describeValue(nested(13)), 'inner: [Object]');
        Assert.doesNotContain(describeValue(nested(13)), 'end: 1');
        Assert.contains(describeValue({ list: [[[[[[[[[[[[[1]]]]]]]]]]]]] }), '[ [Array] ]');
    });

    Test.case('counts the items past 300', function() {
        const description = describeValue(
            Array.from({ length: 302 }, function() {
                return 0;
            }),
        );
        Assert.endsWith(description, '  0,\n  ... 2 more items\n]');
        Assert.contains(
            describeValue(
                new Set(
                    Array.from({ length: 301 }, function(item, index) {
                        return index;
                    }),
                ),
            ),
            '... 1 more item\n',
        );
    });

    Test.case('cuts a string past 4000 characters', function() {
        Assert.equal(describeValue('x'.repeat(4005)), `'${'x'.repeat(4000)}'... 5 more characters`);
        Assert.equal(describeValue('x'.repeat(4001)), `'${'x'.repeat(4000)}'... 1 more character`);
    });
});
