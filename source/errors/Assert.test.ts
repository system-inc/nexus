/*
 * Checks every assertion against what it passes, the whole message it fails with, its Check twin answering the same
 * failure as a value, and the types it narrows; and checks AssertionError and collectAssertionFailures against what
 * they promise. Assert.throws and Assert.rejects check each failure here but their own, which are caught by hand, so
 * neither
 * judges itself.
 */

// Dependencies - Nexus
import {
    Assert,
    AssertionError,
    Check,
    collectAssertionFailures,
    rethrowAssertionError,
    Shape,
} from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// Asserts that call fails with an AssertionError whose whole message is message.
function failsSaying(call: () => unknown, message: string): void {
    Assert.throws(call, { name: 'AssertionError', message });
}

// Asserts that a promise, or a call returning one, rejects with an AssertionError whose whole message is message.
async function rejectsSaying(
    promiseOrCall: Promise<unknown> | (() => Promise<unknown>),
    message: string,
): Promise<void> {
    await Assert.rejects(promiseOrCall, { name: 'AssertionError', message });
}

// A listener for failures collected apart, which lets each go: the caller reads it from the throw.
function letFailureGo(): void {
    // Nothing is kept, so the case doesn't count the failure as one something swallowed.
}

/*
 * The message of the AssertionError call throws, or undefined when it throws none, caught here rather than by
 * Assert.throws: a broken Assert.throws checking its own failures would pass them. The failure is collected apart, so
 * the case doesn't count it as one something swallowed.
 */
function failureMessageOf(call: () => unknown): string | undefined {
    try {
        collectAssertionFailures(letFailureGo, call);
    }
    catch(thrown) {
        return thrown instanceof AssertionError ? thrown.message : undefined;
    }
    return undefined;
}

// The message of the AssertionError the promise call returns rejects with, caught here rather than by Assert.rejects,
// for the same reason.
async function rejectionMessageOf(call: () => Promise<unknown>): Promise<string | undefined> {
    try {
        await collectAssertionFailures(letFailureGo, call);
    }
    catch(rejection) {
        return rejection instanceof AssertionError ? rejection.message : undefined;
    }
    return undefined;
}

type ShapeType = 'Square' | 'Triangle';

const shapes: readonly ShapeType[] = ['Square', 'Triangle'];

// A switch over every shape, whose default the compiler sees as unreachable.
function sidesOf(shape: ShapeType): number {
    switch(shape) {
        case 'Square':
            return 4;
        case 'Triangle':
            return 3;
        default:
            return Assert.impossible(shape);
    }
}

// A guard that says every value is never, so a value typed never can be checked at runtime, as a switch's default checks
// one that came from outside the types.
function isNever(value: unknown): value is never {
    return value !== Symbol.for('never');
}

// The value, typed never, as code written never to see it would see it arrive.
function arrivedAnyway(value: unknown): never {
    if(isNever(value)) {
        return value;
    }
    return Assert.fail('isNever answers true for every value');
}

// A result as Adamic's hosts shape one.
type ResultType =
    { readonly outcome: 'Success'; readonly value: number } | { readonly outcome: 'Failure'; readonly message: string };

function succeeding(value: number): ResultType {
    return { outcome: 'Success', value };
}

function failing(message: string): ResultType {
    return { outcome: 'Failure', message };
}

// Two points of two classes by the same name, which print alike and differ by prototype.
function pointOfOneClass(): object {
    class Point {
        readonly x = 1;
    }
    return new Point();
}

function pointOfAnotherClass(): object {
    class Point {
        readonly x = 1;
    }
    return new Point();
}

// A generator that has finished, whose throw throws what it is given as it is: a way to throw a value that isn't an
// Error, as code outside this house may.
function* finished(): Generator<never, void, unknown> {
    // Yields nothing.
}

Test.group('Assert.true', function() {
    Test.case('passes a true condition', function() {
        Assert.true(true);
        Assert.true(1 < 2, 'one is below two');
    });

    Test.case('fails a false condition', function() {
        failsSaying(function() {
            Assert.true(false);
        }, 'Assert.true failed: the condition is false');
    });

    Test.case('says its reason on a line after the headline', function() {
        failsSaying(function() {
            Assert.true(false, 'the list was sorted');
        }, 'Assert.true failed: the condition is false\nreason: the list was sorted');
    });

    Test.case('narrows on its condition', function() {
        const values: (string | number)[] = ['text'];
        const value = values[0];
        Assert.true(typeof value === 'string');
        // This line compiles only because Assert.true narrowed value to a string.
        const text: string = value;
        Assert.equal(text.length, 4);
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.true(true), { outcome: 'Success' });
        Assert.equal(Check.true(false, 'the list was sorted'), {
            outcome: 'Failure',
            message: 'Check.true failed: the condition is false\nreason: the list was sorted',
        });
    });
});

Test.group('Assert.false', function() {
    Test.case('passes a false condition', function() {
        Assert.false(false);
        Assert.false(2 < 1, 'two is above one');
    });

    Test.case('fails a true condition', function() {
        failsSaying(function() {
            Assert.false(true, 'the queue was drained');
        }, 'Assert.false failed: the condition is true\nreason: the queue was drained');
    });

    Test.case('narrows a boolean it is given to false', function() {
        const flags: boolean[] = [false];
        const flag = Assert.exists(flags[0]);
        Assert.false(flag);
        // This line compiles only because Assert.false narrowed flag to false.
        const off: false = flag;
        Assert.equal(off, false);
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.false(false), { outcome: 'Success' });
        Assert.equal(Check.false(true), { outcome: 'Failure', message: 'Check.false failed: the condition is true' });
    });
});

Test.group('Assert.exists', function() {
    Test.table(
        'passes a value that is there and answers it',
        [
            { name: 'zero', value: 0 },
            { name: 'empty text', value: '' },
            { name: 'false', value: false },
            { name: 'not a number', value: Number.NaN },
            { name: 'object', value: { key: 'value' } },
        ],
        function(testContext, row) {
            Assert.same(Assert.exists(row.value), row.value);
            Assert.equal(Check.exists(row.value), { outcome: 'Success' });
        },
    );

    Test.case('answers the value narrowed to one that is there', function() {
        // This line compiles only because Assert.exists answers a number, not a number or undefined.
        const found: number = Assert.exists(new Map([['one', 1]]).get('one'));
        Assert.equal(found, 1);
    });

    Test.case('fails null and undefined, saying which', function() {
        failsSaying(function() {
            Assert.exists(null);
        }, 'Assert.exists failed: the value is null');
        failsSaying(function() {
            Assert.exists(undefined, 'the map has every key');
        }, 'Assert.exists failed: the value is undefined\nreason: the map has every key');
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.exists(null), { outcome: 'Failure', message: 'Check.exists failed: the value is null' });
        Assert.equal(Check.exists(undefined, 'the map has every key'), {
            outcome: 'Failure',
            message: 'Check.exists failed: the value is undefined\nreason: the map has every key',
        });
    });
});

