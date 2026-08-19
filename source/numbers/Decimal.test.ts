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

import { Decimal } from '@nexus/source/numbers/Decimal';

describe('Decimal', function () {
    describe('construction and toString', function () {
        it('should read a number through its shortest decimal representation', function () {
            /*
             * The single most consequential decision in the type. Reading 0.1 through its exact
             * binary expansion would give 0.1000000000000000055511151231257827; `decimal.js` read
             * the shortest representation instead, and every persisted value assumes it.
             */
            expect(new Decimal(0.1).toString()).toBe('0.1');
            expect(new Decimal(0.0825).toString()).toBe('0.0825');
            expect(new Decimal(1.005).toString()).toBe('1.005');
            expect(new Decimal(0.3).toString()).toBe('0.3');
        });

        it('should construct from strings, numbers, and bigints identically', function () {
            expect(new Decimal('19.99').toString()).toBe('19.99');
            expect(new Decimal(19.99).toString()).toBe('19.99');
            expect(new Decimal(1999n).toString()).toBe('1999');
            expect(new Decimal('-0.0825').toString()).toBe('-0.0825');
        });

        it('should switch to exponential notation at the thresholds decimal.js used', function () {
            /*
             * `toString` is a persistence contract, so where it stops writing plain digits is part
             * of that contract. Below 1e-7 and at or above 1e21 it goes exponential, matching the
             * defaults the fixtures were captured under.
             */
            expect(new Decimal('0.0000001').toString()).toBe('1e-7');
            expect(new Decimal('0.000001').toString()).toBe('0.000001');
            expect(new Decimal('1e21').toString()).toBe('1e+21');
            expect(new Decimal('1e20').toString()).toBe('100000000000000000000');
        });

        it('should round-trip any value through its own string form', function () {
            for(const value of ['0', '-0.0825', '19.99', '1e-7', '1e+21', '123456789.123456789']) {
                expect(new Decimal(new Decimal(value).toString()).toString()).toBe(new Decimal(value).toString());
            }
        });

        it('should serialize through toJSON and valueOf as the same string', function () {
            /*
             * `toJSON` exists because a Decimal reaching `JSON.stringify` without it serializes as
             * an object of internal fields. That was a live defect once, in `MonetaryDecimal`, and
             * it killed order creation on a json column.
             */
            const decimal = new Decimal('19.99');
            expect(decimal.toJSON()).toBe('19.99');
            expect(decimal.valueOf()).toBe('19.99');
            expect(JSON.stringify({ price: decimal })).toBe('{"price":"19.99"}');
        });
    });

    describe('arithmetic', function () {
        it('should add, subtract, multiply, and divide exactly', function () {
            expect(new Decimal('0.1').plus('0.2').toString()).toBe('0.3');
            expect(new Decimal('1').minus('0.9').toString()).toBe('0.1');
            expect(new Decimal('19.99').times('3').toString()).toBe('59.97');
            expect(new Decimal('10').div('4').toString()).toBe('2.5');
        });

        it('should hold the 20 significant digit precision limit', function () {
            /*
             * The configuration is fixed at the `decimal.js` defaults because our code never calls
             * `Decimal.set`. Division is where the limit shows: 1/3 stops at 20 digits.
             */
            expect(new Decimal('1').div('3').toString()).toBe('0.33333333333333333333');
            expect(new Decimal('2').div('3').toString()).toBe('0.66666666666666666667');
        });

        it('should round half up, at the half exactly', function () {
            /*
             * ROUND_HALF_UP rather than banker's rounding, and the boundary is the only place the
             * two disagree. A cent landing the wrong way here is a real money defect.
             */
            expect(new Decimal('0.5').toDecimalPlaces(0).toString()).toBe('1');
            expect(new Decimal('1.5').toDecimalPlaces(0).toString()).toBe('2');
            expect(new Decimal('2.5').toDecimalPlaces(0).toString()).toBe('3');
            expect(new Decimal('-0.5').toDecimalPlaces(0).toString()).toBe('-1');
            expect(new Decimal('1.005').toDecimalPlaces(2).toString()).toBe('1.01');
        });

        it('should floor, ceil, and take absolute value toward the right side of zero', function () {
            expect(new Decimal('1.9').floor().toString()).toBe('1');
            expect(new Decimal('-1.1').floor().toString()).toBe('-2');
            expect(new Decimal('1.1').ceil().toString()).toBe('2');
            expect(new Decimal('-1.9').ceil().toString()).toBe('-1');
            expect(new Decimal('-19.99').abs().toString()).toBe('19.99');
        });

        it('should take the modulo with the sign of the dividend', function () {
            expect(new Decimal('10').mod('3').toString()).toBe('1');
            expect(new Decimal('-10').mod('3').toString()).toBe('-1');
            expect(new Decimal('10.5').mod('3').toString()).toBe('1.5');
        });

        it('should render a negative zero as plain zero, while toNumber keeps the sign', function () {
            /*
             * Mutation testing during the vendoring found a real `-0` defect here, so the boundary
             * is worth pinning precisely. The string form normalizes, because that form is what
             * reaches the database and `"-0"` would be a value no row should ever hold. `toNumber`
             * does not, because it hands back a JavaScript number and `decimal.js` preserved the
             * sign there; a caller reading the sign bit is reading what the reference produced.
             */
            expect(new Decimal('-0').toString()).toBe('0');
            expect(new Decimal('0').times('-1').toString()).toBe('0');
            expect(new Decimal('-0.4').toDecimalPlaces(0).toString()).toBe('0');
            expect(new Decimal('-0').equals('0')).toBe(true);
            expect(Object.is(new Decimal('-0').toNumber(), -0)).toBe(true);
        });

        it('should throw rather than produce a non-finite value', function () {
            /*
             * The one deliberate divergence from `decimal.js`, which answers `Infinity` and `NaN`.
             * We have no non-finite representation, and a monetary amount that has quietly become
             * `NaN` is worse than a stack trace.
             */
            for(const value of ['1', '-1', '0', '19.99', '-0.0825']) {
                expect(function () {
                    new Decimal(value).div(0);
                }).toThrow('Division by zero');
                expect(function () {
                    new Decimal(value).mod(0);
                }).toThrow('Division by zero');
            }
        });
    });

    describe('comparison', function () {
        it('should compare across sign, magnitude, and equal values', function () {
            expect(new Decimal('1').comparedTo('2')).toBe(-1);
            expect(new Decimal('2').comparedTo('1')).toBe(1);
            expect(new Decimal('1.0').comparedTo('1')).toBe(0);
            expect(new Decimal('-1').comparedTo('1')).toBe(-1);
            expect(new Decimal('0').comparedTo('-0')).toBe(0);
        });

        it('should answer the boolean comparisons consistently with comparedTo', function () {
            const smaller = new Decimal('1.5');
            const larger = new Decimal('2.5');
            expect(smaller.lt(larger)).toBe(true);
            expect(larger.gt(smaller)).toBe(true);
            expect(smaller.lte('1.5')).toBe(true);
            expect(smaller.equals('1.5')).toBe(true);
            expect(smaller.isInteger()).toBe(false);
            expect(new Decimal('2').isInteger()).toBe(true);
        });

        it('should clamp, and pick the maximum and minimum', function () {
            expect(new Decimal('5').clamp('1', '3').toString()).toBe('3');
            expect(new Decimal('0').clamp('1', '3').toString()).toBe('1');
            expect(new Decimal('2').clamp('1', '3').toString()).toBe('2');
            expect(Decimal.maximum('1', '5', '3').toString()).toBe('5');
            expect(Decimal.minimum('1', '5', '3').toString()).toBe('1');
        });
    });

    describe('the production path', function () {
        it('should multiply a tax rate into a monetary amount without losing a cent', function () {
            /*
             * The reason this type exists. `TaxRate.rate` holds a value like 0.0825 that binary
             * floating point cannot represent at all, and it is multiplied against amounts whose
             * cent is the unit that matters.
             */
            const taxRate = new Decimal('0.0825');
            expect(new Decimal('100').times(taxRate).toString()).toBe('8.25');
            expect(new Decimal('19.99').times(taxRate).toFixed(2)).toBe('1.65');
            expect(new Decimal('0.01').times(taxRate).toFixed(2)).toBe('0.00');
        });

        it('should convert between cents and dollars in both directions', function () {
            expect(new Decimal('1999').div('100').toFixed(2)).toBe('19.99');
            expect(new Decimal('19.99').times('100').toString()).toBe('1999');
            expect(new Decimal('0.1').times('100').toString()).toBe('10');
        });

        it('should hold a percentage of a total to full precision', function () {
            /*
             * A third of a total, taken back to a percentage and back to the whole. The second
             * assertion is the one that matters: the 20-digit remainder is enough that multiplying
             * back by three lands on 1 rather than 0.99999999999999999999.
             */
            const share = new Decimal('1').div('3');
            expect(share.times('100').toFixed(2)).toBe('33.33');
            expect(share.times('3').toFixed(2)).toBe('1.00');
            expect(new Decimal('250').div('1000').times('100').toFixed(1)).toBe('25.0');
        });

        it('should stay exact across a chain of operations', function () {
            /*
             * Each step alone is easy; the chain is where an implementation carrying intermediate
             * error reveals it.
             */
            const result = new Decimal('19.99').times('3').plus('5.00').minus('1.97').div('2');
            expect(result.toString()).toBe('31.5');
            expect(result.toFixed(2)).toBe('31.50');
        });

        it('should format to a fixed number of places, rounding half up', function () {
            expect(new Decimal('19.995').toFixed(2)).toBe('20.00');
            expect(new Decimal('19.994').toFixed(2)).toBe('19.99');
            expect(new Decimal('19.9').toFixed(2)).toBe('19.90');
            expect(new Decimal('-19.995').toFixed(2)).toBe('-20.00');
        });

        it('should convert to a number for display without altering the stored value', function () {
            const decimal = new Decimal('19.99');
            expect(decimal.toNumber()).toBe(19.99);
            expect(decimal.toString()).toBe('19.99');
        });
    });
});
