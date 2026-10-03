// Dependencies - Nexus
import {
    isJsonObject,
    isJsonValue,
    jsonObjectFromValue,
    parseJson,
    parseJsonOrThrow,
} from '@nexus/source/structured-text/json/Json';
import { isNumber, isString, objectGuard } from '@nexus/source/validation/Guard';

const isPoint = objectGuard({ x: isNumber, y: isNumber });

describe('parseJson', function() {
    it('parses text into an unknown value when given no guard', function() {
        const parseOutcome = parseJson('{"x":1}', 'point');
        expect(parseOutcome).toEqual({ outcome: 'Parsed', value: { x: 1 } });
    });

    it('names the context when the text is not JSON', function() {
        const parseOutcome = parseJson('{x:', 'point file');
        expect(parseOutcome.outcome).toBe('Invalid');
        if(parseOutcome.outcome === 'Invalid') {
            expect(parseOutcome.message).toContain('point file: not valid JSON');
        }
    });

    it('returns the checked value when the parsed JSON matches the guard', function() {
        const parseOutcome = parseJson('{"x":1,"y":2}', 'point', isPoint);
        expect(parseOutcome.outcome).toBe('Parsed');
        if(parseOutcome.outcome === 'Parsed') {
            // Typed by the guard: reading `x` as a number compiles with no cast.
            expect(parseOutcome.value.x + parseOutcome.value.y).toBe(3);
        }
    });

    it('is invalid when the JSON parses but does not match the guard', function() {
        const parseOutcome = parseJson('{"x":1,"y":"2"}', 'point', isPoint);
        expect(parseOutcome).toEqual({ outcome: 'Invalid', message: 'point: valid JSON, but not the expected shape' });
    });
});

describe('parseJsonOrThrow', function() {
    it('returns the checked value', function() {
        expect(parseJsonOrThrow('"text"', 'label', isString)).toBe('text');
    });

    it('throws with the context for text that is not JSON or not the shape', function() {
        expect(function() {
            parseJsonOrThrow('nope', 'label', isString);
        }).toThrow('label: not valid JSON');
        expect(function() {
            parseJsonOrThrow('1', 'label', isString);
        }).toThrow('label: valid JSON, but not the expected shape');
    });
});

describe('isJsonValue', function() {
    it('accepts every JSON shape, nested', function() {
        expect(isJsonValue(null)).toBe(true);
        expect(isJsonValue('text')).toBe(true);
        expect(isJsonValue(false)).toBe(true);
        expect(isJsonValue(1.5)).toBe(true);
        expect(isJsonValue([1, 'two', [null], { three: true }])).toBe(true);
        expect(isJsonValue({ nested: { list: [{ deep: 'yes' }] } })).toBe(true);
    });

    it('refuses what JSON cannot hold, at any depth', function() {
        expect(isJsonValue(undefined)).toBe(false);
        expect(isJsonValue(Number.NaN)).toBe(false);
        expect(isJsonValue(Number.POSITIVE_INFINITY)).toBe(false);
        expect(
            isJsonValue(function() {
                return 1;
            }),
        ).toBe(false);
        expect(isJsonValue(BigInt(1))).toBe(false);
        expect(isJsonValue([1, undefined])).toBe(false);
        expect(isJsonValue({ nested: { at: Symbol('x') } })).toBe(false);
    });
});

describe('isJsonObject', function() {
    it('accepts an object of JSON values and refuses an array or a primitive', function() {
        expect(isJsonObject({ a: 1, b: [true] })).toBe(true);
        expect(isJsonObject([1])).toBe(false);
        expect(isJsonObject('text')).toBe(false);
        expect(isJsonObject(null)).toBe(false);
        expect(isJsonObject({ a: { b: Number.NaN } })).toBe(false);
    });
});

describe('jsonObjectFromValue', function() {
    it('returns what the value becomes on the wire', function() {
        const height = { feet: 5, inches: 11 };
        expect(
            jsonObjectFromValue({
                at: new Date(0),
                skipped: undefined,
                height: height,
                list: [1, undefined],
            }),
        ).toEqual({
            at: '1970-01-01T00:00:00.000Z',
            height: { feet: 5, inches: 11 },
            list: [1, null],
        });
    });

    it('returns a copy, not the value', function() {
        const value = { a: { b: 1 } };
        const json = jsonObjectFromValue(value);
        expect(json).toEqual(value);
        expect(json.a).not.toBe(value.a);
    });
});