Test.group('Assert.missing', function() {
    Test.case('passes null and undefined', function() {
        Assert.missing(null);
        Assert.missing(undefined);
    });

    Test.case('narrows the value to null or undefined', function() {
        const values: string[] = [];
        const value = values[0];
        Assert.missing(value);
        // This line compiles only because Assert.missing narrowed value to undefined.
        const nothing: undefined = value;
        Assert.equal(nothing, undefined);
    });

    Test.case('fails a value that is there, saying it', function() {
        failsSaying(function() {
            Assert.missing(0);
        }, 'Assert.missing failed: the value exists\ncame: 0');
        failsSaying(function() {
            Assert.missing('', 'the field was cleared');
        }, "Assert.missing failed: the value exists\nreason: the field was cleared\ncame: ''");
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.missing(undefined), { outcome: 'Success' });
        Assert.equal(Check.missing(false), {
            outcome: 'Failure',
            message: 'Check.missing failed: the value exists\ncame: false',
        });
    });
});

Test.group('Assert.impossible', function() {
    Test.case('compiles in the default of a switch over every variant', function() {
        Assert.equal(sidesOf('Square'), 4);
        Assert.equal(sidesOf('Triangle'), 3);
    });

    Test.case('fails naming a value that arrived anyway', function() {
        failsSaying(function() {
            sidesOf(arrivedAnyway('Circle'));
        }, "Assert.impossible failed: a value the code was written never to see came\ncame: 'Circle'");
        failsSaying(function() {
            Assert.impossible(arrivedAnyway({ kind: 'Circle', radius: 2 }));
        }, "Assert.impossible failed: a value the code was written never to see came\ncame: { kind: 'Circle', radius: 2 }");
    });
});

Test.group('Assert.fail', function() {
    Test.case('fails saying its message', function() {
        failsSaying(function() {
            Assert.fail('the queue is closed');
        }, 'Assert.fail: the queue is closed');
    });

    Test.case('ends a path the compiler then sees as ended', function() {
        function first(values: readonly number[]): number {
            const value = values[0];
            if(value === undefined) {
                return Assert.fail('the list is empty');
            }
            return value;
        }
        Assert.equal(first([7]), 7);
        failsSaying(function() {
            first([]);
        }, 'Assert.fail: the list is empty');
    });
});

Test.group('Assert.equal', function() {
    Test.table(
        'passes a value deeply equal',
        [
            { name: 'number', actual: 1, expected: 1 },
            { name: 'not a number', actual: Number.NaN, expected: Number.NaN },
            { name: 'nested object', actual: { list: [1, { deep: true }] }, expected: { list: [1, { deep: true }] } },
            { name: 'map', actual: new Map([['a', 1]]), expected: new Map([['a', 1]]) },
            { name: 'set in another order', actual: new Set([1, 2]), expected: new Set([2, 1]) },
        ],
        function(testContext, row) {
            Assert.equal<unknown>(row.actual, row.expected);
            Assert.equal(Check.equal<unknown>(row.actual, row.expected), { outcome: 'Success' });
        },
    );

    Test.case('fails saying both values', function() {
        failsSaying(function() {
            Assert.equal(1, 2);
        }, 'Assert.equal failed: the values differ\nexpected: 2\ncame:     1');
        failsSaying(function() {
            Assert.equal(0, -0, 'the sign is kept');
        }, 'Assert.equal failed: the values differ\nreason: the sign is kept\nexpected: -0\ncame:     0');
    });

    Test.case('fails a value that spans lines with a line diff', function() {
        failsSaying(function() {
            Assert.equal(
                { planet: 'Mars', moons: 2, color: 'red', rings: false, distanceInKilometers: 227_900_000 },
                { planet: 'Mars', moons: 3, color: 'red', rings: false, distanceInKilometers: 227_900_000 },
            );
        }, ['Assert.equal failed: the values differ', '(- expected, + came)', '  {', "    planet: 'Mars',", '-   moons: 3,', '+   moons: 2,', "    color: 'red',", '    rings: false,', '    distanceInKilometers: 227900000', '  }'].join('\n'));
    });

    Test.case('fails values that print alike, saying they differ unseen', function() {
        failsSaying(function() {
            Assert.equal(pointOfAnotherClass(), pointOfOneClass());
        }, ['Assert.equal failed: the values differ', 'expected: Point { x: 1 }', 'came:     Point { x: 1 }', "They print the same but differ, by prototype or by a property that doesn't print."].join('\n'));
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.equal('left', 'right', 'the names match'), {
            outcome: 'Failure',
            message:
                "Check.equal failed: the values differ\nreason: the names match\nexpected: 'right'\ncame:     'left'",
        });
    });
});

Test.group('Assert.notEqual', function() {
    Test.case('passes values that differ', function() {
        Assert.notEqual(1, 2);
        Assert.notEqual(0, -0);
        Assert.notEqual<object>({ a: 1 }, { a: 2 });
    });

    Test.case('fails values deeply equal, saying the value', function() {
        failsSaying(function() {
            Assert.notEqual({ a: 1 }, { a: 1 }, 'the copy was changed');
        }, 'Assert.notEqual failed: the values are equal\nreason: the copy was changed\nboth: { a: 1 }');
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.notEqual(1, 2), { outcome: 'Success' });
        Assert.equal(Check.notEqual([1], [1]), {
            outcome: 'Failure',
            message: 'Check.notEqual failed: the values are equal\nboth: [ 1 ]',
        });
    });
});

Test.group('Assert.same', function() {
    Test.case('passes the very same value', function() {
        const object = { a: 1 };
        Assert.same(object, object);
        Assert.same(Number.NaN, Number.NaN);
        Assert.same('text', 'text');
    });

    Test.case('narrows a union by the discriminant it asserts is one value', function() {
        const results: readonly (
            { readonly outcome: 'Read'; readonly port: number } | { readonly outcome: 'Refused' }
        )[] = [{ outcome: 'Read', port: 8080 }];
        const read = Assert.exists(results[0]);
        Assert.same(read.outcome, 'Read');
        // Reads compile only because the assertion narrowed read to its Read member.
        Assert.equal(read.port, 8080);
    });

    Test.case("fails an equal value that isn't the very same", function() {
        failsSaying(function() {
            Assert.same({ a: 1 }, { a: 1 });
        }, 'Assert.same failed: the values are equal but not the very same\nboth: { a: 1 }');
    });

    Test.case('fails a value that differs, saying both', function() {
        failsSaying(function() {
            Assert.same(1, 2, 'the cache answers what it keeps');
        }, 'Assert.same failed: the values differ\nreason: the cache answers what it keeps\nexpected: 2\ncame:     1');
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        const object = { a: 1 };
        Assert.equal(Check.same(object, object), { outcome: 'Success' });
        Assert.equal(Check.same(0, -0), {
            outcome: 'Failure',
            message: 'Check.same failed: the values differ\nexpected: -0\ncame:     0',
        });
    });
});

Test.group('Assert.notSame', function() {
    Test.case("passes an equal value that isn't the very same", function() {
        Assert.notSame({ a: 1 }, { a: 1 });
        Assert.notSame(0, -0);
    });

    Test.case('fails the very same value, saying it', function() {
        const object = { a: 1 };
        failsSaying(function() {
            Assert.notSame(object, object, 'the copy is new');
        }, 'Assert.notSame failed: both are the very same value\nreason: the copy is new\nboth: { a: 1 }');
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.notSame([1], [1]), { outcome: 'Success' });
        Assert.equal(Check.notSame(1, 1), {
            outcome: 'Failure',
            message: 'Check.notSame failed: both are the very same value\nboth: 1',
        });
    });
});

