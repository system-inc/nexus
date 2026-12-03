// Dependencies - Nexus
import { MonetaryDecimal } from '@nexus/source/money/MonetaryDecimal';
import { MonetaryDecimalTransformer } from '@nexus/source/money/MonetaryDecimalTransformer';
import { Decimal } from '@nexus/source/numbers/Decimal';
import { parseJsonOrThrow } from '@nexus/source/structured-text/json/Json';
import { isString } from '@nexus/source/validation/Guard';

describe('MonetaryDecimal', function() {
    describe('constructor', function() {
        it('should correctly initialize from various types', function() {
            expect(new MonetaryDecimal(100).toNumber()).toBe(100);
            expect(new MonetaryDecimal('200').toNumber()).toBe(200);
            expect(new MonetaryDecimal(new MonetaryDecimal(300)).toNumber()).toBe(300);
        });

        it('should handle zero values', function() {
            expect(new MonetaryDecimal(0).toNumber()).toBe(0);
            expect(new MonetaryDecimal('0').toNumber()).toBe(0);
        });

        it('should handle negative values', function() {
            expect(new MonetaryDecimal(-100).toNumber()).toBe(-100);
            expect(new MonetaryDecimal('-150').toNumber()).toBe(-150);
        });

        it('should handle Decimal input', function() {
            const decimal = new Decimal(500);
            expect(new MonetaryDecimal(decimal).toNumber()).toBe(500);
        });

        it('should handle large integer values', function() {
            const largeValue = 999999999;
            expect(new MonetaryDecimal(largeValue).toNumber()).toBe(largeValue);
        });

        it('should throw an error for non-integer values', function() {
            expect(() => new MonetaryDecimal(123.45)).toThrow('MonetaryDecimal can only accept integer[cent] values');
            expect(() => new MonetaryDecimal('123.45')).toThrow('MonetaryDecimal can only accept integer[cent] values');
            expect(() => new MonetaryDecimal(new Decimal(123.45))).toThrow(
                'MonetaryDecimal can only accept integer[cent] values',
            );
        });
    });

    describe('arithmetic operations', function() {
        it('should correctly add values', function() {
            const base = new MonetaryDecimal(100);
            expect(base.plus(new MonetaryDecimal(50)).toNumber()).toBe(150);
            expect(base.plus(new MonetaryDecimal(0)).toNumber()).toBe(100);
            expect(base.plus(new MonetaryDecimal(-25)).toNumber()).toBe(75);
        });

        it('should correctly subtract values', function() {
            const base = new MonetaryDecimal(100);
            expect(base.minus(new MonetaryDecimal(30)).toNumber()).toBe(70);
            expect(base.minus(new MonetaryDecimal(0)).toNumber()).toBe(100);
            expect(base.minus(new MonetaryDecimal(150)).toNumber()).toBe(-50);
        });

        it('should correctly multiply values', function() {
            const base = new MonetaryDecimal(100);
            expect(base.times(2).toNumber()).toBe(200);
            expect(base.times(0.333).toNumber()).toBe(33); // Should floor the result
            expect(base.times(0).toNumber()).toBe(0);
            expect(base.times(-1).toNumber()).toBe(-100);
        });

        it('should correctly divide values', function() {
            const base = new MonetaryDecimal(100);
            expect(base.div(2).toNumber()).toBe(50);
            expect(base.div(3).toNumber()).toBe(33); // Should floor the result
            expect(base.div(-2).toNumber()).toBe(-50);
        });

        it('should floor multiplication results', function() {
            const base = new MonetaryDecimal(100);
            expect(base.times(1.99).toNumber()).toBe(199); // 199.0 floored
            expect(base.times(1.01).toNumber()).toBe(101); // 101.0 floored
        });

        it('should floor division results', function() {
            const base = new MonetaryDecimal(100);
            expect(base.div(3).toNumber()).toBe(33); // 33.33... floored to 33
            expect(base.div(7).toNumber()).toBe(14); // 14.28... floored to 14
        });
    });

    describe('comparison methods', function() {
        it('should compare values correctly with equals', function() {
            const value1 = new MonetaryDecimal(100);
            const value2 = new MonetaryDecimal(100);
            const value3 = new MonetaryDecimal(200);
            expect(value1.equals(value2)).toBeTruthy();
            expect(value1.equals(value3)).toBeFalsy();
        });

        it('should compare with different types', function() {
            const monetary = new MonetaryDecimal(100);
            expect(monetary.equals(100)).toBeTruthy();
            expect(monetary.equals(new Decimal(100))).toBeTruthy();
            expect(monetary.equals(new MonetaryDecimal(100))).toBeTruthy();
        });

        it('should handle notEquals correctly', function() {
            const value1 = new MonetaryDecimal(100);
            const value2 = new MonetaryDecimal(100);
            const value3 = new MonetaryDecimal(200);
            expect(value1.notEquals(value2)).toBeFalsy();
            expect(value1.notEquals(value3)).toBeTruthy();
        });

        it('should handle zero and negative comparisons', function() {
            const zero = new MonetaryDecimal(0);
            const positive = new MonetaryDecimal(100);
            const negative = new MonetaryDecimal(-100);

            expect(zero.equals(0)).toBeTruthy();
            expect(positive.notEquals(negative)).toBeTruthy();
            expect(negative.equals(-100)).toBeTruthy();
        });
    });

    describe('toString method', function() {
        it('should convert to string correctly', function() {
            expect(new MonetaryDecimal(100).toString()).toBe('100');
            expect(new MonetaryDecimal(0).toString()).toBe('0');
            expect(new MonetaryDecimal(-50).toString()).toBe('-50');
            expect(new MonetaryDecimal(12345).toString()).toBe('12345');
        });
    });

    describe('toDollarAmount method', function() {
        it('should handle decimals', function() {
            const base = new MonetaryDecimal(360);
            expect(base.div(100).toNumber()).toBe(3);
            expect(base.toDollarAmount()).toBe(3.6);
        });

        it('should convert cents to dollar amounts correctly', function() {
            expect(new MonetaryDecimal(100).toDollarAmount()).toBe(1.0);
            expect(new MonetaryDecimal(123).toDollarAmount()).toBe(1.23);
            expect(new MonetaryDecimal(50).toDollarAmount()).toBe(0.5);
            expect(new MonetaryDecimal(1).toDollarAmount()).toBe(0.01);
            expect(new MonetaryDecimal(0).toDollarAmount()).toBe(0.0);
        });

        it('should handle negative amounts', function() {
            expect(new MonetaryDecimal(-100).toDollarAmount()).toBe(-1.0);
            expect(new MonetaryDecimal(-123).toDollarAmount()).toBe(-1.23);
        });

        it('should handle large amounts', function() {
            expect(new MonetaryDecimal(123456).toDollarAmount()).toBe(1234.56);
            expect(new MonetaryDecimal(1000000).toDollarAmount()).toBe(10000.0);
        });

        it('should round to 2 decimal places', function() {
            // Test that it properly formats to 2 decimal places
            expect(new MonetaryDecimal(100).toDollarAmount()).toBe(1.0);
            expect(new MonetaryDecimal(105).toDollarAmount()).toBe(1.05);
        });
    });

    describe('static methods', function() {
        describe('maximum', function() {
            it('should return the maximum value', function() {
                const values = [new MonetaryDecimal(100), new MonetaryDecimal(200), new MonetaryDecimal(50)];
                const result = MonetaryDecimal.maximum(...values);
                expect(result.toNumber()).toBe(200);
            });

            it('should handle negative values', function() {
                const values = [new MonetaryDecimal(-100), new MonetaryDecimal(-200), new MonetaryDecimal(-50)];
                const result = MonetaryDecimal.maximum(...values);
                expect(result.toNumber()).toBe(-50);
            });

            it('should handle single value', function() {
                const result = MonetaryDecimal.maximum(new MonetaryDecimal(42));
                expect(result.toNumber()).toBe(42);
            });

            it('should handle mixed positive and negative', function() {
                const values = [new MonetaryDecimal(-100), new MonetaryDecimal(200), new MonetaryDecimal(-50)];
                const result = MonetaryDecimal.maximum(...values);
                expect(result.toNumber()).toBe(200);
            });

            it('should reject an empty call rather than report a fabricated amount', function() {
                expect(() => MonetaryDecimal.maximum()).toThrow('MonetaryDecimal.maximum requires at least one value');
            });
        });

        describe('minimum', function() {
            it('should return the minimum value', function() {
                const values = [new MonetaryDecimal(100), new MonetaryDecimal(200), new MonetaryDecimal(50)];
                const result = MonetaryDecimal.minimum(...values);
                expect(result.toNumber()).toBe(50);
            });

            it('should handle negative values', function() {
                const values = [new MonetaryDecimal(-100), new MonetaryDecimal(-200), new MonetaryDecimal(-50)];
                const result = MonetaryDecimal.minimum(...values);
                expect(result.toNumber()).toBe(-200);
            });

            it('should handle single value', function() {
                const result = MonetaryDecimal.minimum(new MonetaryDecimal(42));
                expect(result.toNumber()).toBe(42);
            });

            it('should handle mixed positive and negative', function() {
                const values = [new MonetaryDecimal(-100), new MonetaryDecimal(200), new MonetaryDecimal(50)];
                const result = MonetaryDecimal.minimum(...values);
                expect(result.toNumber()).toBe(-100);
            });

            it('should reject an empty call rather than report a fabricated amount', function() {
                expect(() => MonetaryDecimal.minimum()).toThrow('MonetaryDecimal.minimum requires at least one value');
            });
        });

        describe('clamp', function() {
            it('should clamp value within range', function() {
                const value = new MonetaryDecimal(150);
                const minimum = new MonetaryDecimal(100);
                const maximum = new MonetaryDecimal(200);
                const result = MonetaryDecimal.clamp(value, minimum, maximum);
                expect(result.toNumber()).toBe(150);
            });

            it('should clamp value to minimum', function() {
                const value = new MonetaryDecimal(50);
                const minimum = new MonetaryDecimal(100);
                const maximum = new MonetaryDecimal(200);
                const result = MonetaryDecimal.clamp(value, minimum, maximum);
                expect(result.toNumber()).toBe(100);
            });

            it('should clamp value to maximum', function() {
                const value = new MonetaryDecimal(250);
                const minimum = new MonetaryDecimal(100);
                const maximum = new MonetaryDecimal(200);
                const result = MonetaryDecimal.clamp(value, minimum, maximum);
                expect(result.toNumber()).toBe(200);
            });

            it('should handle negative ranges', function() {
                const value = new MonetaryDecimal(-150);
                const minimum = new MonetaryDecimal(-200);
                const maximum = new MonetaryDecimal(-100);
                const result = MonetaryDecimal.clamp(value, minimum, maximum);
                expect(result.toNumber()).toBe(-150);
            });

            it('should clamp to negative minimum', function() {
                const value = new MonetaryDecimal(-250);
                const minimum = new MonetaryDecimal(-200);
                const maximum = new MonetaryDecimal(-100);
                const result = MonetaryDecimal.clamp(value, minimum, maximum);
                expect(result.toNumber()).toBe(-200);
            });
        });
    });

    describe('edge cases', function() {
        it('should handle zero operations', function() {
            const zero = new MonetaryDecimal(0);
            const hundred = new MonetaryDecimal(100);

            expect(zero.plus(hundred).toNumber()).toBe(100);
            expect(hundred.plus(zero).toNumber()).toBe(100);
            expect(hundred.minus(zero).toNumber()).toBe(100);
            expect(zero.times(100).toNumber()).toBe(0);
        });

        it('should handle very large numbers', function() {
            const large1 = new MonetaryDecimal(Number.MAX_SAFE_INTEGER);
            const large2 = new MonetaryDecimal(Number.MAX_SAFE_INTEGER);

            expect(large1.equals(large2)).toBeTruthy();
            expect(large1.toString()).toBe(Number.MAX_SAFE_INTEGER.toString());
        });

        it('should maintain immutability', function() {
            const original = new MonetaryDecimal(100);
            const added = original.plus(new MonetaryDecimal(50));

            expect(original.toNumber()).toBe(100); // Original unchanged
            expect(added.toNumber()).toBe(150); // New instance created
        });
    });
});

