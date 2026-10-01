// Dependencies - Nexus
import { parseJson, parseJsonOrThrow } from '@nexus/source/structured-text/json/Json';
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