Test.group('Assert.instanceOf', function() {
    Test.case('passes an instance of the class or of a class under it', function() {
        Assert.instanceOf(new Date(0), Date);
        Assert.instanceOf(new AssertionError('broken'), Error);
    });

    Test.case('narrows the value to the class', function() {
        const value: unknown = new Date(0);
        Assert.instanceOf(value, Date);
        // This line compiles only because Assert.instanceOf narrowed value to a Date.
        Assert.equal(value.getTime(), 0);
    });

    Test.case('fails saying what the value is and what it came as', function() {
        failsSaying(function() {
            Assert.instanceOf('2026-12-05', Date);
        }, "Assert.instanceOf failed: the value is a string, not a Date\ncame: '2026-12-05'");
        failsSaying(function() {
            Assert.instanceOf(pointOfOneClass(), Date, 'the field is a time');
        }, 'Assert.instanceOf failed: the value is a Point, not a Date\nreason: the field is a time\ncame: Point { x: 1 }');
    });

    Test.case('says an before a name that opens on a vowel', function() {
        failsSaying(function() {
            Assert.instanceOf([], Error);
        }, 'Assert.instanceOf failed: the value is an Array, not an Error\ncame: []');
        failsSaying(function() {
            Assert.instanceOf(Object.create(null), Date);
        }, 'Assert.instanceOf failed: the value is an object, not a Date\ncame: [Object: null prototype] {}');
    });

    Test.case('says null and undefined as themselves', function() {
        failsSaying(function() {
            Assert.instanceOf(undefined, Date);
        }, 'Assert.instanceOf failed: the value is undefined, not a Date\ncame: undefined');
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.instanceOf(new Date(0), Date), { outcome: 'Success' });
        Assert.equal(Check.instanceOf(null, Date), {
            outcome: 'Failure',
            message: 'Check.instanceOf failed: the value is null, not a Date\ncame: null',
        });
    });
});

Test.group('Assert.oneOf', function() {
    Test.case('passes a value deeply equal to one allowed', function() {
        Assert.oneOf('Triangle', shapes);
        Assert.oneOf({ x: 1 }, [{ x: 2 }, { x: 1 }]);
    });

    Test.case('narrows the value to those allowed', function() {
        const names: string[] = ['Square'];
        const name = Assert.exists(names[0]);
        Assert.oneOf(name, shapes);
        // This line compiles only because Assert.oneOf narrowed name from a string to a ShapeType.
        Assert.equal(sidesOf(name), 4);
    });

    Test.case('fails saying those allowed and what came', function() {
        failsSaying(function() {
            Assert.oneOf('Circle', shapes, 'the form offers only these');
        }, "Assert.oneOf failed: the value is none of those allowed\nreason: the form offers only these\nallowed: [ 'Square', 'Triangle' ]\ncame:    'Circle'");
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.oneOf(2, [1, 2]), { outcome: 'Success' });
        Assert.equal(Check.oneOf(3, [1, 2]), {
            outcome: 'Failure',
            message: 'Check.oneOf failed: the value is none of those allowed\nallowed: [ 1, 2 ]\ncame:    3',
        });
    });
});

Test.group('Assert.count', function() {
    Test.table(
        'passes the size of each kind of collection',
        [
            { name: 'text, by its length', collection: 'abc', size: 3 },
            { name: 'array, by its length', collection: [1, 2], size: 2 },
            { name: 'set, by its size', collection: new Set([1, 2, 3, 4]), size: 4 },
            { name: 'map, by its size', collection: new Map([['a', 1]]), size: 1 },
            { name: 'empty text', collection: '', size: 0 },
        ],
        function(testContext, row) {
            Assert.count(row.collection, row.size);
            Assert.equal(Check.count(row.collection, row.size), { outcome: 'Success' });
        },
    );

    Test.case('fails saying how many it has and of what', function() {
        failsSaying(function() {
            Assert.count([1, 2], 3);
        }, 'Assert.count failed: it has 2 items, not 3\ncollection: [ 1, 2 ]');
        failsSaying(function() {
            Assert.count('abc', 2, 'codes are two letters');
        }, "Assert.count failed: it has 3 characters, not 2\nreason: codes are two letters\ncollection: 'abc'");
    });

    Test.table(
        'says one in the singular and every other count in the plural',
        [
            { name: 'no items', collection: [], said: 'it has 0 items, not 5\ncollection: []' },
            { name: 'one item', collection: [7], said: 'it has 1 item, not 5\ncollection: [ 7 ]' },
            { name: 'one character', collection: 'a', said: "it has 1 character, not 5\ncollection: 'a'" },
            { name: 'no characters', collection: '', said: "it has 0 characters, not 5\ncollection: ''" },
        ],
        function(testContext, row) {
            failsSaying(function() {
                Assert.count(row.collection, 5);
            }, `Assert.count failed: ${row.said}`);
        },
    );

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.count(new Set(['a']), 2), {
            outcome: 'Failure',
            message: "Check.count failed: it has 1 item, not 2\ncollection: Set(1) { 'a' }",
        });
    });
});

Test.group('Assert.empty', function() {
    Test.table(
        'passes each kind of collection when empty',
        [
            { name: 'text', collection: '' },
            { name: 'array', collection: [] },
            { name: 'set', collection: new Set() },
            { name: 'map', collection: new Map() },
        ],
        function(testContext, row) {
            Assert.empty(row.collection);
            Assert.equal(Check.empty(row.collection), { outcome: 'Success' });
        },
    );

    Test.case('fails saying how many it has', function() {
        failsSaying(function() {
            Assert.empty([1, 2]);
        }, 'Assert.empty failed: it has 2 items\ncollection: [ 1, 2 ]');
        failsSaying(function() {
            Assert.empty('a', 'the field was cleared');
        }, "Assert.empty failed: it has 1 character\nreason: the field was cleared\ncollection: 'a'");
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.empty(new Map([['a', 1]])), {
            outcome: 'Failure',
            message: "Check.empty failed: it has 1 item\ncollection: Map(1) { 'a' => 1 }",
        });
    });
});

Test.group('Assert.notEmpty', function() {
    Test.table(
        'passes each kind of collection containing one',
        [
            { name: 'text', collection: 'a' },
            { name: 'array', collection: [undefined] },
            { name: 'set', collection: new Set([0]) },
            { name: 'map', collection: new Map([['a', 1]]) },
        ],
        function(testContext, row) {
            Assert.notEmpty(row.collection);
            Assert.equal(Check.notEmpty(row.collection), { outcome: 'Success' });
        },
    );

    Test.case('fails an empty collection', function() {
        failsSaying(function() {
            Assert.notEmpty([]);
        }, 'Assert.notEmpty failed: it is empty');
        failsSaying(function() {
            Assert.notEmpty('', 'every name is given');
        }, 'Assert.notEmpty failed: it is empty\nreason: every name is given');
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.notEmpty(new Set()), { outcome: 'Failure', message: 'Check.notEmpty failed: it is empty' });
    });
});

