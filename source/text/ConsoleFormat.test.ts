// Holds formatAsConsoleDoes to what Node's own util.format prints for the same values, and names each place it differs.

// Dependencies - Node
import * as NodeUtil from 'node:util';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { formatAsConsoleDoes } from '@nexus/source/text/ConsoleFormat';

// A class whose instances are described by its name.
class Point {
    readonly x: number;
    readonly y: number;

    constructor(x: number, y: number) {
        this.x = x;
        this.y = y;
    }
}

// A function with a name of its own, which `%s` prints as its source.
function named(): number {
    return 1;
}

// An object that holds itself.
function selfHolding(): Record<string, unknown> {
    const value: Record<string, unknown> = { name: 'loop' };
    value.self = value;
    return value;
}

// Values console.log might be given, by what they show.
interface ValuesRowInterface {
    readonly name: string;
    readonly values: readonly unknown[];
}

const sameRows: readonly ValuesRowInterface[] = [
    { name: 'nothing', values: [] },
    { name: 'a string alone', values: ['plain'] },
    { name: 'a string alone keeps its %%', values: ['100%% %s'] },
    { name: 'strings joined with spaces', values: ['a', 'b'] },
    { name: 'a first value that is no string', values: [1, 'b', { c: 1 }] },
    { name: 'undefined and null', values: [undefined, null] },
    { name: 'a string with a line break', values: ['a\nb', 'c'] },
    { name: '%s with a string', values: ['%s!', 'a'] },
    { name: '%s with values left after it', values: ['%s', 'a', 'b', 3, { d: 1 }] },
    { name: '%s with no value left', values: ['%s:%s', 'a'] },
    { name: '%s with a number, a negative zero and a bigint', values: ['%s %s %s', 1.5, -0, 5n] },
    { name: '%s with null, undefined and a symbol', values: ['%s %s %s', null, undefined, Symbol('mark')] },
    { name: '%s with a plain object', values: ['%s', { a: 1, b: 'two' }] },
    { name: '%s with an array', values: ['%s', [1, 'a']] },
    { name: '%s with a class instance', values: ['%s', new Point(1, 2)] },
    {
        name: "%s with an object whose prototype has a toString of the code's own",
        values: ['%s', Object.create({ toString: () => 'a label' })],
    },
    { name: '%s with an object that has a toString', values: ['%s', { toString: () => 'own' }] },
    {
        name: '%s with an object that has a Symbol.toPrimitive',
        values: ['%s', { [Symbol.toPrimitive]: () => 'primitive' }],
    },
    { name: '%s with an object with no prototype', values: ['%s', Object.create(null)] },
    { name: '%s with a date', values: ['%s', new Date(0)] },
    { name: '%s with a regular expression', values: ['%s', /re/gu] },
    { name: '%s with a map', values: ['%s', new Map([['k', 1]])] },
    {
        name: '%s with a typed array, which turns into a string as an array does',
        values: ['%s', new Uint8Array([1, 2])],
    },
    { name: '%s with a function', values: ['%s', named] },
    { name: '%d with a number, a negative zero and a string', values: ['%d %d %d', 42, -0, '42.5'] },
    { name: '%d with a bigint, a symbol, an object and null', values: ['%d %d %d %d', 10n, Symbol('s'), {}, null] },
    {
        name: '%i with a decimal, hex, signed hex and a negative fraction',
        values: ['%i %i %i %i %i', 42.9, '0x10', ' -0X1f', '010', -0.5],
    },
    { name: '%i with a bigint and a symbol', values: ['%i %i', 7n, Symbol('s')] },
    { name: '%f with text, a bigint, a symbol and no number', values: ['%f %f %f %f', '1.5abc', 2n, Symbol('s'), 'x'] },
    { name: '%j with an object', values: ['%j', { a: [1, 'b'] }] },
    { name: '%j with a string and undefined', values: ['%j %j', 'text', undefined] },
    { name: '%j with an object that holds itself', values: ['%j', selfHolding()] },
    { name: '%O with an object and a map', values: ['%O %O', { a: 1, b: 'two' }, new Map([['k', 1]])] },
    { name: '%o with a string', values: ['%o', 'str'] },
    { name: '%c takes its value and prints nothing', values: ['%cred%s', 'color: red', '!'] },
    { name: '%% with a value after it', values: ['100%% %s', 'sure'] },
    { name: '%%%s', values: ['%%%s', 'v'] },
    { name: '%s%%', values: ['%s%%', 'v'] },
    { name: 'an unknown directive stays as written', values: ['%x %s', 'v'] },
    { name: 'a % at the end stays as written', values: ['end %', 'v'] },
    { name: 'a lone %', values: ['%', 'v'] },
    { name: 'a nested object as a value left after the directives', values: ['%s', 'a', { b: { c: 1 } }, null] },
    { name: 'a set and an array as values', values: [new Set([1]), [1, [2]]] },
];

// Values whose text differs from util.format's, the text this prints, and why.
interface DifferenceRowInterface extends ValuesRowInterface {
    readonly text: string;
}

const differenceRows: readonly DifferenceRowInterface[] = [
    // describeValue prints an error's first line, where inspect prints its whole stack.
    { name: 'an error is its first line', values: ['%s', new Error('boom')], text: 'Error: boom' },
    // describeValue opens 12 levels where console opens 2.
    {
        name: 'a value is opened past depth 2',
        values: [{ a: { b: { c: { d: 1 } } } }],
        text: '{ a: { b: { c: { d: 1 } } } }',
    },
    // util.format's %s opens no level below the object's own; describeValue has no such bound.
    { name: '%s opens an object past its first level', values: ['%s', { a: { b: 1 } }], text: '{ a: { b: 1 } }' },
    // util.format's %o shows hidden keys, as inspect's showHidden does; this describes as %O does.
    { name: "%o shows no hidden keys, like an array's length", values: ['%o', [1, 2]], text: '[ 1, 2 ]' },
];

Test.group('formatAsConsoleDoes', function() {
    Test.table('prints what util.format prints', sameRows, function(testContext, row) {
        Assert.equal(formatAsConsoleDoes(...row.values), NodeUtil.format(...row.values));
    });

    Test.table('differs from util.format only where describeValue does', differenceRows, function(testContext, row) {
        Assert.equal(formatAsConsoleDoes(...row.values), row.text);
        Assert.notEqual(NodeUtil.format(...row.values), row.text);
    });

    Test.case('throws for %j of a bigint, as util.format does', function() {
        Assert.throws(
            function() {
                formatAsConsoleDoes('%j', 1n);
            },
            { name: 'TypeError' },
        );
        Assert.throws(
            function() {
                NodeUtil.format('%j', 1n);
            },
            { name: 'TypeError' },
        );
    });
});
