// Dependencies - Nexus
import { swapArrayElements } from '@nexus/source/collections/Array';

describe('swapArrayElements', function() {
    test('should move the element and shift the ones between to close the gap', function() {
        expect(swapArrayElements(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
        expect(swapArrayElements(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    });

    test('should return a copy rather than mutating the input', function() {
        const input = ['a', 'b', 'c'];
        swapArrayElements(input, 0, 2);
        expect(input).toEqual(['a', 'b', 'c']);
    });

    test('should insert no undefined when fromIndex is past the end', function() {
        const result = swapArrayElements(['a', 'b', 'c'], 5, 0);
        expect(result).toEqual(['a', 'b', 'c']);
        expect(result).toHaveLength(3);
    });
});