Test.group('Assert.contains', function() {
    Test.case('passes text containing the part', function() {
        Assert.contains('the quick fox', 'quick');
        Assert.contains('the quick fox', '');
    });

    Test.case('passes a collection containing an item deeply equal', function() {
        Assert.contains([1, 2, 3], 2);
        Assert.contains([{ x: 1 }], { x: 1 });
        Assert.contains(new Set(['a', 'b']), 'b');
    });

    Test.case('fails text without the part, saying both', function() {
        failsSaying(function() {
            Assert.contains('the quick fox', 'slow', 'the summary names the speed');
        }, "Assert.contains failed: the text doesn't contain the part\nreason: the summary names the speed\npart: 'slow'\ntext: 'the quick fox'");
    });

    Test.case('fails a collection without the item, saying both', function() {
        failsSaying(function() {
            Assert.contains([1, 2], 3);
        }, "Assert.contains failed: the collection doesn't contain the item\nitem:       3\ncollection: [ 1, 2 ]");
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.contains('abc', 'b'), { outcome: 'Success' });
        Assert.equal(Check.contains(new Set([1]), 2), {
            outcome: 'Failure',
            message:
                "Check.contains failed: the collection doesn't contain the item\nitem:       2\ncollection: Set(1) { 1 }",
        });
        Assert.equal(Check.contains('abc', 'z'), {
            outcome: 'Failure',
            message: "Check.contains failed: the text doesn't contain the part\npart: 'z'\ntext: 'abc'",
        });
    });
});

Test.group('Assert.doesNotContain', function() {
    Test.case('passes text without the part', function() {
        Assert.doesNotContain('the quick fox', 'slow');
    });

    Test.case('passes a collection without an item deeply equal', function() {
        Assert.doesNotContain([1, 2], 3);
        Assert.doesNotContain([{ x: 1 }], { x: 2 });
    });

    Test.case('fails text containing the part, saying both', function() {
        failsSaying(function() {
            Assert.doesNotContain('the quick fox', 'quick');
        }, "Assert.doesNotContain failed: the text contains the part\npart: 'quick'\ntext: 'the quick fox'");
    });

    Test.case('fails a collection containing the item, saying both', function() {
        failsSaying(function() {
            Assert.doesNotContain([{ x: 1 }], { x: 1 }, 'the item was removed');
        }, 'Assert.doesNotContain failed: the collection contains the item\nreason: the item was removed\nitem:       { x: 1 }\ncollection: [ { x: 1 } ]');
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.doesNotContain('abc', 'z'), { outcome: 'Success' });
        Assert.equal(Check.doesNotContain('abc', 'b'), {
            outcome: 'Failure',
            message: "Check.doesNotContain failed: the text contains the part\npart: 'b'\ntext: 'abc'",
        });
        Assert.equal(Check.doesNotContain([1], 1), {
            outcome: 'Failure',
            message: 'Check.doesNotContain failed: the collection contains the item\nitem:       1\ncollection: [ 1 ]',
        });
    });
});

Test.group('Assert.atLeast', function() {
    Test.case('passes the bound itself and past it', function() {
        Assert.atLeast(2, 2);
        Assert.atLeast(3, 2);
        Assert.atLeast(2n, 1n);
    });

    Test.case('fails a value below the bound, saying both', function() {
        failsSaying(function() {
            Assert.atLeast(1, 2, 'a pair takes two');
        }, 'Assert.atLeast failed: 1 is below 2\nreason: a pair takes two\nat least: 2\ncame:     1');
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.atLeast(5, 5), { outcome: 'Success' });
        Assert.equal(Check.atLeast(4n, 5n), {
            outcome: 'Failure',
            message: 'Check.atLeast failed: 4 is below 5\nat least: 5\ncame:     4',
        });
    });
});

Test.group('Assert.atMost', function() {
    Test.case('passes the bound itself and under it', function() {
        Assert.atMost(2, 2);
        Assert.atMost(1, 2);
        Assert.atMost(1n, 2n);
    });

    Test.case('fails a value above the bound, saying both', function() {
        failsSaying(function() {
            Assert.atMost(3, 2, 'a pair has two');
        }, 'Assert.atMost failed: 3 is above 2\nreason: a pair has two\nat most: 2\ncame:    3');
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.atMost(5, 5), { outcome: 'Success' });
        Assert.equal(Check.atMost(6, 5), {
            outcome: 'Failure',
            message: 'Check.atMost failed: 6 is above 5\nat most: 5\ncame:    6',
        });
    });
});

Test.group('Assert.between', function() {
    Test.table(
        'passes a value from low to high, both ends included',
        [
            { name: 'low end', value: 1 },
            { name: 'middle', value: 2 },
            { name: 'high end', value: 3 },
        ],
        function(testContext, row) {
            Assert.between(row.value, 1, 3);
            Assert.equal(Check.between(row.value, 1, 3), { outcome: 'Success' });
        },
    );

    Test.case('fails a value below low, saying the range', function() {
        failsSaying(function() {
            Assert.between(0, 1, 3);
        }, 'Assert.between failed: 0 is below 1 to 3\nbetween: 1 and 3, both included\ncame:    0');
    });

    Test.case('fails a value above high, saying the range', function() {
        failsSaying(function() {
            Assert.between(4n, 1n, 3n, 'a die has three faces here');
        }, 'Assert.between failed: 4 is above 1 to 3\nreason: a die has three faces here\nbetween: 1 and 3, both included\ncame:    4');
    });

    Test.case('fails not a number, saying it is outside the range', function() {
        failsSaying(function() {
            Assert.between(Number.NaN, 1, 3);
        }, 'Assert.between failed: NaN is outside 1 to 3\nbetween: 1 and 3, both included\ncame:    NaN');
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.between(10, 1, 3), {
            outcome: 'Failure',
            message: 'Check.between failed: 10 is above 1 to 3\nbetween: 1 and 3, both included\ncame:    10',
        });
    });
});

Test.group('Assert.near', function() {
    Test.case('passes a number within its tolerance, the tolerance included', function() {
        Assert.near(0.1 + 0.2, 0.3, 1e-9);
        Assert.near(1.5, 1, 0.5);
        Assert.near(0.5, 1, 0.5);
    });

    Test.case('fails a number past its tolerance, saying how far', function() {
        failsSaying(function() {
            Assert.near(2, 1, 0.5, 'the reading is steady');
        }, 'Assert.near failed: 2 is 1 from 1, past 0.5\nreason: the reading is steady\nexpected: 1, give or take 0.5\ncame:     2');
    });

    Test.case('fails not a number, which is near nothing', function() {
        failsSaying(function() {
            Assert.near(Number.NaN, 1, 0.5);
        }, 'Assert.near failed: NaN is NaN from 1, past 0.5\nexpected: 1, give or take 0.5\ncame:     NaN');
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.near(1, 1, 0), { outcome: 'Success' });
        Assert.equal(Check.near(0, 1, 0.25), {
            outcome: 'Failure',
            message: 'Check.near failed: 0 is 1 from 1, past 0.25\nexpected: 1, give or take 0.25\ncame:     0',
        });
    });
});

Test.group('Assert.matches', function() {
    Test.case('passes text the pattern is found in', function() {
        Assert.matches('order 42 shipped', /\d+/u);
        Assert.matches('order 42 shipped', /^order/u);
    });

    Test.case("fails text the pattern isn't in, saying both", function() {
        failsSaying(function() {
            Assert.matches('order shipped', /\d+/u, 'every order is numbered');
        }, "Assert.matches failed: the pattern isn't in the text\nreason: every order is numbered\npattern: /\\d+/u\ntext:    'order shipped'");
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.matches('abc', /b/u), { outcome: 'Success' });
        Assert.equal(Check.matches('abc', /z/u), {
            outcome: 'Failure',
            message: "Check.matches failed: the pattern isn't in the text\npattern: /z/u\ntext:    'abc'",
        });
    });
});