describe('json serialization', function() {
    /*
     * A regression. Cents are held in a `bigint`, and `JSON.stringify` throws on one, so an
     * instance reaching a json column without `toJSON` took down order creation with
     * "Do not know how to serialize a BigInt". The decimal.js version serialized by accident
     * because its internals were plain numbers.
     */
    it('should serialize to its string form rather than throwing', function() {
        expect(JSON.stringify({ amount: new MonetaryDecimal(12000) })).toBe('{"amount":"12000"}');
    });

    it('should serialize a negative amount', function() {
        expect(JSON.stringify(new MonetaryDecimal(-500))).toBe('"-500"');
    });

    it('should survive a stringify and parse round trip', function() {
        const parsed = parseJsonOrThrow(JSON.stringify(new MonetaryDecimal(12345)), 'serialized amount', isString);
        expect(new MonetaryDecimal(parsed).toString()).toBe('12345');
    });
});

describe('MonetaryDecimalTransformer', function() {
    let transformer: MonetaryDecimalTransformer;

    beforeEach(function() {
        transformer = new MonetaryDecimalTransformer();
    });

    describe('to method (marshal to database)', function() {
        it('should convert MonetaryDecimal to string', function() {
            const monetary = new MonetaryDecimal(12345);
            const result = transformer.to(monetary);

            expect(result).toBe('12345');
            expect(typeof result).toBe('string');
        });

        it('should handle zero values', function() {
            const monetary = new MonetaryDecimal(0);
            const result = transformer.to(monetary);

            expect(result).toBe('0');
        });

        it('should handle negative values', function() {
            const monetary = new MonetaryDecimal(-500);
            const result = transformer.to(monetary);

            expect(result).toBe('-500');
        });

        it('should return null for undefined input', function() {
            const result = transformer.to(undefined);

            expect(result).toBeNull();
        });

        it('should handle large values', function() {
            const monetary = new MonetaryDecimal(999999999);
            const result = transformer.to(monetary);

            expect(result).toBe('999999999');
        });
    });

    describe('from method (unmarshal from database)', function() {
        it('should convert string to MonetaryDecimal', function() {
            const result = transformer.from('12345');

            expect(result).toBeInstanceOf(MonetaryDecimal);
            expect(result?.toNumber()).toBe(12345);
        });

        it('should handle zero strings', function() {
            const result = transformer.from('0');

            expect(result).toBeInstanceOf(MonetaryDecimal);
            expect(result?.toNumber()).toBe(0);
        });

        it('should handle negative value strings', function() {
            const result = transformer.from('-500');

            expect(result).toBeInstanceOf(MonetaryDecimal);
            expect(result?.toNumber()).toBe(-500);
        });

        it('should return null for null input', function() {
            const result = transformer.from(null);

            expect(result).toBeNull();
        });

        it('should return null for undefined input', function() {
            const result = transformer.from(undefined);

            expect(result).toBeNull();
        });

        it('should handle large number strings', function() {
            const result = transformer.from('999999999');

            expect(result).toBeInstanceOf(MonetaryDecimal);
            expect(result?.toNumber()).toBe(999999999);
        });

        it('should read a numeric column a driver hands back as a number', function() {
            expect(transformer.from(12345)?.toNumber()).toBe(12345);
        });

        it('should refuse a raw value that is no kind of amount', function() {
            expect(function() {
                transformer.from({ cents: 12345 });
            }).toThrow('MonetaryDecimalTransformer reads only a number, a numeric string or a bigint');
        });

        it('should throw error for non-integer strings', function() {
            expect(() => transformer.from('123.45')).toThrow('MonetaryDecimal can only accept integer[cent] values');
        });

        it('should throw error for invalid strings', function() {
            expect(() => transformer.from('invalid')).toThrow();
            expect(() => transformer.from('abc123')).toThrow();
            expect(() => transformer.from('')).toThrow();
        });
    });

    describe('what the transformer refuses to write', function() {
        it('should refuse an entity value that is not a MonetaryDecimal, rather than write its text', function() {
            expect(function() {
                transformer.to({ cents: 12345 });
            }).toThrow('MonetaryDecimalTransformer writes only a MonetaryDecimal');
        });
    });

    describe('roundtrip transformation', function() {
        it('should maintain value through roundtrip', function() {
            const originalValue = '12345';
            const monetary = transformer.from(originalValue);
            // Fail loudly on a null so the roundtrip below is testing a real value
            if(!monetary) throw new Error(`from('${originalValue}') returned null`);

            const stringValue = transformer.to(monetary);
            const roundtripMonetary = transformer.from(stringValue);

            expect(stringValue).toBe(originalValue);
            expect(roundtripMonetary?.toNumber()).toBe(12345);
        });

        it('should handle negative values in roundtrip', function() {
            const originalValue = '-500';
            const monetary = transformer.from(originalValue);
            if(!monetary) throw new Error(`from('${originalValue}') returned null`);

            const stringValue = transformer.to(monetary);
            const roundtripMonetary = transformer.from(stringValue);

            expect(stringValue).toBe(originalValue);
            expect(roundtripMonetary?.toNumber()).toBe(-500);
        });

        it('should handle zero in roundtrip', function() {
            const originalValue = '0';
            const monetary = transformer.from(originalValue);
            // An instance is truthy whatever its amount, so this catches a null and not a zero
            if(!monetary) throw new Error(`from('${originalValue}') returned null`);

            const stringValue = transformer.to(monetary);
            const roundtripMonetary = transformer.from(stringValue);

            expect(stringValue).toBe(originalValue);
            expect(roundtripMonetary?.toNumber()).toBe(0);
        });
    });

    describe('type compatibility', function() {
        it('should implement ValueTransformer interface', function() {
            expect(transformer.to).toBeDefined();
            expect(transformer.from).toBeDefined();
            expect(typeof transformer.to).toBe('function');
            expect(typeof transformer.from).toBe('function');
        });

        it('should return correct types', function() {
            const monetary = new MonetaryDecimal(100);
            const toResult = transformer.to(monetary);
            const fromResult = transformer.from('100');

            expect(typeof toResult).toBe('string');
            expect(fromResult).toBeInstanceOf(MonetaryDecimal);
        });

        it('should handle null returns correctly', function() {
            const toResult = transformer.to(undefined);
            const fromResult = transformer.from(null);

            expect(toResult).toBeNull();
            expect(fromResult).toBeNull();
        });
    });
});
