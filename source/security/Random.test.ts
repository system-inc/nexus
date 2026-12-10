// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    GeneralRandomCharacterSet,
    LowercaseRandomCharacterSet,
    Random,
    runWithRandom,
} from '@nexus/source/security/Random';
import { RandomSeededAdapter } from '@nexus/source/security/random/RandomSeededAdapter';
import { Test } from '@nexus/source/testing/Test';
import { isUuid } from '@nexus/source/validation/StringForm';

/*
 * The draws are random, so the distribution checks allow a wide margin: each bound sits many standard
 * deviations from the expected count, so a failure means a bias, not bad luck. The rejection path is
 * proven exactly by passing Random.integerBelow a source of chosen words.
 */

Test.case('Random.integerBelow draws every value below count and none at or above it', function() {
    const seen = new Set<number>();
    // 600 draws over 6 values: the chance any value is missing is under 6 * (5/6)^600, about 10^-46.
    for(let draw = 0; draw < 600; draw++) {
        const value = Random.integerBelow(6);
        Assert.true(Number.isInteger(value) && value >= 0 && value < 6, String(value));
        seen.add(value);
    }
    Assert.equal(
        [...seen].sort((first, second) => first - second),
        [0, 1, 2, 3, 4, 5],
    );
    Assert.equal(Random.integerBelow(1), 0);
    const widest = Random.integerBelow(0x1_0000_0000);
    Assert.true(widest >= 0 && widest < 0x1_0000_0000);
});

Test.case(
    'Random.integerBelow rejects a word past the last whole multiple of count and draws again',
    function(testContext) {
        // For count 3 the limit is 4294967295, the largest multiple of 3 below 2^32, so 0xffffffff is rejected.
        const words = [0xffffffff, 7];
        const drawWords = testContext.fake(function(array: Uint32Array) {
            array[0] = words.shift() ?? 0;
        });
        Assert.equal(Random.integerBelow(3, drawWords), 1);
        Assert.count(drawWords.calls, 2);
    },
);

Test.case('Random.integerBelow refuses a count that is not a whole number from 1 to 2^32', function() {
    for(const count of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 0x1_0000_0001]) {
        Assert.throws(
            () => Random.integerBelow(count),
            { message: /count must be an integer from 1 to 2\^32/ },
            String(count),
        );
    }
});

Test.case('Random.integerInRange draws from minimum up to, not including, maximumExclusive', function() {
    const seen = new Set<number>();
    // 600 draws over 6 values, as above: every value turns up.
    for(let draw = 0; draw < 600; draw++) {
        const value = Random.integerInRange(-3, 3);
        Assert.true(Number.isInteger(value) && value >= -3 && value < 3, String(value));
        seen.add(value);
    }
    Assert.equal(
        [...seen].sort((first, second) => first - second),
        [-3, -2, -1, 0, 1, 2],
    );
    Assert.equal(Random.integerInRange(41, 42), 41);
    // A range wider than 2^31 that starts past zero, as AirPlay's session identifiers are.
    const wide = Random.integerInRange(1_000_000_000, 4_000_000_000);
    Assert.true(wide >= 1_000_000_000 && wide < 4_000_000_000, String(wide));
});

Test.case(
    'Random.integerInRange adds the minimum to the word it draws, rejecting as Random.integerBelow does',
    function() {
        // A count of 3 rejects 0xffffffff, so the second word, 7, is used: 7 mod 3 is 1, and 10 + 1 is 11.
        const words = [0xffffffff, 7];
        Assert.equal(
            Random.integerInRange(10, 13, function(array) {
                array[0] = words.shift() ?? 0;
            }),
            11,
        );
        // The last of 2^32 integers, from the largest word.
        Assert.equal(
            Random.integerInRange(5, 5 + 0x1_0000_0000, function(array) {
                array[0] = 0xffffffff;
            }),
            4 + 0x1_0000_0000,
        );
    },
);

