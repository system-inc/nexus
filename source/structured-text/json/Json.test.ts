// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    decodeJson,
    decodeJsonOrThrow,
    encodeJson,
    isJsonObject,
    isJsonValue,
    jsonObjectFromValue,
} from '@nexus/source/structured-text/json/Json';
import { Test } from '@nexus/source/testing/Test';
import { isString } from '@nexus/source/validation/Guard';
import { Schema } from '@nexus/source/validation/schema/Schema';

const pointSchema = Schema.object({ x: Schema.number(), y: Schema.number() });

Test.group('encodeJson', function() {
    Test.case('preserves field order, replacers and indentation', function() {
        const value = { b: 1, a: 2 };
        Assert.equal(encodeJson(value), '{"b":1,"a":2}');
        Assert.equal(encodeJson(value, ['a'], 2), '{\n  "a": 2\n}');
        Assert.equal(
            encodeJson(value, (key, item: unknown) => (key === 'b' ? undefined : item)),
            '{"a":2}',
        );
    });

    Test.case(
        'omits an undefined property, writes an undefined element as null, and leaves an undefined root absent',
        function() {
            Assert.equal(encodeJson({ a: undefined, b: [undefined] }), '{"b":[null]}');
            Assert.equal(encodeJson(undefined), undefined);
        },
    );
});

Test.group('decodeJson', function() {
    Test.case('parses text into an unknown value when given no schema', function() {
        const decodeOutcome = decodeJson('{"x":1}');
        Assert.equal(decodeOutcome, { outcome: 'Decoded', value: { x: 1 } });
    });

    Test.case('names the context when the text is not JSON', function() {
        const decodeOutcome = decodeJson('{x:', 'point file');
        Assert.equal(decodeOutcome.outcome, 'Invalid');
        if(decodeOutcome.outcome === 'Invalid') {
            Assert.contains(decodeOutcome.message, 'point file: not valid JSON');
        }
    });

    Test.case('returns the checked value when the parsed JSON matches the schema', function() {
        const decodeOutcome = decodeJson('{"x":1,"y":2}', 'point', pointSchema);
        Assert.equal(decodeOutcome.outcome, 'Decoded');
        if(decodeOutcome.outcome === 'Decoded') {
            // Typed by the schema: reading `x` as a number compiles with no cast.
            Assert.equal(decodeOutcome.value.x + decodeOutcome.value.y, 3);
        }
    });

    Test.case('is invalid when the JSON parses but does not match the schema', function() {
        const decodeOutcome = decodeJson('{"x":1,"y":"2"}', 'point', pointSchema);
        Assert.equal(decodeOutcome, { outcome: 'Invalid', message: 'point: valid JSON, but not the expected shape' });
    });
});

Test.group('decodeJsonOrThrow', function() {
    Test.case('decodes a value without a guard', function() {
        Assert.equal(decodeJsonOrThrow('[1,true]'), [1, true]);
    });

    Test.case('returns the checked value', function() {
        Assert.equal(decodeJsonOrThrow('"text"', 'label', isString), 'text');
    });

    Test.case('throws with the context for text that is not JSON or not the shape', function() {
        Assert.throws(
            function() {
                decodeJsonOrThrow('nope', 'label', isString);
            },
            { message: /label: not valid JSON/u },
        );
        Assert.throws(
            function() {
                decodeJsonOrThrow('1', 'label', isString);
            },
            { message: /label: valid JSON, but not the expected shape/u },
        );
    });
});

Test.group('isJsonValue', function() {
    Test.case('accepts every JSON shape, nested', function() {
        Assert.equal(isJsonValue(null), true);
        Assert.equal(isJsonValue('text'), true);
        Assert.equal(isJsonValue(false), true);
        Assert.equal(isJsonValue(1.5), true);
        Assert.equal(isJsonValue([1, 'two', [null], { three: true }]), true);
        Assert.equal(isJsonValue({ nested: { list: [{ deep: 'yes' }] } }), true);
    });

    Test.case('refuses what JSON cannot hold, at any depth', function() {
        Assert.equal(isJsonValue(undefined), false);
        Assert.equal(isJsonValue(Number.NaN), false);
        Assert.equal(isJsonValue(Number.POSITIVE_INFINITY), false);
        Assert.equal(
            isJsonValue(function() {
                return 1;
            }),
            false,
        );
        Assert.equal(isJsonValue(BigInt(1)), false);
        Assert.equal(isJsonValue([1, undefined]), false);
        Assert.equal(isJsonValue({ nested: { at: Symbol('x') } }), false);
    });
});

Test.group('isJsonObject', function() {
    Test.case('accepts an object of JSON values and refuses an array or a primitive', function() {
        Assert.equal(isJsonObject({ a: 1, b: [true] }), true);
        Assert.equal(isJsonObject([1]), false);
        Assert.equal(isJsonObject('text'), false);
        Assert.equal(isJsonObject(null), false);
        Assert.equal(isJsonObject({ a: { b: Number.NaN } }), false);
    });
});

Test.group('jsonObjectFromValue', function() {
    Test.case('returns what the value becomes on the wire', function() {
        const height = { feet: 5, inches: 11 };
        Assert.equal(
            jsonObjectFromValue({
                at: new Date(0),
                skipped: undefined,
                height,
                list: [1, undefined],
            }),
            {
                at: '1970-01-01T00:00:00.000Z',
                height: { feet: 5, inches: 11 },
                list: [1, null],
            },
        );
    });

    Test.case('returns a copy, not the value', function() {
        const value = { a: { b: 1 } };
        const json = jsonObjectFromValue(value);
        Assert.equal(json, value);
        Assert.notSame(json.a, value.a);
    });
});