Test.group('Assert.doesNotMatch', function() {
    Test.case("passes text the pattern isn't in", function() {
        Assert.doesNotMatch('order shipped', /\d+/u);
    });

    Test.case('fails text the pattern is in, saying both', function() {
        failsSaying(function() {
            Assert.doesNotMatch('order 42 shipped', /\d+/u);
        }, "Assert.doesNotMatch failed: the pattern is in the text\npattern: /\\d+/u\ntext:    'order 42 shipped'");
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.doesNotMatch('abc', /z/u), { outcome: 'Success' });
        Assert.equal(Check.doesNotMatch('abc', /b/u, 'the code has no b'), {
            outcome: 'Failure',
            message:
                "Check.doesNotMatch failed: the pattern is in the text\nreason: the code has no b\npattern: /b/u\ntext:    'abc'",
        });
    });
});

Test.group('Assert.startsWith', function() {
    Test.case('passes text starting with the part', function() {
        Assert.startsWith('the quick fox', 'the ');
        Assert.startsWith('the quick fox', '');
    });

    Test.case('fails text not starting with the part, saying both', function() {
        failsSaying(function() {
            Assert.startsWith('the quick fox', 'quick', 'the title leads');
        }, "Assert.startsWith failed: the text doesn't start with the part\nreason: the title leads\npart: 'quick'\ntext: 'the quick fox'");
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.startsWith('abc', 'a'), { outcome: 'Success' });
        Assert.equal(Check.startsWith('abc', 'b'), {
            outcome: 'Failure',
            message: "Check.startsWith failed: the text doesn't start with the part\npart: 'b'\ntext: 'abc'",
        });
    });
});

Test.group('Assert.endsWith', function() {
    Test.case('passes text ending with the part', function() {
        Assert.endsWith('the quick fox', ' fox');
        Assert.endsWith('the quick fox', '');
    });

    Test.case('fails text not ending with the part, saying both', function() {
        failsSaying(function() {
            Assert.endsWith('the quick fox', 'quick');
        }, "Assert.endsWith failed: the text doesn't end with the part\npart: 'quick'\ntext: 'the quick fox'");
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.endsWith('abc', 'c'), { outcome: 'Success' });
        Assert.equal(Check.endsWith('abc', 'b', 'every code ends in b'), {
            outcome: 'Failure',
            message:
                "Check.endsWith failed: the text doesn't end with the part\nreason: every code ends in b\npart: 'b'\ntext: 'abc'",
        });
    });
});

// A class whose value is read through a getter on its prototype, as a shape may name it.
class Order {
    readonly lines: readonly string[];

    constructor(lines: readonly string[]) {
        this.lines = lines;
    }

    get size(): number {
        return this.lines.length;
    }
}

// Another library's matcher, as a test moved from Jest or Vitest might still carry one.
const foreignMatcher = {
    asymmetricMatch: function(): boolean {
        return true;
    },
};

Test.group('Assert.has', function() {
    Test.case("passes when the value has every key the shape names, deeply, ignoring keys it doesn't name", function() {
        const job = { id: 7, state: 'Done', owner: { name: 'loom', seat: 2 }, steps: ['plan', 'run'] };
        Assert.has(job, { state: 'Done' });
        Assert.has(job, { owner: { name: 'loom' }, steps: ['plan', 'run'] });
        Assert.has(job, {});
    });

    Test.case('finds a key wherever the value has it, a getter on its class included', function() {
        Assert.has(new Order(['tea', 'cake']), { size: 2 });
    });

    Test.case('reads an array as the same length, each item as a shape', function() {
        Assert.has(
            [
                { id: 1, state: 'Done' },
                { id: 2, state: 'Running' },
            ],
            [{ state: 'Done' }, { id: 2 }],
        );
    });

    Test.case(
        'compares a primitive by Object.is and a value of its own kind, such as a Date or a Map, whole',
        function() {
            Assert.has(Number.NaN, Number.NaN);
            Assert.has({ at: new Date(0), tags: new Map([['a', 1]]) }, { at: new Date(0), tags: new Map([['a', 1]]) });
            failsSaying(function() {
                Assert.has(0, -0);
            }, 'Assert.has failed: at value, the values differ\nexpected: -0\ncame:     0');
            failsSaying(function() {
                Assert.has({ tags: new Map([['a', 1]]) }, { tags: new Map([['a', 2]]) });
            }, "Assert.has failed: at value.tags, the values differ\nexpected: Map(1) { 'a' => 2 }\ncame:     Map(1) { 'a' => 1 }");
        },
    );

    Test.case('fails where a value differs, naming the path to it, with the reason after the headline', function() {
        failsSaying(function() {
            Assert.has({ job: { state: 'Running' } }, { job: { state: 'Done' } }, 'the queue drains');
        }, "Assert.has failed: at value.job.state, the values differ\nreason: the queue drains\nexpected: 'Done'\ncame:     'Running'");
    });

    Test.case('names an index, a key that is no identifier and a symbol key as code reads them', function() {
        const marked = Symbol('marked');
        failsSaying(function() {
            Assert.has({ lists: [{ 'due-date': 1 }] }, { lists: [{ 'due-date': 2 }] });
        }, 'Assert.has failed: at value.lists[0]["due-date"], the values differ\nexpected: 2\ncame:     1');
        failsSaying(function() {
            Assert.has({ [marked]: true }, { [marked]: false });
        }, 'Assert.has failed: at value[Symbol(marked)], the values differ\nexpected: false\ncame:     true');
    });

    Test.case('fails a missing key, even one the shape names as undefined', function() {
        failsSaying(function() {
            Assert.has<unknown>({ id: 7 }, { note: undefined });
        }, 'Assert.has failed: at value.note, the key is missing\nexpected: undefined\nin:       { id: 7 }');
    });

    Test.case('fails a value that is no object where the shape names keys, or no array where it has one', function() {
        failsSaying(function() {
            Assert.has<unknown>({ owner: null }, { owner: { name: 'loom' } });
        }, 'Assert.has failed: at value.owner, expected an object, came null\ncame: null');
        failsSaying(function() {
            Assert.has<unknown>({ steps: 'plan' }, { steps: ['plan'] });
        }, "Assert.has failed: at value.steps, expected an array, came a string\ncame: 'plan'");
    });

    Test.case('fails an array of another length, showing both', function() {
        failsSaying(function() {
            Assert.has(['plan', 'run'], ['plan']);
        }, "Assert.has failed: at value, the array has 2 items, not 1\nexpected: [ 'plan' ]\ncame:     [ 'plan', 'run' ]");
    });

    Test.case("refuses another library's matcher by name rather than comparing it as a value", function() {
        failsSaying(function() {
            Assert.has<unknown>({ id: 7 }, { id: foreignMatcher });
        }, "Assert.has failed: at value.id, the shape has a matcher Shape doesn't know, such as another test library's\nshape: { asymmetricMatch: [Function: asymmetricMatch] }");
    });

    Test.case("compares an object that only looks like Shape's matcher as the plain value it is", function() {
        failsSaying(function() {
            Assert.has<unknown>({ name: 'loom' }, { name: { matcher: 'Shape.any(String)' } });
        }, "Assert.has failed: at value.name, expected an object, came a string\ncame: 'loom'");
    });

    Test.case("refuses a matcher inside a Map or Set, which is compared whole and can't read one", function() {
        failsSaying(function() {
            Assert.has<unknown>({ tags: new Map([['a', 1]]) }, { tags: new Map([['a', Shape.any(Number)]]) });
        }, "Assert.has failed: at value.tags, the shape has a matcher inside a Map, which is compared whole and can't read one\nshape: Map(1) { 'a' => { matcher: 'Shape.any(Number)' } }");
    });

    Test.case('ends at a shape that contains itself, comparing the value there by Assert.equal', function() {
        const shape: { name: string; self?: unknown } = { name: 'loop' };
        shape.self = shape;
        const value: { name: string; self?: unknown } = { name: 'loop' };
        value.self = value;
        Assert.has<unknown>(value, shape);
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.has({ id: 7, state: 'Done' }, { state: 'Done' }), { outcome: 'Success' });
        Assert.equal(Check.has({ state: 'Running' }, { state: 'Done' }), {
            outcome: 'Failure',
            message: "Check.has failed: at value.state, the values differ\nexpected: 'Done'\ncame:     'Running'",
        });
    });
});