Test.case('Random.integerInRange refuses ends that are not safe integers spanning 1 to 2^32 integers', function() {
    const refused: readonly (readonly [number, number])[] = [
        [0, 0],
        [5, 4],
        [0, 0x1_0000_0001],
        [0.5, 2],
        [0, Number.NaN],
        [Number.NEGATIVE_INFINITY, 0],
        [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1],
    ];
    for(const [minimum, maximumExclusive] of refused) {
        Assert.throws(
            () => Random.integerInRange(minimum, maximumExclusive),
            { name: 'RangeError', message: /Random.integerInRange takes safe integers/ },
            `${String(minimum)} up to ${String(maximumExclusive)}`,
        );
    }
});

Test.case('Random.unsigned64BitInteger reads eight drawn bytes as one little-endian integer', function() {
    Assert.equal(
        Random.unsigned64BitInteger(function(bytes) {
            bytes.set([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
        }),
        0x0807060504030201n,
    );
    Assert.equal(
        Random.unsigned64BitInteger(function(bytes) {
            bytes.fill(0xff);
        }),
        0xffffffffffffffffn,
    );
    const drawn = Random.unsigned64BitInteger();
    Assert.true(drawn >= 0n && drawn < 0x1_0000_0000_0000_0000n, String(drawn));
    // Two draws of 64 bits are the same once in 2^64.
    Assert.notEqual(Random.unsigned64BitInteger(), drawn);
});

Test.case('Random.shuffled returns every item once and leaves its input as it was', function() {
    const items = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const shuffled = Random.shuffled(items);
    Assert.equal([...shuffled].sort(), items);
    Assert.equal(items, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    Assert.notEqual(shuffled, items);
    Assert.equal(Random.shuffled([]), []);
    Assert.equal(Random.shuffled(['only']), ['only']);
    // An undefined item is an item like any other.
    Assert.count(
        Random.shuffled([undefined, 1, undefined]).filter((item) => item === undefined),
        2,
    );
});

Test.case('Random.shuffled gives every ordering of three items about equally often', function() {
    const counts = new Map<string, number>();
    // 6000 shuffles over 6 orderings: about 1000 each, with a standard deviation near 29, so 800 to 1200 is about 7.
    for(let shuffle = 0; shuffle < 6000; shuffle++) {
        const key = Random.shuffled([0, 1, 2]).join('');
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    Assert.equal([...counts.keys()].sort(), ['012', '021', '102', '120', '201', '210']);
    for(const [ordering, count] of counts) {
        Assert.true(count > 800 && count < 1200, `${ordering} came up ${count} times`);
    }
});

Test.case('Random.uuid is a version 4 UUID in lowercase, different each time', function() {
    const first = Random.uuid();
    Assert.true(isUuid(first), first);
    // The version is the first character of the third group, the variant the first of the fourth.
    Assert.equal(first.charAt(14), '4');
    Assert.oneOf(first.charAt(19), ['8', '9', 'a', 'b']);
    Assert.notEqual(Random.uuid(), first);
});

Test.case('Random.uuid keeps every bit its byte source gave but the six RFC 9562 fixes', function() {
    // All ones and all zeros show which bits are set aside: the version nibble, 4, and the variant's top two bits, 10.
    Assert.equal(
        Random.uuid(function(bytes) {
            bytes.fill(0xff);
        }),
        'ffffffff-ffff-4fff-bfff-ffffffffffff',
    );
    Assert.equal(
        Random.uuid(function(bytes) {
            bytes.fill(0);
        }),
        '00000000-0000-4000-8000-000000000000',
    );
    Assert.equal(
        Random.uuid(function(bytes) {
            bytes.set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
        }),
        '00010203-0405-4607-8809-0a0b0c0d0e0f',
    );
});

Test.case("a test's seeded randomness draws the same UUID and hex again from the same seed", function(testContext) {
    // A case passes testContext.random.fillBytes, so a failure replays from the seed the run names.
    const drawn = Random.uuid(testContext.random.fillBytes);
    Assert.true(isUuid(drawn), drawn);
    const again = new RandomSeededAdapter(testContext.random.seed);
    Assert.equal(Random.uuid(again.fillBytes), drawn);
    Assert.equal(
        Random.hex(12, new RandomSeededAdapter('fixed').fillBytes),
        Random.hex(12, new RandomSeededAdapter('fixed').fillBytes),
    );
});

Test.case('Random.hex is lowercase hex of the length asked, each character from its own byte', function() {
    const drawn = Random.hex(7);
    Assert.matches(drawn, /^[0-9a-f]{7}$/);
    Assert.equal(Random.hex(0), '');
    // The low four bits of each byte choose its character, and no byte is ever drawn again: 256 is a multiple of 16.
    Assert.equal(
        Random.hex(4, function(bytes) {
            bytes.set([0x00, 0x0f, 0xfa, 0x13]);
        }),
        '0fa3',
    );
});

Test.case('Random.hex refuses a length that is not a whole number of zero or more', function() {
    for(const length of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        Assert.throws(() => Random.hex(length), { name: 'RangeError', message: /Random.hex/ }, String(length));
    }
});

Test.group('RandomGeneration', function() {
    Test.group('GENERAL_RANDOM_CHARSET', function() {
        Test.case('contains uppercase letters, lowercase letters, and numbers', function() {
            Assert.equal(GeneralRandomCharacterSet, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789');
            Assert.count(GeneralRandomCharacterSet, 62);
        });
    });

    Test.group('LOWERCASE_RANDOM_CHARSET', function() {
        Test.case('contains only lowercase letters and numbers', function() {
            Assert.equal(LowercaseRandomCharacterSet, 'abcdefghijklmnopqrstuvwxyz0123456789');
            Assert.count(LowercaseRandomCharacterSet, 36);
        });
    });

    Test.group('Random.token', function() {
        Test.case('generates a token of the specified length', function() {
            const token = Random.token(10);
            Assert.count(token, 10);
        });

        Test.case('generates a token with only characters from GENERAL_RANDOM_CHARSET', function() {
            const token = Random.token(50);
            for(const character of token) {
                Assert.contains(GeneralRandomCharacterSet, character);
            }
        });

        Test.case('generates different tokens on multiple calls', function() {
            const token1 = Random.token(20);
            const token2 = Random.token(20);
            Assert.notSame(token1, token2);
        });

        Test.case('handles zero length', function() {
            const token = Random.token(0);
            Assert.equal(token, '');
        });

        Test.case('handles length of 1', function() {
            const token = Random.token(1);
            Assert.count(token, 1);
            Assert.contains(GeneralRandomCharacterSet, token);
        });
    });

    Test.group('Random.identifier', function() {
        Test.case('generates an identifier of the specified length', function() {
            const identifier = Random.identifier(8);
            Assert.count(identifier, 8);
        });

        Test.case('uses GENERAL_RANDOM_CHARSET by default', function() {
            const identifier = Random.identifier(30);
            for(const character of identifier) {
                Assert.contains(GeneralRandomCharacterSet, character);
            }
        });

        Test.case('uses customized charset when provided', function() {
            const customCharacterSet = 'ABC123';
            const identifier = Random.identifier(20, customCharacterSet);
            for(const character of identifier) {
                Assert.contains(customCharacterSet, character);
            }
        });

        Test.case('uses LOWERCASE_RANDOM_CHARSET when provided', function() {
            const identifier = Random.identifier(15, LowercaseRandomCharacterSet);
            for(const character of identifier) {
                Assert.contains(LowercaseRandomCharacterSet, character);
            }
        });

        Test.case('generates different identifiers on multiple calls', function() {
            const id1 = Random.identifier(12);
            const id2 = Random.identifier(12);
            Assert.notSame(id1, id2);
        });

        Test.case('handles zero length', function() {
            const identifier = Random.identifier(0);
            Assert.equal(identifier, '');
        });

        Test.case('handles length of 1 with custom charset', function() {
            const customCharacterSet = 'X';
            const identifier = Random.identifier(1, customCharacterSet);
            Assert.equal(identifier, 'X');
        });

        Test.case('handles undefined customizedCharacterSet parameter', function() {
            const identifier = Random.identifier(10, undefined);
            Assert.count(identifier, 10);
            for(const character of identifier) {
                Assert.contains(GeneralRandomCharacterSet, character);
            }
        });
    });

    Test.group('CSPRNG sourcing', function() {
        Test.case('draws entropy only from its byte source, not Math.random', function(testContext) {
            // Each draw's bytes, in order. For the 62 characters the limit is 248, so 255 is rejected and drawn again.
            const draws = [[255, 0, 1, 2], [61]];
            const drawBytes = testContext.fake(function(bytes: Uint8Array<ArrayBuffer>) {
                bytes.set(draws.shift() ?? []);
            });
            // The string is wholly decided by the bytes the source gave, so nothing else, Math.random included, fed it.
            Assert.equal(Random.token(4, drawBytes), 'ABC9');
            Assert.count(drawBytes.calls, 2);
            Assert.equal(
                Random.identifier(2, 'xy', function(bytes) {
                    bytes.set([1, 0]);
                }),
                'yx',
            );
        });

        Test.case('rejects a charset longer than a byte can index', function() {
            const tooLong = 'a'.repeat(257);
            Assert.throws(
                function() {
                    Random.identifier(4, tooLong);
                },
                { name: 'RangeError' },
            );
        });
    });
});

Test.group('Random.bytes', function() {
    Test.case('fills every byte, across the host limit for one draw', function() {
        const drawn: number[] = [];
        const bytes = Random.bytes(65_537, function(piece) {
            drawn.push(piece.length);
            piece.fill(drawn.length);
        });
        Assert.equal(drawn, [65_536, 1]);
        Assert.equal(bytes.length, 65_537);
        Assert.true(bytes.subarray(0, 65_536).every((byte) => byte === 1));
        Assert.equal(bytes[65_536], 2);
    });

    Test.case('takes no draw for zero and refuses invalid lengths before drawing', function() {
        const unexpected = function(): never {
            throw new Error('unexpected draw');
        };
        Assert.equal(Random.bytes(0, unexpected), new Uint8Array(0));
        for(const length of [-1, 0.5, Infinity]) {
            Assert.throws(() => Random.bytes(length, unexpected), { name: 'RangeError' });
        }
    });
});

// Every Random member's draws, in one order, so two runs under one seed can be compared whole.
function everyMembersDraws(): unknown[] {
    return [
        Array.from(Random.bytes(4)),
        Random.token(6),
        Random.identifier(6, LowercaseRandomCharacterSet),
        Random.hex(6),
        Random.uuid(),
        Random.integerBelow(1_000),
        Random.integerInRange(-50, 50),
        Random.unsigned64BitInteger(),
        Random.fraction(),
        Random.shuffled([1, 2, 3, 4, 5, 6]),
    ];
}

Test.group('the random in effect', function() {
    Test.case('draws through every Random member the same again under the same seed', function() {
        const first = runWithRandom(new RandomSeededAdapter('a seed'), everyMembersDraws);
        const second = runWithRandom(new RandomSeededAdapter('a seed'), everyMembersDraws);
        const other = runWithRandom(new RandomSeededAdapter('another seed'), everyMembersDraws);

        Assert.equal(first, second);
        Assert.notEqual(first, other);
    });

    Test.case('draws what a source passed to each member would draw', function() {
        const inEffect = runWithRandom(new RandomSeededAdapter(7), function() {
            return [Random.uuid(), Random.integerBelow(97), Random.fraction()];
        });
        const passed = new RandomSeededAdapter(7);

        Assert.equal(inEffect, [
            Random.uuid(passed.fillBytes),
            Random.integerBelow(97, passed.fillWords),
            passed.next(),
        ]);
    });
});

Test.group('Random.fraction', function() {
    Test.case('reads one word as a number from 0 up to but not including 1', function() {
        const fractionOf = function(word: number): number {
            return Random.fraction(function(words) {
                words[0] = word;
            });
        };

        Assert.equal(fractionOf(0), 0);
        Assert.equal(fractionOf(0x8000_0000), 0.5);
        Assert.true(fractionOf(0xffff_ffff) < 1);
    });
});
