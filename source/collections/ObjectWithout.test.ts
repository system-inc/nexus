// Dependencies - Nexus
import { objectWithout } from '@nexus/source/collections/ObjectWithout';

describe('objectWithout', function() {
    test('drops the named keys and keeps the rest', function() {
        expect(objectWithout({ path: 'a', content: 'b', changed: true }, ['content'])).toEqual({
            path: 'a',
            changed: true,
        });
    });

    test('drops several keys at once', function() {
        expect(objectWithout({ a: 1, b: 2, c: 3 }, ['a', 'c'])).toEqual({ b: 2 });
    });

    test('leaves the input untouched', function() {
        const input = { a: 1, b: 2 };
        objectWithout(input, ['a']);
        expect(input).toEqual({ a: 1, b: 2 });
    });

    test('removes the key itself, not just its value', function() {
        expect(Object.keys(objectWithout({ a: 1, b: undefined }, ['b']))).toEqual(['a']);
    });

    test('returns an equal copy when no keys are named', function() {
        const input = { a: 1 };
        const copy = objectWithout(input, []);
        expect(copy).toEqual(input);
        expect(copy).not.toBe(input);
    });
});