Test.group('Shape.any', function() {
    Test.case(
        "accepts a primitive or a boxed one for a primitive's function, and any object but null for Object",
        function() {
            const boxed: unknown = Object('loom');
            Assert.has<unknown>(
                {
                    text: 'loom',
                    boxed,
                    count: 3,
                    done: false,
                    large: 9n,
                    mark: Symbol('mark'),
                    run: function() {
                        return 1;
                    },
                    owner: {},
                },
                {
                    text: Shape.any(String),
                    boxed: Shape.any(String),
                    count: Shape.any(Number),
                    done: Shape.any(Boolean),
                    large: Shape.any(BigInt),
                    mark: Shape.any(Symbol),
                    run: Shape.any(Function),
                    owner: Shape.any(Object),
                },
            );
            failsSaying(function() {
                Assert.has<unknown>({ owner: null }, { owner: Shape.any(Object) });
            }, 'Assert.has failed: at value.owner, expected any Object, came null\ncame: null');
            failsSaying(function() {
                Assert.has<unknown>({ count: '3' }, { count: Shape.any(Number) });
            }, "Assert.has failed: at value.count, expected any Number, came a string\ncame: '3'");
        },
    );

    Test.case('accepts an instance of any other class, a subclass included', function() {
        Assert.has<unknown>({ failure: new TypeError('no') }, { failure: Shape.any(Error) });
        failsSaying(function() {
            Assert.has<unknown>({ at: '2026-12-05' }, { at: Shape.any(Date) });
        }, "Assert.has failed: at value.at, expected any Date, came a string\ncame: '2026-12-05'");
    });
});

Test.group('Shape.matches and Shape.contains on text', function() {
    Test.case('accept text in which the pattern is found, or which contains the part', function() {
        Assert.has({ id: 'job-17' }, { id: Shape.matches(/^job-\d+$/u) });
        Assert.has({ note: 'the queue drained' }, { note: Shape.contains('drained') });
    });

    Test.case('fail other text, or a value that is no text, saying which', function() {
        failsSaying(function() {
            Assert.has({ id: 'task-17' }, { id: Shape.matches(/^job-/u) });
        }, "Assert.has failed: at value.id, the pattern isn't in the text\npattern: /^job-/u\ncame:    'task-17'");
        failsSaying(function() {
            Assert.has<unknown>({ id: 17 }, { id: Shape.matches(/^job-/u) });
        }, 'Assert.has failed: at value.id, expected text matching a pattern, came a number\npattern: /^job-/u\ncame:    17');
        failsSaying(function() {
            Assert.has({ note: 'the queue stalled' }, { note: Shape.contains('drained') });
        }, "Assert.has failed: at value.note, the text doesn't contain the part\npart: 'drained'\ncame: 'the queue stalled'");
    });
});

Test.group('Shape.contains on an array', function() {
    Test.case('accepts an array containing at least the items, in any order, each matched exactly', function() {
        Assert.has({ tags: ['c', 'a', 'b'] }, { tags: Shape.contains(['a', 'b']) });
        Assert.has({ tags: ['a'] }, { tags: Shape.contains([]) });
        failsSaying(function() {
            Assert.has({ jobs: [{ id: 1, state: 'Done' }] }, { jobs: Shape.contains([{ id: 1 }]) });
        }, "Assert.has failed: at value.jobs, the array contains no item like one the shape wants\nitem:  { id: 1 }\narray: [ { id: 1, state: 'Done' } ]");
    });

    Test.case('reads matchers in its items, so Shape.has makes an item a shape', function() {
        Assert.has(
            {
                jobs: [
                    { id: 1, state: 'Done' },
                    { id: 2, state: 'Running' },
                ],
            },
            { jobs: Shape.contains([Shape.has({ state: 'Running' }), { id: 1, state: Shape.any(String) }]) },
        );
    });

    Test.case('fails a value that is no array', function() {
        failsSaying(function() {
            Assert.has<unknown>({ tags: 'a' }, { tags: Shape.contains(['a']) });
        }, "Assert.has failed: at value.tags, expected an array, came a string\ncame: 'a'");
    });
});

Test.group('Shape.exactly and Shape.has', function() {
    Test.case('accept a value exactly, every key named on both sides, with matchers inside read', function() {
        Assert.has({ job: { id: 1, state: 'Done' } }, { job: Shape.exactly({ id: Shape.any(Number), state: 'Done' }) });
        Assert.has({ job: { id: 1 } }, Shape.exactly({ job: { id: 1 } }));
        failsSaying(function() {
            Assert.has({ job: { id: 1, state: 'Done' } }, { job: Shape.exactly({ id: Shape.any(Number) }) });
        }, "Assert.has failed: at value.job.state, the key is one the exact shape doesn't name\ncame: 'Done'");
        failsSaying(function() {
            Assert.has({ job: { id: 1, state: 'Done' } }, Shape.exactly({ job: { id: 1 } }));
        }, "Assert.has failed: at value.job.state, the key is one the exact shape doesn't name\ncame: 'Done'");
        failsSaying(function() {
            Assert.has({ job: { id: 1, steps: [1, 2] } }, Shape.exactly({ job: { id: 1, steps: [1, 3] } }));
        }, 'Assert.has failed: at value.job.steps[1], the values differ\nexpected: 3\ncame:     2');
    });

    Test.case(
        'leave the last word to Assert.equal where the walk sees no difference, as a hole against an undefined',
        function() {
            failsSaying(function() {
                Assert.has<unknown>({ list: new Array<unknown>(1) }, Shape.exactly({ list: [undefined] }));
            }, 'Assert.has failed: at value.list, the values differ\nexpected: [ undefined ]\ncame:     [ <1 empty item> ]');
        },
    );

    Test.case('accept a class instance exactly only against a shape of its own class', function() {
        failsSaying(function() {
            Assert.has<unknown>(new Order(['tea']), Shape.exactly({ lines: [Shape.any(String)] }));
        }, "Assert.has failed: at value, expected an Object, came an Order\ncame: Order { lines: [ 'tea' ] }");
    });

    Test.case('lets Shape.has ignore keys inside an exact value', function() {
        Assert.has(
            { job: { id: 1, owner: { name: 'loom', seat: 2 } } },
            Shape.exactly({ job: { id: 1, owner: Shape.has({ name: 'loom' }) } }),
        );
    });
});

