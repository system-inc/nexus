// Holds a test case's randomness to saying whether the case drew from it, which decides whether its failure names the seed.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { RandomTestAdapter } from '@nexus/source/security/random/RandomTestAdapter';
import { Test } from '@nexus/source/testing/Test';

Test.group('a test random', function() {
    Test.case('says whether it has drawn', function() {
        const random = new RandomTestAdapter(1);
        Assert.false(random.hasDrawn());
        random.next();
        Assert.true(random.hasDrawn());
    });
});

Test.group('a test context', function() {
    Test.case('holds one virtual clock for the case, starting at the epoch', function(testContext) {
        Assert.equal(testContext.clock, testContext.clock);
        Assert.equal(testContext.clock.nowInMilliseconds(), 0);
    });

    Test.case('holds one seeded random for the case', function(testContext) {
        Assert.equal(testContext.random, testContext.random);
        Assert.false(testContext.drewRandom());
        testContext.random.next();
        Assert.true(testContext.drewRandom());
    });
});
