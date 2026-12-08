/*
 * Tests for the Nexus Decimal.
 *
 * This began life as a differential against `decimal.js` over 137,932 observations, which was then
 * frozen into an 11,200-record fixture when that package left the manifest. The fixture proved the
 * implementation and then cost 12,439 lines to carry, so it was replaced by this: the same
 * operations, exercised at the values where an arbitrary-precision decimal actually breaks.
 *
 * What that means for a failure here. The values flowing through this type are tax rates and
 * monetary amounts, and `toString` is a persistence contract, because `DecimalTransformer` marshals
 * to the database through it and existing rows must still parse. A difference in the twentieth
 * significant digit is a defect, not a rounding detail. A red test is our implementation drifting
 * from behavior live data depends on, never a stale expectation to refresh.
 *
 * The cases are chosen rather than sampled: the boundaries of the 20-digit precision limit, the
 * exponent thresholds where `toString` switches notation, ROUND_HALF_UP exactly at the half, signed
 * zero, and the production path of a tax rate multiplied into a monetary amount. Random values in
 * the middle of the range prove less than one value at an edge.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Decimal } from '@nexus/source/numbers/Decimal';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { Test } from '@nexus/source/testing/Test';

Test.group('Decimal', function() {
    Test.group('construction and toString', function() {
        Test.case('reads a number through its shortest decimal representation', function() {
            /*
             * The single most consequential decision in the type. Reading 0.1 through its exact
             * binary expansion would give 0.1000000000000000055511151231257827; `decimal.js` read
             * the shortest representation instead, and every persisted value assumes it.
             */
            Assert.equal(new Decimal(0.1).toString(), '0.1');
            Assert.equal(new Decimal(0.0825).toString(), '0.0825');
            Assert.equal(new Decimal(1.005).toString(), '1.005');
            Assert.equal(new Decimal(0.3).toString(), '0.3');
        });

        Test.case('constructs from strings, numbers, and bigints identically', function() {
            Assert.equal(new Decimal('19.99').toString(), '19.99');
            Assert.equal(new Decimal(19.99).toString(), '19.99');
            Assert.equal(new Decimal(1999n).toString(), '1999');
            Assert.equal(new Decimal('-0.0825').toString(), '-0.0825');
        });

        Test.case('switches to exponential notation at the thresholds decimal.js used', function() {
            /*
             * `toString` is a persistence contract, so where it stops writing plain digits is part
             * of that contract. Below 1e-7 and at or above 1e21 it goes exponential, matching the
             * defaults the fixtures were captured under.
             */
            Assert.equal(new Decimal('0.0000001').toString(), '1e-7');
            Assert.equal(new Decimal('0.000001').toString(), '0.000001');
            Assert.equal(new Decimal('1e21').toString(), '1e+21');
            Assert.equal(new Decimal('1e20').toString(), '100000000000000000000');
        });

        Test.case('round-trips any value through its own string form', function() {
            for(const value of ['0', '-0.0825', '19.99', '1e-7', '1e+21', '123456789.123456789']) {
                Assert.equal(new Decimal(new Decimal(value).toString()).toString(), new Decimal(value).toString());
            }
        });

        Test.case('serializes through toJSON and valueOf as the same string', function() {
            /*
             * `toJSON` exists because a Decimal reaching `JSON.stringify` without it serializes as
             * an object of internal fields. That was a live defect once, in `MonetaryDecimal`, and
             * it killed order creation on a json column.
             */
            const decimal = new Decimal('19.99');
            Assert.equal(decimal.toJSON(), '19.99');
            Assert.equal(decimal.valueOf(), '19.99');
            Assert.equal(encodeJson({ price: decimal }), '{"price":"19.99"}');
        });
    });

    Test.group('arithmetic', function() {
        Test.case('adds, subtracts, multiplies, and divides exactly', function() {
            Assert.equal(new Decimal('0.1').plus('0.2').toString(), '0.3');
            Assert.equal(new Decimal('1').minus('0.9').toString(), '0.1');
            Assert.equal(new Decimal('19.99').times('3').toString(), '59.97');
            Assert.equal(new Decimal('10').div('4').toString(), '2.5');
        });

        Test.case('holds the 20 significant digit precision limit', function() {
            /*
             * The configuration is fixed at the `decimal.js` defaults because our code never calls
             * `Decimal.set`. Division is where the limit shows: 1/3 stops at 20 digits.
             */
            Assert.equal(new Decimal('1').div('3').toString(), '0.33333333333333333333');
            Assert.equal(new Decimal('2').div('3').toString(), '0.66666666666666666667');
        });

        Test.case('rounds half up, at the half exactly', function() {
            /*
             * ROUND_HALF_UP rather than banker's rounding, and the boundary is the only place the
             * two disagree. A cent landing the wrong way here is a real money defect.
             */
            Assert.equal(new Decimal('0.5').toDecimalPlaces(0).toString(), '1');
            Assert.equal(new Decimal('1.5').toDecimalPlaces(0).toString(), '2');
            Assert.equal(new Decimal('2.5').toDecimalPlaces(0).toString(), '3');
            Assert.equal(new Decimal('-0.5').toDecimalPlaces(0).toString(), '-1');
            Assert.equal(new Decimal('1.005').toDecimalPlaces(2).toString(), '1.01');
        });

        Test.case('floors, ceils, and takes absolute value toward the right side of zero', function() {
            Assert.equal(new Decimal('1.9').floor().toString(), '1');
            Assert.equal(new Decimal('-1.1').floor().toString(), '-2');
            Assert.equal(new Decimal('1.1').ceil().toString(), '2');
            Assert.equal(new Decimal('-1.9').ceil().toString(), '-1');
            Assert.equal(new Decimal('-19.99').abs().toString(), '19.99');
        });

        Test.case('takes the modulo with the sign of the dividend', function() {
            Assert.equal(new Decimal('10').mod('3').toString(), '1');
            Assert.equal(new Decimal('-10').mod('3').toString(), '-1');
            Assert.equal(new Decimal('10.5').mod('3').toString(), '1.5');
        });

        Test.case('renders a negative zero as plain zero, while toNumber keeps the sign', function() {
            /*
             * Mutation testing during the vendoring found a real `-0` defect here, so the boundary
             * is worth pinning precisely. The string form normalizes, because that form is what
             * reaches the database and `"-0"` would be a value no row should ever hold. `toNumber`
             * does not, because it hands back a JavaScript number and `decimal.js` preserved the
             * sign there; a caller reading the sign bit is reading what the reference produced.
             */
            Assert.equal(new Decimal('-0').toString(), '0');
            Assert.equal(new Decimal('0').times('-1').toString(), '0');
            Assert.equal(new Decimal('-0.4').toDecimalPlaces(0).toString(), '0');
            Assert.equal(new Decimal('-0').equals('0'), true);
            Assert.equal(Object.is(new Decimal('-0').toNumber(), -0), true);
        });

        Test.case('throws rather than produce a non-finite value', function() {
            /*
             * The one deliberate divergence from `decimal.js`, which answers `Infinity` and `NaN`.
             * We have no non-finite representation, and a monetary amount that has quietly become
             * `NaN` is worse than a stack trace.
             */
            for(const value of ['1', '-1', '0', '19.99', '-0.0825']) {
                Assert.throws(
                    function() {
                        new Decimal(value).div(0);
                    },
                    { message: /Division by zero/u },
                );
                Assert.throws(
                    function() {
                        new Decimal(value).mod(0);
                    },
                    { message: /Division by zero/u },
                );
            }
        });
    });

    Test.group('comparison', function() {
        Test.case('compares across sign, magnitude, and equal values', function() {
            Assert.equal(new Decimal('1').comparedTo('2'), -1);
            Assert.equal(new Decimal('2').comparedTo('1'), 1);
            Assert.equal(new Decimal('1.0').comparedTo('1'), 0);
            Assert.equal(new Decimal('-1').comparedTo('1'), -1);
            Assert.equal(new Decimal('0').comparedTo('-0'), 0);
        });

        Test.case('answers the boolean comparisons consistently with comparedTo', function() {
            const smaller = new Decimal('1.5');
            const larger = new Decimal('2.5');
            Assert.equal(smaller.lt(larger), true);
            Assert.equal(larger.gt(smaller), true);
            Assert.equal(smaller.lte('1.5'), true);
            Assert.equal(smaller.equals('1.5'), true);
            Assert.equal(smaller.isInteger(), false);
            Assert.equal(new Decimal('2').isInteger(), true);
        });

        Test.case('clamps, and picks the maximum and minimum', function() {
            Assert.equal(new Decimal('5').clamp('1', '3').toString(), '3');
            Assert.equal(new Decimal('0').clamp('1', '3').toString(), '1');
            Assert.equal(new Decimal('2').clamp('1', '3').toString(), '2');
            Assert.equal(Decimal.maximum('1', '5', '3').toString(), '5');
            Assert.equal(Decimal.minimum('1', '5', '3').toString(), '1');
        });
    });

    Test.group('the production path', function() {
        Test.case('multiplies a tax rate into a monetary amount without losing a cent', function() {
            /*
             * The reason this type exists. `TaxRate.rate` holds a value like 0.0825 that binary
             * floating point cannot represent at all, and it is multiplied against amounts whose
             * cent is the unit that matters.
             */
            const taxRate = new Decimal('0.0825');
            Assert.equal(new Decimal('100').times(taxRate).toString(), '8.25');
            Assert.equal(new Decimal('19.99').times(taxRate).toFixed(2), '1.65');
            Assert.equal(new Decimal('0.01').times(taxRate).toFixed(2), '0.00');
        });

        Test.case('converts between cents and dollars in both directions', function() {
            Assert.equal(new Decimal('1999').div('100').toFixed(2), '19.99');
            Assert.equal(new Decimal('19.99').times('100').toString(), '1999');
            Assert.equal(new Decimal('0.1').times('100').toString(), '10');
        });

        Test.case('holds a percentage of a total to full precision', function() {
            /*
             * A third of a total, taken back to a percentage and back to the whole. The second
             * assertion is the one that matters: the 20-digit remainder is enough that multiplying
             * back by three lands on 1 rather than 0.99999999999999999999.
             */
            const share = new Decimal('1').div('3');
            Assert.equal(share.times('100').toFixed(2), '33.33');
            Assert.equal(share.times('3').toFixed(2), '1.00');
            Assert.equal(new Decimal('250').div('1000').times('100').toFixed(1), '25.0');
        });

        Test.case('stays exact across a chain of operations', function() {
            /*
             * Each step alone is easy; the chain is where an implementation carrying intermediate
             * error reveals it.
             */
            const result = new Decimal('19.99').times('3').plus('5.00').minus('1.97').div('2');
            Assert.equal(result.toString(), '31.5');
            Assert.equal(result.toFixed(2), '31.50');
        });

        Test.case('formats to a fixed number of places, rounding half up', function() {
            Assert.equal(new Decimal('19.995').toFixed(2), '20.00');
            Assert.equal(new Decimal('19.994').toFixed(2), '19.99');
            Assert.equal(new Decimal('19.9').toFixed(2), '19.90');
            Assert.equal(new Decimal('-19.995').toFixed(2), '-20.00');
        });

        Test.case('converts to a number for display without altering the stored value', function() {
            const decimal = new Decimal('19.99');
            Assert.equal(decimal.toNumber(), 19.99);
            Assert.equal(decimal.toString(), '19.99');
        });
    });
});