Test.group('Assert.throws', function() {
    Test.case('passes a call that throws and answers what it threw', function() {
        const error = new RangeError('too far');
        const thrown = Assert.throws(function() {
            throw error;
        });
        Assert.same(thrown, error);
    });

    Test.case('passes an error whose name and message are checked', function() {
        Assert.throws(
            function() {
                throw new RangeError('too far');
            },
            { name: 'RangeError', message: 'too far' },
        );
        Assert.throws(
            function() {
                throw new RangeError('too far');
            },
            { message: /far/u },
        );
    });

    Test.case('fails a call that returns, saying what it returned', function() {
        Assert.equal(
            failureMessageOf(function() {
                Assert.throws(function() {
                    return 42;
                });
            }),
            'Assert.throws failed: the call returned without throwing\nreturned: 42',
        );
        Assert.equal(
            failureMessageOf(function() {
                Assert.throws(
                    function() {
                        // Returns nothing.
                    },
                    undefined,
                    'an empty name is refused',
                );
            }),
            'Assert.throws failed: the call returned without throwing\nreason: an empty name is refused\nreturned: undefined',
        );
    });

    Test.case('fails a call that returns a promise, pointing to Assert.rejects', function() {
        Assert.equal(
            failureMessageOf(function() {
                Assert.throws(function() {
                    return Promise.resolve(1);
                });
            }),
            'Assert.throws failed: the call returned a promise, which rejects rather than throws; use Assert.rejects',
        );
    });

    Test.case('fails an error whose name differs, saying both and what was thrown', function() {
        Assert.equal(
            failureMessageOf(function() {
                Assert.throws(
                    function() {
                        throw new TypeError('bad input');
                    },
                    { name: 'RangeError' },
                );
            }),
            "Assert.throws failed: the error's name differs\nexpected: 'RangeError'\ncame:     'TypeError'\nthrown:   TypeError: bad input",
        );
    });

    Test.case("fails an error whose message differs or doesn't match, saying both", function() {
        Assert.equal(
            failureMessageOf(function() {
                Assert.throws(
                    function() {
                        throw new Error('bad input');
                    },
                    { message: 'good input' },
                    'the parser names the input',
                );
            }),
            "Assert.throws failed: the error's message differs\nreason: the parser names the input\nexpected: 'good input'\ncame:     'bad input'",
        );
        Assert.equal(
            failureMessageOf(function() {
                Assert.throws(
                    function() {
                        throw new Error('bad input');
                    },
                    { message: /good/u },
                );
            }),
            "Assert.throws failed: the error's message doesn't match\npattern: /good/u\ncame:     'bad input'",
        );
    });

    Test.case('fails a thrown value without a message when a message is checked', function() {
        Assert.equal(
            failureMessageOf(function() {
                Assert.throws(
                    function() {
                        finished().throw('plain text');
                    },
                    { message: 'plain text' },
                );
            }),
            "Assert.throws failed: what was thrown has no message\nthrown: 'plain text'",
        );
    });
});

Test.group('Assert.rejects', function() {
    Test.case('passes a promise that rejects and answers the rejection', async function() {
        const error = new RangeError('too far');
        Assert.same(await Assert.rejects(Promise.reject(error)), error);
    });

    Test.case('passes a call whose promise rejects, checked by its name and message', async function() {
        await Assert.rejects(
            async function() {
                await Promise.resolve();
                throw new RangeError('too far');
            },
            { name: 'RangeError', message: 'too far' },
        );
    });

    Test.case('fails a promise that resolves, saying what it resolved to', async function() {
        Assert.equal(
            await rejectionMessageOf(function() {
                return Assert.rejects(Promise.resolve(42));
            }),
            'Assert.rejects failed: the promise resolved\nresolved: 42',
        );
        Assert.equal(
            await rejectionMessageOf(function() {
                return Assert.rejects(Promise.resolve(), undefined, 'a closed account refuses a charge');
            }),
            'Assert.rejects failed: the promise resolved\nreason: a closed account refuses a charge\nresolved: undefined',
        );
    });

    Test.case('fails a call that throws before it returns a promise', async function() {
        Assert.equal(
            await rejectionMessageOf(function() {
                return Assert.rejects(function() {
                    throw new Error('too early');
                });
            }),
            'Assert.rejects failed: the call threw before it returned a promise\nthrown: Error: too early',
        );
    });

    Test.case('fails a rejection whose name or message differs, saying both', async function() {
        Assert.equal(
            await rejectionMessageOf(function() {
                return Assert.rejects(Promise.reject(new TypeError('bad input')), { name: 'RangeError' });
            }),
            "Assert.rejects failed: the error's name differs\nexpected: 'RangeError'\ncame:     'TypeError'\nthrown:   TypeError: bad input",
        );
        Assert.equal(
            await rejectionMessageOf(function() {
                return Assert.rejects(Promise.reject(new Error('bad input')), { message: 'good input' });
            }),
            "Assert.rejects failed: the error's message differs\nexpected: 'good input'\ncame:     'bad input'",
        );
    });
});

Test.group('Assert.resolves', function() {
    Test.case('passes a promise that resolves and answers its value', async function() {
        Assert.equal(await Assert.resolves(Promise.resolve(42)), 42);
        Assert.equal(
            await Assert.resolves(async function() {
                await Promise.resolve();
                return 'done';
            }),
            'done',
        );
    });

    Test.case('fails a promise that rejects, saying the rejection', async function() {
        await rejectsSaying(
            Assert.resolves(Promise.reject(new Error('disk full'))),
            'Assert.resolves failed: the promise rejected\nrejection: Error: disk full',
        );
        await rejectsSaying(
            Assert.resolves(Promise.reject(new Error('disk full')), 'the disk was emptied'),
            'Assert.resolves failed: the promise rejected\nreason: the disk was emptied\nrejection: Error: disk full',
        );
    });

    Test.case('fails a call that throws before it returns a promise', async function() {
        await rejectsSaying(
            Assert.resolves(function() {
                throw new Error('too early');
            }),
            'Assert.resolves failed: the call threw before it returned a promise\nthrown: Error: too early',
        );
    });
});

Test.group('Assert.passes', function() {
    Test.case('passes a check that passed', function() {
        Assert.passes(Check.true(true));
        Assert.passes({ outcome: 'Success' });
    });

    Test.case('fails a check that failed, saying its message under its own headline', function() {
        failsSaying(function() {
            Assert.passes(Check.equal(1, 2));
        }, 'Assert.passes failed: Check.equal failed: the values differ\nexpected: 2\ncame:     1');
        failsSaying(function() {
            Assert.passes({ outcome: 'Failure', message: 'the order has no lines' });
        }, 'Assert.passes failed: the order has no lines');
    });

    Test.case("says its reason on a line after the headline, before the check's details", function() {
        failsSaying(function() {
            Assert.passes(Check.equal(1, 2), 'every order is checked before it ships');
        }, 'Assert.passes failed: Check.equal failed: the values differ\nreason: every order is checked before it ships\nexpected: 2\ncame:     1');
    });
});

