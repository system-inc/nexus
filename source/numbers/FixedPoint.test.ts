// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { fixedPointFromString, fixedPointToString } from '@nexus/source/numbers/FixedPoint';
import { Test } from '@nexus/source/testing/Test';

Test.case('formatting moves the point and drops only trailing zeros', function() {
    Assert.equal(fixedPointToString(1_500_000_000_000_000_000n, 18), '1.5');
    Assert.equal(fixedPointToString(1n, 18), '0.000000000000000001');
    Assert.equal(fixedPointToString(0n, 18), '0');
    Assert.equal(fixedPointToString(-25n, 1), '-2.5');
    Assert.equal(fixedPointToString(1200n, 0), '1200');
    Assert.equal(fixedPointToString(1_000_000_000n, 9), '1');
});

Test.case('a value of more significant digits than a double holds survives to the last unit', function() {
    // 10.000000000000000001 ether: 21 significant digits, past both a double and Decimal's 20.
    const wei = 10_000_000_000_000_000_001n;
    Assert.equal(fixedPointToString(wei, 18), '10.000000000000000001');
    Assert.equal(fixedPointFromString('10.000000000000000001', 18), wei);
    const largest = 2n ** 256n - 1n;
    Assert.equal(fixedPointFromString(fixedPointToString(largest, 18), 18), largest);
});

Test.case('parsing is exact, and a digit past the precision is refused rather than rounded', function() {
    Assert.equal(fixedPointFromString('1.5', 18), 1_500_000_000_000_000_000n);
    Assert.equal(fixedPointFromString('0', 18), 0n);
    Assert.equal(fixedPointFromString('-2.5', 1), -25n);
    // Trailing zeros past the precision change nothing, so they're taken.
    Assert.equal(fixedPointFromString('1.50', 1), 15n);
    Assert.throws(() => fixedPointFromString('0.0000000000000000001', 18), { message: /more than 18 digits/ });
    Assert.throws(() => fixedPointFromString('1.05', 1), { message: /more than 1 digits/ });
    for(const text of ['', '1.', '.5', '1e18', '0x10', ' 1', '1,5', '--1']) {
        Assert.throws(() => fixedPointFromString(text, 18), { message: /isn't a plain decimal/ }, text);
    }
    Assert.throws(() => fixedPointToString(1n, -1), { name: 'RangeError' });
});
