// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { percentile } from '@nexus/source/numbers/Statistics';
import { Test } from '@nexus/source/testing/Test';

const oneThroughTen = [10, 3, 7, 1, 9, 2, 8, 4, 6, 5];

Test.group('percentile', function() {
    Test.case("reads 'NearestRank' as the smallest value with the fraction at or below it", function() {
        Assert.equal(percentile(oneThroughTen, 0.5, 'NearestRank'), 5);
        Assert.equal(percentile(oneThroughTen, 0.9, 'NearestRank'), 9);
        Assert.equal(percentile(oneThroughTen, 1, 'NearestRank'), 10);
        // Fraction zero is the minimum, not an index of minus one.
        Assert.equal(percentile(oneThroughTen, 0, 'NearestRank'), 1);
        // A fraction just past a rank moves to the next value.
        Assert.equal(percentile(oneThroughTen, 0.51, 'NearestRank'), 6);
        // A fraction past the end stays on the maximum.
        Assert.equal(percentile(oneThroughTen, 1.5, 'NearestRank'), 10);
        Assert.equal(percentile([42], 0.5, 'NearestRank'), 42);
    });

    Test.case("leaves the default 'FloorIndex' as it was", function() {
        Assert.equal(percentile(oneThroughTen, 0.5), 6);
        Assert.equal(percentile(oneThroughTen, 0.9), 10);
    });

    Test.case('returns 0 for an empty dataset, in every mode', function() {
        Assert.equal(percentile([], 0.5, 'NearestRank'), 0);
        Assert.equal(percentile([], 0.5), 0);
        Assert.equal(percentile([], 0.5, 'Interpolated'), 0);
    });

    Test.case('sorts a copy, leaving the input as it was', function() {
        const values = [3, 1, 2];
        percentile(values, 0.5, 'NearestRank');
        Assert.equal(values, [3, 1, 2]);
    });
});
