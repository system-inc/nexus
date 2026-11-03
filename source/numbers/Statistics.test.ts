// Dependencies - Nexus
import { percentile } from '@nexus/source/numbers/Statistics';

describe('percentile', function() {
    const oneThroughTen = [10, 3, 7, 1, 9, 2, 8, 4, 6, 5];

    it("reads 'NearestRank' as the smallest value with the fraction at or below it", function() {
        expect(percentile(oneThroughTen, 0.5, 'NearestRank')).toBe(5);
        expect(percentile(oneThroughTen, 0.9, 'NearestRank')).toBe(9);
        expect(percentile(oneThroughTen, 1, 'NearestRank')).toBe(10);
        // Fraction zero is the minimum, not an index of minus one.
        expect(percentile(oneThroughTen, 0, 'NearestRank')).toBe(1);
        // A fraction just past a rank moves to the next value.
        expect(percentile(oneThroughTen, 0.51, 'NearestRank')).toBe(6);
        // A fraction past the end stays on the maximum.
        expect(percentile(oneThroughTen, 1.5, 'NearestRank')).toBe(10);
        expect(percentile([42], 0.5, 'NearestRank')).toBe(42);
    });

    it("leaves the default 'FloorIndex' as it was", function() {
        expect(percentile(oneThroughTen, 0.5)).toBe(6);
        expect(percentile(oneThroughTen, 0.9)).toBe(10);
    });

    it('returns 0 for an empty dataset, in every mode', function() {
        expect(percentile([], 0.5, 'NearestRank')).toBe(0);
        expect(percentile([], 0.5)).toBe(0);
        expect(percentile([], 0.5, 'Interpolated')).toBe(0);
    });

    it('sorts a copy, leaving the input as it was', function() {
        const values = [3, 1, 2];
        percentile(values, 0.5, 'NearestRank');
        expect(values).toEqual([3, 1, 2]);
    });
});
