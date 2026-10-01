// Dependencies - Nexus
import { arrayFromLength } from '@nexus/source/collections/Array';

describe('arrayFromLength', function() {
    test('should build one element per index, in order', function() {
        expect(arrayFromLength(4, (index) => index * 10)).toEqual([0, 10, 20, 30]);
    });

    test('should pass only the index to the callback', function() {
        const received: unknown[][] = [];
        arrayFromLength(2, function(...callbackArguments: unknown[]) {
            received.push(callbackArguments);
            return null;
        });

        expect(received).toEqual([[0], [1]]);
    });

    test('should return an empty array for a length of zero', function() {
        expect(arrayFromLength(0, (index) => index)).toEqual([]);
    });

    test('should round a fractional length down, the way Array.from does', function() {
        expect(arrayFromLength(2.7, (index) => index)).toEqual([0, 1]);
    });

    test('should return an empty array for a negative length or NaN', function() {
        expect(arrayFromLength(-3, (index) => index)).toEqual([]);
        expect(arrayFromLength(Number.NaN, (index) => index)).toEqual([]);
    });

    test('should throw a RangeError for an infinite length', function() {
        expect(function() {
            return arrayFromLength(Number.POSITIVE_INFINITY, (index) => index);
        }).toThrow(RangeError);
    });
});
