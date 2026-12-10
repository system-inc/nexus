// Holds the seeded randomness to drawing the same from the same seed, and to drawing evenly within what it is asked for.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { hashSeedText, RandomSeededAdapter } from '@nexus/source/security/random/RandomSeededAdapter';
import { Test } from '@nexus/source/testing/Test';

function draws(random: RandomSeededAdapter, count: number): number[] {
    return Array.from({ length: count }, function() {
        return random.nextWord();
    });
}

Test.group('RandomSeededAdapter', function() {
    Test.case('draws the same words from the same seed, and others from another', function() {
        Assert.equal(draws(new RandomSeededAdapter(42), 8), draws(new RandomSeededAdapter(42), 8));
        Assert.notEqual(draws(new RandomSeededAdapter(42), 8), draws(new RandomSeededAdapter(43), 8));
    });

    Test.case(
        'draws the words xoshiro128** seeded through SplitMix32 draws, so a seed replays across versions',
        function() {
            Assert.equal(
                draws(new RandomSeededAdapter(42), 6),
                [2837322924, 544945897, 479756282, 3500138142, 339756180, 113173290],
            );
        },
    );

    Test.case('takes text as a seed, hashed into the number it seeds with', function() {
        const named = new RandomSeededAdapter('ahra');
        Assert.equal(named.seed, hashSeedText('ahra'));
        Assert.equal(draws(named, 4), draws(new RandomSeededAdapter(hashSeedText('ahra')), 4));
    });

    Test.case('draws numbers from 0 up to but not including 1', function() {
        const random = new RandomSeededAdapter(7);
        for(let draw = 0; draw < 1000; draw++) {
            const value = random.next();
            Assert.true(value >= 0 && value < 1, String(value));
        }
    });

    Test.case('draws every whole number below a count, and none at or past it', function() {
        const random = new RandomSeededAdapter(11);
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

    Test.case('draws every whole number between a minimum and a maximum, both included', function() {
        const random = new RandomSeededAdapter(13);
        const seen = new Set<number>();
        for(let draw = 0; draw < 600; draw++) {
            seen.add(random.integerBetween(-2, 2));
        }
        Assert.equal(
            [...seen].sort(function(first, second) {
                return first - second;
            }),
            [-2, -1, 0, 1, 2],
        );
        Assert.equal(random.integerBetween(5, 5), 5);
    });

    Test.case('refuses a minimum past the maximum', function() {
        Assert.throws(
            function() {
                new RandomSeededAdapter(1).integerBetween(3, 2);
            },
            { name: 'RangeError', message: /not 3 and 2/ },
        );
    });

    Test.case('draws a normal distribution around the mean, spread by the standard deviation', function() {
        const random = new RandomSeededAdapter(9);
        const values = Array.from({ length: 20_000 }, function() {
            return random.normal(10, 2);
        });
        const mean =
            values.reduce(function(sum, value) {
                return sum + value;
            }, 0) / values.length;
        const variance =
            values.reduce(function(sum, value) {
                return sum + (value - mean) ** 2;
            }, 0) / values.length;
        Assert.near(mean, 10, 0.1);
        Assert.near(Math.sqrt(variance), 2, 0.1);
        const withinOne = values.filter(function(value) {
            return Math.abs(value - 10) <= 2;
        }).length;
        Assert.near(withinOne / values.length, 0.6827, 0.02);
    });

    Test.case('refuses a negative standard deviation', function() {
        Assert.throws(
            function() {
                new RandomSeededAdapter(1).normal(0, -1);
            },
            { name: 'RangeError', message: /a standard deviation of zero or more/ },
        );
    });

    Test.case('picks one of the items it is given', function() {
        Assert.contains(['a', 'b', 'c'], new RandomSeededAdapter(3).pick(['a', 'b', 'c']));
        Assert.throws(
            function() {
                new RandomSeededAdapter(3).pick([]);
            },
            { name: 'RangeError' },
        );
    });

    Test.case('fills bytes and words from its draws', function() {
        const bytes = new Uint8Array(16);
        new RandomSeededAdapter(5).fillBytes(bytes);
        Assert.notEqual(bytes, new Uint8Array(16));
        const words = new Uint32Array(4);
        new RandomSeededAdapter(5).fillWords(words);
        Assert.equal([...words], draws(new RandomSeededAdapter(5), 4));
    });

    Test.case('counts the words it has drawn', function() {
        const random = new RandomSeededAdapter(1);
        Assert.equal(random.wordsDrawn, 0);
        random.next();
        random.normal();
        Assert.equal(random.wordsDrawn, 3);
    });

    Test.case('refuses a seed that is not a whole number of 32 bits', function() {
        for(const seed of [-1, 1.5, 2 ** 32, Number.NaN]) {
            Assert.throws(
                function() {
                    return new RandomSeededAdapter(seed);
                },
                { name: 'RangeError' },
                String(seed),
            );
        }
    });
});

Test.group('hashSeedText', function() {
    Test.case('answers the FNV-1a hash of the text', function() {
        // FNV-1a's own published values for the empty text and "a".
        Assert.equal(hashSeedText(''), 0x81_1c_9d_c5);
        Assert.equal(hashSeedText('a'), 0xe4_0c_29_2c);
    });
});
