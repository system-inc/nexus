// Holds the seeded randomness to drawing the same from the same seed, and to drawing evenly within what it is asked for.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { TestRandom, testRandomHash } from '@nexus/source/testing/TestRandom';

function draws(random: TestRandom, count: number): number[] {
    return Array.from({ length: count }, function() {
        return random.nextWord();
    });
}

Test.group('a seeded random', function() {
    Test.case('draws the same words from the same seed, and others from another', function() {
        Assert.equal(draws(new TestRandom(42), 8), draws(new TestRandom(42), 8));
        Assert.notEqual(draws(new TestRandom(42), 8), draws(new TestRandom(43), 8));
    });

    Test.case('draws numbers from 0 up to but not including 1', function() {
        const random = new TestRandom(7);
        for(let draw = 0; draw < 1000; draw++) {
            const value = random.next();
            Assert.true(value >= 0 && value < 1, String(value));
        }
    });

    Test.case('draws every whole number below a count, and none at or past it', function() {
        const random = new TestRandom(11);
        const seen = new Set<number>();
        for(let draw = 0; draw < 600; draw++) {
            seen.add(random.integerBelow(6));
        }
        Assert.equal(
            [...seen].sort(function(first, second) {
                return first - second;
            }),
            [0, 1, 2, 3, 4, 5],
        );
    });

    Test.case('picks one of the items it is given', function() {
        Assert.contains(['a', 'b', 'c'], new TestRandom(3).pick(['a', 'b', 'c']));
        Assert.throws(
            function() {
                new TestRandom(3).pick([]);
            },
            { name: 'RangeError' },
        );
    });

    Test.case('fills bytes and words from its draws', function() {
        const bytes = new Uint8Array(16);
        new TestRandom(5).fillBytes(bytes);
        Assert.notEqual(bytes, new Uint8Array(16));
        const words = new Uint32Array(4);
        new TestRandom(5).fillWords(words);
        Assert.equal([...words], draws(new TestRandom(5), 4));
    });

    Test.case('says whether it has drawn', function() {
        const random = new TestRandom(1);
        Assert.false(random.hasDrawn());
        random.next();
        Assert.true(random.hasDrawn());
    });

    Test.case('refuses a seed that is not a whole number of 32 bits', function() {
        for(const seed of [-1, 1.5, 2 ** 32, Number.NaN]) {
            Assert.throws(
                function() {
                    return new TestRandom(seed);
                },
                { name: 'RangeError' },
                String(seed),
            );
        }
    });
});

Test.group('testRandomHash', function() {
    Test.case('answers the FNV-1a hash of the text', function() {
        // FNV-1a's own published values for the empty text and "a".
        Assert.equal(testRandomHash(''), 0x81_1c_9d_c5);
        Assert.equal(testRandomHash('a'), 0xe4_0c_29_2c);
    });
});

Test.group('a test context', function() {
    Test.case('holds one virtual clock for the case, starting at the epoch', function(testContext) {
        Assert.equal(testContext.clock, testContext.clock);
        Assert.equal(testContext.clock.now(), 0);
    });

    Test.case('holds one seeded random for the case', function(testContext) {
        Assert.equal(testContext.random, testContext.random);
        Assert.false(testContext.drewRandom());
        testContext.random.next();
        Assert.true(testContext.drewRandom());
    });
});
