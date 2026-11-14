// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import { test } from 'node:test';

// Dependencies - Nexus
import { fixedPointFromString, fixedPointToString } from '@nexus/source/numbers/FixedPoint';

void test('formatting moves the point and drops only trailing zeros', function() {
    NodeAssert.equal(fixedPointToString(1_500_000_000_000_000_000n, 18), '1.5');
    NodeAssert.equal(fixedPointToString(1n, 18), '0.000000000000000001');
    NodeAssert.equal(fixedPointToString(0n, 18), '0');
    NodeAssert.equal(fixedPointToString(-25n, 1), '-2.5');
    NodeAssert.equal(fixedPointToString(1200n, 0), '1200');
    NodeAssert.equal(fixedPointToString(1_000_000_000n, 9), '1');
});

void test('a value of more significant digits than a double holds survives to the last unit', function() {
    // 10.000000000000000001 ether: 21 significant digits, past both a double and Decimal's 20.
    const wei = 10_000_000_000_000_000_001n;
    NodeAssert.equal(fixedPointToString(wei, 18), '10.000000000000000001');
    NodeAssert.equal(fixedPointFromString('10.000000000000000001', 18), wei);
    const largest = 2n ** 256n - 1n;
    NodeAssert.equal(fixedPointFromString(fixedPointToString(largest, 18), 18), largest);
});

void test('parsing is exact, and a digit past the precision is refused rather than rounded', function() {
    NodeAssert.equal(fixedPointFromString('1.5', 18), 1_500_000_000_000_000_000n);
    NodeAssert.equal(fixedPointFromString('0', 18), 0n);
    NodeAssert.equal(fixedPointFromString('-2.5', 1), -25n);
    // Trailing zeros past the precision change nothing, so they're taken.
    NodeAssert.equal(fixedPointFromString('1.50', 1), 15n);
    NodeAssert.throws(() => fixedPointFromString('0.0000000000000000001', 18), /more than 18 digits/);
    NodeAssert.throws(() => fixedPointFromString('1.05', 1), /more than 1 digits/);
    for(const text of ['', '1.', '.5', '1e18', '0x10', ' 1', '1,5', '--1']) {
        NodeAssert.throws(() => fixedPointFromString(text, 18), /isn't a plain decimal/, text);
    }
    NodeAssert.throws(() => fixedPointToString(1n, -1), RangeError);
});
