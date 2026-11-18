// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import { mock, test } from 'node:test';

// Dependencies - Nexus
import { randomIntegerBelow, randomShuffled } from '@nexus/source/security/random/Random';

/*
 * The draws are random, so the distribution checks allow a wide margin: each bound sits many standard
 * deviations from the expected count, so a failure means a bias, not bad luck. The rejection path is
 * proven exactly by feeding `crypto.getRandomValues` chosen words.
 */

void test('randomIntegerBelow draws every value below count and none at or above it', function() {
    const seen = new Set<number>();
    // 600 draws over 6 values: the chance any value is missing is under 6 * (5/6)^600, about 10^-46.
    for(let draw = 0; draw < 600; draw++) {
        const value = randomIntegerBelow(6);
        NodeAssert.ok(Number.isInteger(value) && value >= 0 && value < 6, String(value));
        seen.add(value);
    }
    NodeAssert.deepEqual(
        [...seen].sort((first, second) => first - second),
        [0, 1, 2, 3, 4, 5],
    );
    NodeAssert.equal(randomIntegerBelow(1), 0);
    const widest = randomIntegerBelow(0x1_0000_0000);
    NodeAssert.ok(widest >= 0 && widest < 0x1_0000_0000);
});

void test('randomIntegerBelow rejects a word past the last whole multiple of count and draws again', function() {
    // For count 3 the limit is 4294967295, the largest multiple of 3 below 2^32, so 0xffffffff is rejected.
    const words = [0xffffffff, 7];
    const drawing = mock.method(crypto, 'getRandomValues', function(array: Uint32Array) {
        array[0] = words.shift() ?? 0;
        return array;
    });
    try {
        NodeAssert.equal(randomIntegerBelow(3), 1);
        NodeAssert.equal(drawing.mock.callCount(), 2);
    }
    finally {
        drawing.mock.restore();
    }
});

void test('randomIntegerBelow refuses a count that is not a whole number from 1 to 2^32', function() {
    for(const count of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 0x1_0000_0001]) {
        NodeAssert.throws(() => randomIntegerBelow(count), /count must be an integer from 1 to 2\^32/, String(count));
    }
});

void test('randomShuffled returns every item once and leaves its input as it was', function() {
    const items = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const shuffled = randomShuffled(items);
    NodeAssert.deepEqual([...shuffled].sort(), items);
    NodeAssert.deepEqual(items, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    NodeAssert.notEqual(shuffled, items);
    NodeAssert.deepEqual(randomShuffled([]), []);
    NodeAssert.deepEqual(randomShuffled(['only']), ['only']);
    // An undefined item is an item like any other.
    NodeAssert.deepEqual(randomShuffled([undefined, 1, undefined]).filter((item) => item === undefined).length, 2);
});

void test('randomShuffled gives every ordering of three items about equally often', function() {
    const counts = new Map<string, number>();
    // 6000 shuffles over 6 orderings: about 1000 each, with a standard deviation near 29, so 800 to 1200 is about 7.
    for(let shuffle = 0; shuffle < 6000; shuffle++) {
        const key = randomShuffled([0, 1, 2]).join('');
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    NodeAssert.deepEqual([...counts.keys()].sort(), ['012', '021', '102', '120', '201', '210']);
    for(const [ordering, count] of counts) {
        NodeAssert.ok(count > 800 && count < 1200, `${ordering} came up ${count} times`);
    }
});