Test.group('Assert.succeeded', function() {
    Test.case('passes a success and narrows to it', function() {
        const result = succeeding(7);
        Assert.succeeded(result);
        // This line compiles only because Assert.succeeded narrowed result to its success.
        Assert.equal(result.value, 7);
    });

    Test.case('reads how the result ended from its outcome', function() {
        Assert.succeeded({ outcome: 'Success' });
        failsSaying(function() {
            Assert.succeeded({ outcome: 'Failure', message: 'disk full' });
        }, "Assert.succeeded failed: the result is a Failure\nmessage: 'disk full'");
    });

    Test.case('fails a failure, saying its message', function() {
        failsSaying(function() {
            Assert.succeeded(failing('disk full'), 'the disk has room');
        }, "Assert.succeeded failed: the result is a Failure\nreason: the disk has room\nmessage: 'disk full'");
    });

    Test.case('fails a result with another outcome and no message, saying the result', function() {
        failsSaying(function() {
            Assert.succeeded({ outcome: 'Pending' });
        }, "Assert.succeeded failed: the result is a Pending\nresult: { outcome: 'Pending' }");
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.succeeded(succeeding(1)), { outcome: 'Success' });
        Assert.equal(Check.succeeded(failing('disk full')), {
            outcome: 'Failure',
            message: "Check.succeeded failed: the result is a Failure\nmessage: 'disk full'",
        });
    });
});

Test.group('Assert.failed', function() {
    Test.case('passes a failure and narrows to it', function() {
        const result = failing('disk full');
        Assert.failed(result);
        // This line compiles only because Assert.failed narrowed result to its failure.
        Assert.equal(result.message, 'disk full');
    });

    Test.case('passes a failure whose message is checked as text or a pattern', function() {
        Assert.failed(failing('disk full'), { message: 'disk full' });
        Assert.failed(failing('disk full'), { message: /full/u });
    });

    Test.case('fails a success, saying the result', function() {
        failsSaying(function() {
            Assert.failed(succeeding(1), undefined, 'a closed account refuses');
        }, "Assert.failed didn't pass: the result is a Success\nreason: a closed account refuses\nresult: { outcome: 'Success', value: 1 }");
    });

    Test.case("fails a failure whose message differs or doesn't match, saying both", function() {
        failsSaying(function() {
            Assert.failed(failing('disk busy'), { message: 'disk full' });
        }, "Assert.failed didn't pass: the failure's message differs\nexpected: 'disk full'\ncame:     'disk busy'");
        failsSaying(function() {
            Assert.failed(failing('disk busy'), { message: /full/u });
        }, "Assert.failed didn't pass: the failure's message doesn't match\npattern: /full/u\ncame:     'disk busy'");
    });

    Test.case('fails a failure without a message when a message is checked', function() {
        failsSaying(function() {
            Assert.failed({ outcome: 'Failure' }, { message: 'disk full' });
        }, "Assert.failed didn't pass: the failure has no message\nresult: { outcome: 'Failure' }");
    });

    Test.case('has a Check twin answering the same failure headed Check', function() {
        Assert.equal(Check.failed(failing('disk full'), { message: 'disk full' }), { outcome: 'Success' });
        Assert.equal(Check.failed(succeeding(1)), {
            outcome: 'Failure',
            message: "Check.failed didn't pass: the result is a Success\nresult: { outcome: 'Success', value: 1 }",
        });
    });
});

Test.group('Check.all', function() {
    Test.case('answers success when every check passed, or there was none', function() {
        Assert.equal(Check.all([Check.true(true), Check.equal(1, 1)]), { outcome: 'Success' });
        Assert.equal(Check.all([]), { outcome: 'Success' });
    });

    Test.case('answers one failure saying each that failed, in order', function() {
        Assert.equal(Check.all([Check.true(false), Check.equal(1, 1), Check.empty([1])]), {
            outcome: 'Failure',
            message:
                'Check.true failed: the condition is false\n\nCheck.empty failed: it has 1 item\ncollection: [ 1 ]',
        });
    });
});

Test.group('AssertionError', function() {
    Test.case('is an Error named AssertionError', function() {
        const error = new AssertionError('broken');
        Assert.instanceOf(error, Error);
        Assert.equal(error.name, 'AssertionError');
        Assert.equal(error.message, 'broken');
    });

    Test.case('starts unjudged, as a failure nothing judged stays', function() {
        Assert.false(new AssertionError('broken').judged);
        const caught = collectAssertionFailures(letFailureGo, function() {
            try {
                Assert.fail('broken');
            }
            catch(error) {
                return error;
            }
        });
        Assert.instanceOf(caught, AssertionError);
        Assert.false(caught.judged);
    });

    Test.case('is judged when Assert.throws or Assert.rejects caught it', async function() {
        const thrown = Assert.throws(function() {
            Assert.fail('broken');
        });
        Assert.instanceOf(thrown, AssertionError);
        Assert.true(thrown.judged);
        const rejection = await Assert.rejects(async function() {
            await Promise.resolve();
            Assert.fail('broken');
        });
        Assert.instanceOf(rejection, AssertionError);
        Assert.true(rejection.judged);
    });
});

Test.group('rethrowAssertionError', function() {
    Test.case('throws an AssertionError again, the very same one, telling no collector a second time', function() {
        const error = new AssertionError('broken');
        const told: AssertionError[] = [];
        const thrown = collectAssertionFailures(
            function(failure) {
                told.push(failure);
            },
            function() {
                return Assert.throws(function() {
                    rethrowAssertionError(error);
                });
            },
        );
        Assert.same(thrown, error);
        Assert.empty(told);
    });

    Test.case('lets any other value pass, for the catch to handle', function() {
        for(const value of [new Error('expected'), 'expected', undefined]) {
            rethrowAssertionError(value);
        }
    });
});

Test.group('collectAssertionFailures', function() {
    Test.case('records a failure the work caught and swallowed', function() {
        const failures: AssertionError[] = [];
        collectAssertionFailures(
            function(failure) {
                failures.push(failure);
            },
            function() {
                try {
                    Assert.equal(1, 2);
                }
                catch {
                    // Swallowed, as code under test may swallow it.
                }
            },
        );
        Assert.equal(
            failures.map(function(failure) {
                return failure.message;
            }),
            ['Assert.equal failed: the values differ\nexpected: 2\ncame:     1'],
        );
    });

    Test.case('records a failure in work the work awaited', async function() {
        const failures: AssertionError[] = [];
        await collectAssertionFailures(
            function(failure) {
                failures.push(failure);
            },
            async function() {
                await Promise.resolve();
                try {
                    Assert.true(false);
                }
                catch {
                    // Swallowed, as code under test may swallow it.
                }
            },
        );
        Assert.equal(
            failures.map(function(failure) {
                return failure.message;
            }),
            ['Assert.true failed: the condition is false'],
        );
    });

    Test.case('answers what the work answers', function() {
        Assert.equal(
            collectAssertionFailures(letFailureGo, function() {
                return 42;
            }),
            42,
        );
    });

    Test.case('records nothing that fails outside the work', function() {
        const failures: AssertionError[] = [];
        collectAssertionFailures(
            function(failure) {
                failures.push(failure);
            },
            function() {
                Assert.true(true);
            },
        );
        failsSaying(function() {
            Assert.fail('outside');
        }, 'Assert.fail: outside');
        Assert.empty(failures);
    });
});
