// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { MonetaryDecimal } from '@nexus/source/money/MonetaryDecimal';
import { MonetaryDecimalTransformer } from '@nexus/source/money/MonetaryDecimalTransformer';
import { Decimal } from '@nexus/source/numbers/Decimal';
import { decodeJsonOrThrow, encodeJson } from '@nexus/source/structured-text/json/Json';
import { Test } from '@nexus/source/testing/Test';
import { isString } from '@nexus/source/validation/Guard';

Test.group('MonetaryDecimal', function() {
    Test.group('constructor', function() {
        Test.case('correctly initializes from various types', function() {
            Assert.equal(new MonetaryDecimal(100).toNumber(), 100);
            Assert.equal(new MonetaryDecimal('200').toNumber(), 200);
            Assert.equal(new MonetaryDecimal(new MonetaryDecimal(300)).toNumber(), 300);
        });

        Test.case('handles zero values', function() {
            Assert.equal(new MonetaryDecimal(0).toNumber(), 0);
            Assert.equal(new MonetaryDecimal('0').toNumber(), 0);
        });

        Test.case('handles negative values', function() {
            Assert.equal(new MonetaryDecimal(-100).toNumber(), -100);
            Assert.equal(new MonetaryDecimal('-150').toNumber(), -150);
        });

        Test.case('handles Decimal input', function() {
            const decimal = new Decimal(500);
            Assert.equal(new MonetaryDecimal(decimal).toNumber(), 500);
        });

        Test.case('handles large integer values', function() {
            const largeValue = 999999999;
            Assert.equal(new MonetaryDecimal(largeValue).toNumber(), largeValue);
        });

        Test.case('throws an error for non-integer values', function() {
            Assert.throws(() => new MonetaryDecimal(123.45), {
                message: /MonetaryDecimal can only accept integer\[cent\] values/u,
            });
            Assert.throws(() => new MonetaryDecimal('123.45'), {
                message: /MonetaryDecimal can only accept integer\[cent\] values/u,
            });
            Assert.throws(() => new MonetaryDecimal(new Decimal(123.45)), {
                message: /MonetaryDecimal can only accept integer\[cent\] values/u,
            });
        });
    });

    Test.group('arithmetic operations', function() {
        Test.case('correctly adds values', function() {
            const base = new MonetaryDecimal(100);
            Assert.equal(base.plus(new MonetaryDecimal(50)).toNumber(), 150);
            Assert.equal(base.plus(new MonetaryDecimal(0)).toNumber(), 100);
            Assert.equal(base.plus(new MonetaryDecimal(-25)).toNumber(), 75);
        });

        Test.case('correctly subtracts values', function() {
            const base = new MonetaryDecimal(100);
            Assert.equal(base.minus(new MonetaryDecimal(30)).toNumber(), 70);
            Assert.equal(base.minus(new MonetaryDecimal(0)).toNumber(), 100);
            Assert.equal(base.minus(new MonetaryDecimal(150)).toNumber(), -50);
        });

        Test.case('correctly multiplies values', function() {
            const base = new MonetaryDecimal(100);
            Assert.equal(base.times(2).toNumber(), 200);
            Assert.equal(base.times(0.333).toNumber(), 33); // Should floor the result
            Assert.equal(base.times(0).toNumber(), 0);
            Assert.equal(base.times(-1).toNumber(), -100);
        });

        Test.case('correctly divides values', function() {
            const base = new MonetaryDecimal(100);
            Assert.equal(base.div(2).toNumber(), 50);
            Assert.equal(base.div(3).toNumber(), 33); // Should floor the result
            Assert.equal(base.div(-2).toNumber(), -50);
        });

        Test.case('floors multiplication results', function() {
            const base = new MonetaryDecimal(100);
            Assert.equal(base.times(1.99).toNumber(), 199); // 199.0 floored
            Assert.equal(base.times(1.01).toNumber(), 101); // 101.0 floored
        });

        Test.case('floors division results', function() {
            const base = new MonetaryDecimal(100);
            Assert.equal(base.div(3).toNumber(), 33); // 33.33... floored to 33
            Assert.equal(base.div(7).toNumber(), 14); // 14.28... floored to 14
        });
    });

    Test.group('comparison methods', function() {
        Test.case('compares values correctly with equals', function() {
            const value1 = new MonetaryDecimal(100);
            const value2 = new MonetaryDecimal(100);
            const value3 = new MonetaryDecimal(200);
            Assert.true(Boolean(value1.equals(value2)));
            Assert.false(Boolean(value1.equals(value3)));
        });

        Test.case('compares with different types', function() {
            const monetary = new MonetaryDecimal(100);
            Assert.true(Boolean(monetary.equals(100)));
            Assert.true(Boolean(monetary.equals(new Decimal(100))));
            Assert.true(Boolean(monetary.equals(new MonetaryDecimal(100))));
        });

        Test.case('handles notEquals correctly', function() {
            const value1 = new MonetaryDecimal(100);
            const value2 = new MonetaryDecimal(100);
            const value3 = new MonetaryDecimal(200);
            Assert.false(Boolean(value1.notEquals(value2)));
            Assert.true(Boolean(value1.notEquals(value3)));
        });

        Test.case('handles zero and negative comparisons', function() {
            const zero = new MonetaryDecimal(0);
            const positive = new MonetaryDecimal(100);
            const negative = new MonetaryDecimal(-100);

            Assert.true(Boolean(zero.equals(0)));
            Assert.true(Boolean(positive.notEquals(negative)));
            Assert.true(Boolean(negative.equals(-100)));
        });
    });

    Test.group('toString method', function() {
        Test.case('converts to string correctly', function() {
            Assert.equal(new MonetaryDecimal(100).toString(), '100');
            Assert.equal(new MonetaryDecimal(0).toString(), '0');
            Assert.equal(new MonetaryDecimal(-50).toString(), '-50');
            Assert.equal(new MonetaryDecimal(12345).toString(), '12345');
        });
    });

    Test.group('toDollarAmount method', function() {
        Test.case('handles decimals', function() {
            const base = new MonetaryDecimal(360);
            Assert.equal(base.div(100).toNumber(), 3);
            Assert.equal(base.toDollarAmount(), 3.6);
        });

        Test.case('converts cents to dollar amounts correctly', function() {
            Assert.equal(new MonetaryDecimal(100).toDollarAmount(), 1.0);
            Assert.equal(new MonetaryDecimal(123).toDollarAmount(), 1.23);
            Assert.equal(new MonetaryDecimal(50).toDollarAmount(), 0.5);
            Assert.equal(new MonetaryDecimal(1).toDollarAmount(), 0.01);
            Assert.equal(new MonetaryDecimal(0).toDollarAmount(), 0.0);
        });

        Test.case('handles negative amounts', function() {
            Assert.equal(new MonetaryDecimal(-100).toDollarAmount(), -1.0);
            Assert.equal(new MonetaryDecimal(-123).toDollarAmount(), -1.23);
        });

        Test.case('handles large amounts', function() {
            Assert.equal(new MonetaryDecimal(123456).toDollarAmount(), 1234.56);
            Assert.equal(new MonetaryDecimal(1000000).toDollarAmount(), 10000.0);
        });

        Test.case('rounds to 2 decimal places', function() {
            // Test that it properly formats to 2 decimal places
            Assert.equal(new MonetaryDecimal(100).toDollarAmount(), 1.0);
            Assert.equal(new MonetaryDecimal(105).toDollarAmount(), 1.05);
        });
    });

    Test.group('static methods', function() {
        Test.group('maximum', function() {
            Test.case('returns the maximum value', function() {
                const values = [new MonetaryDecimal(100), new MonetaryDecimal(200), new MonetaryDecimal(50)];
                const result = MonetaryDecimal.maximum(...values);
                Assert.equal(result.toNumber(), 200);
            });

            Test.case('handles negative values', function() {
                const values = [new MonetaryDecimal(-100), new MonetaryDecimal(-200), new MonetaryDecimal(-50)];
                const result = MonetaryDecimal.maximum(...values);
                Assert.equal(result.toNumber(), -50);
            });

            Test.case('handles single value', function() {
                const result = MonetaryDecimal.maximum(new MonetaryDecimal(42));
                Assert.equal(result.toNumber(), 42);
            });

            Test.case('handles mixed positive and negative', function() {
                const values = [new MonetaryDecimal(-100), new MonetaryDecimal(200), new MonetaryDecimal(-50)];
                const result = MonetaryDecimal.maximum(...values);
                Assert.equal(result.toNumber(), 200);
            });

            Test.case('rejects an empty call rather than report a fabricated amount', function() {
                Assert.throws(() => MonetaryDecimal.maximum(), {
                    message: /MonetaryDecimal\.maximum requires at least one value/u,
                });
            });
        });

        Test.group('minimum', function() {
            Test.case('returns the minimum value', function() {
                const values = [new MonetaryDecimal(100), new MonetaryDecimal(200), new MonetaryDecimal(50)];
                const result = MonetaryDecimal.minimum(...values);
                Assert.equal(result.toNumber(), 50);
            });

            Test.case('handles negative values', function() {
                const values = [new MonetaryDecimal(-100), new MonetaryDecimal(-200), new MonetaryDecimal(-50)];
                const result = MonetaryDecimal.minimum(...values);
                Assert.equal(result.toNumber(), -200);
            });

            Test.case('handles single value', function() {
                const result = MonetaryDecimal.minimum(new MonetaryDecimal(42));
                Assert.equal(result.toNumber(), 42);
            });

            Test.case('handles mixed positive and negative', function() {
                const values = [new MonetaryDecimal(-100), new MonetaryDecimal(200), new MonetaryDecimal(50)];
                const result = MonetaryDecimal.minimum(...values);
                Assert.equal(result.toNumber(), -100);
            });

            Test.case('rejects an empty call rather than report a fabricated amount', function() {
                Assert.throws(() => MonetaryDecimal.minimum(), {
                    message: /MonetaryDecimal\.minimum requires at least one value/u,
                });
            });
        });

        Test.group('clamp', function() {
            Test.case('clamps value within range', function() {
                const value = new MonetaryDecimal(150);
                const minimum = new MonetaryDecimal(100);
                const maximum = new MonetaryDecimal(200);
                const result = MonetaryDecimal.clamp(value, minimum, maximum);
                Assert.equal(result.toNumber(), 150);
            });

            Test.case('clamps value to minimum', function() {
                const value = new MonetaryDecimal(50);
                const minimum = new MonetaryDecimal(100);
                const maximum = new MonetaryDecimal(200);
                const result = MonetaryDecimal.clamp(value, minimum, maximum);
                Assert.equal(result.toNumber(), 100);
            });

            Test.case('clamps value to maximum', function() {
                const value = new MonetaryDecimal(250);
                const minimum = new MonetaryDecimal(100);
                const maximum = new MonetaryDecimal(200);
                const result = MonetaryDecimal.clamp(value, minimum, maximum);
                Assert.equal(result.toNumber(), 200);
            });

            Test.case('handles negative ranges', function() {
                const value = new MonetaryDecimal(-150);
                const minimum = new MonetaryDecimal(-200);
                const maximum = new MonetaryDecimal(-100);
                const result = MonetaryDecimal.clamp(value, minimum, maximum);
                Assert.equal(result.toNumber(), -150);
            });

            Test.case('clamps to negative minimum', function() {
                const value = new MonetaryDecimal(-250);
                const minimum = new MonetaryDecimal(-200);
                const maximum = new MonetaryDecimal(-100);
                const result = MonetaryDecimal.clamp(value, minimum, maximum);
                Assert.equal(result.toNumber(), -200);
            });
        });
    });

    Test.group('edge cases', function() {
        Test.case('handles zero operations', function() {
            const zero = new MonetaryDecimal(0);
            const hundred = new MonetaryDecimal(100);

            Assert.equal(zero.plus(hundred).toNumber(), 100);
            Assert.equal(hundred.plus(zero).toNumber(), 100);
            Assert.equal(hundred.minus(zero).toNumber(), 100);
            Assert.equal(zero.times(100).toNumber(), 0);
        });

        Test.case('handles very large numbers', function() {
            const large1 = new MonetaryDecimal(Number.MAX_SAFE_INTEGER);
            const large2 = new MonetaryDecimal(Number.MAX_SAFE_INTEGER);

            Assert.true(Boolean(large1.equals(large2)));
            Assert.equal(large1.toString(), Number.MAX_SAFE_INTEGER.toString());
        });

        Test.case('maintains immutability', function() {
            const original = new MonetaryDecimal(100);
            const added = original.plus(new MonetaryDecimal(50));

            Assert.equal(original.toNumber(), 100); // Original unchanged
            Assert.equal(added.toNumber(), 150); // New instance created
        });
    });
});

Test.group('json serialization', function() {
    /*
     * A regression. Cents are held in a `bigint`, and `JSON.stringify` throws on one, so an
     * instance reaching a json column without `toJSON` took down order creation with
     * "Do not know how to serialize a BigInt". The decimal.js version serialized by accident
     * because its internals were plain numbers.
     */
    Test.case('serializes to its string form rather than throwing', function() {
        Assert.equal(encodeJson({ amount: new MonetaryDecimal(12000) }), '{"amount":"12000"}');
    });

    Test.case('serializes a negative amount', function() {
        Assert.equal(encodeJson(new MonetaryDecimal(-500)), '"-500"');
    });

    Test.case('survives a stringify and parse round trip', function() {
        const parsed = decodeJsonOrThrow(encodeJson(new MonetaryDecimal(12345)), 'serialized amount', isString);
        Assert.equal(new MonetaryDecimal(parsed).toString(), '12345');
    });
});

Test.group('MonetaryDecimalTransformer', function() {
    Test.group('to method (marshal to database)', function() {
        Test.case('converts MonetaryDecimal to string', function() {
            const transformer = new MonetaryDecimalTransformer();

            const monetary = new MonetaryDecimal(12345);
            const result = transformer.to(monetary);

            Assert.equal(result, '12345');
            Assert.equal(typeof result, 'string');
        });

        Test.case('handles zero values', function() {
            const transformer = new MonetaryDecimalTransformer();

            const monetary = new MonetaryDecimal(0);
            const result = transformer.to(monetary);

            Assert.equal(result, '0');
        });

        Test.case('handles negative values', function() {
            const transformer = new MonetaryDecimalTransformer();

            const monetary = new MonetaryDecimal(-500);
            const result = transformer.to(monetary);

            Assert.equal(result, '-500');
        });

        Test.case('returns null for undefined input', function() {
            const transformer = new MonetaryDecimalTransformer();

            const result = transformer.to(undefined);

            Assert.equal(result, null);
        });

        Test.case('handles large values', function() {
            const transformer = new MonetaryDecimalTransformer();

            const monetary = new MonetaryDecimal(999999999);
            const result = transformer.to(monetary);

            Assert.equal(result, '999999999');
        });
    });

    Test.group('from method (unmarshal from database)', function() {
        Test.case('converts string to MonetaryDecimal', function() {
            const transformer = new MonetaryDecimalTransformer();

            const result = transformer.from('12345');

            Assert.instanceOf(result, MonetaryDecimal);
            Assert.equal(result?.toNumber(), 12345);
        });

        Test.case('handles zero strings', function() {
            const transformer = new MonetaryDecimalTransformer();

            const result = transformer.from('0');

            Assert.instanceOf(result, MonetaryDecimal);
            Assert.equal(result?.toNumber(), 0);
        });

        Test.case('handles negative value strings', function() {
            const transformer = new MonetaryDecimalTransformer();

            const result = transformer.from('-500');

            Assert.instanceOf(result, MonetaryDecimal);
            Assert.equal(result?.toNumber(), -500);
        });

        Test.case('returns null for null input', function() {
            const transformer = new MonetaryDecimalTransformer();

            const result = transformer.from(null);

            Assert.equal(result, null);
        });

        Test.case('returns null for undefined input', function() {
            const transformer = new MonetaryDecimalTransformer();

            const result = transformer.from(undefined);

            Assert.equal(result, null);
        });

        Test.case('handles large number strings', function() {
            const transformer = new MonetaryDecimalTransformer();

            const result = transformer.from('999999999');

            Assert.instanceOf(result, MonetaryDecimal);
            Assert.equal(result?.toNumber(), 999999999);
        });

        Test.case('reads a numeric column a driver hands back as a number', function() {
            const transformer = new MonetaryDecimalTransformer();

            Assert.equal(transformer.from(12345)?.toNumber(), 12345);
        });

        Test.case('refuses a raw value that is no kind of amount', function() {
            const transformer = new MonetaryDecimalTransformer();

            Assert.throws(
                function() {
                    transformer.from({ cents: 12345 });
                },
                { message: /MonetaryDecimalTransformer reads only a number, a numeric string or a bigint/u },
            );
        });

        Test.case('throws error for non-integer strings', function() {
            const transformer = new MonetaryDecimalTransformer();

            Assert.throws(() => transformer.from('123.45'), {
                message: /MonetaryDecimal can only accept integer\[cent\] values/u,
            });
        });

        Test.case('throws error for invalid strings', function() {
            const transformer = new MonetaryDecimalTransformer();

            Assert.throws(() => transformer.from('invalid'));
            Assert.throws(() => transformer.from('abc123'));
            Assert.throws(() => transformer.from(''));
        });
    });

    Test.group('what the transformer refuses to write', function() {
        Test.case('refuses an entity value that is not a MonetaryDecimal, rather than write its text', function() {
            const transformer = new MonetaryDecimalTransformer();

            Assert.throws(
                function() {
                    transformer.to({ cents: 12345 });
                },
                { message: /MonetaryDecimalTransformer writes only a MonetaryDecimal/u },
            );
        });
    });

    Test.group('roundtrip transformation', function() {
        Test.case('maintains value through roundtrip', function() {
            const transformer = new MonetaryDecimalTransformer();

            const originalValue = '12345';
            const monetary = transformer.from(originalValue);
            // Fail loudly on a null so the roundtrip below is testing a real value
            if(!monetary) throw new Error(`from('${originalValue}') returned null`);

            const stringValue = transformer.to(monetary);
            const roundtripMonetary = transformer.from(stringValue);

            Assert.equal(stringValue, originalValue);
            Assert.equal(roundtripMonetary?.toNumber(), 12345);
        });

        Test.case('handles negative values in roundtrip', function() {
            const transformer = new MonetaryDecimalTransformer();

            const originalValue = '-500';
            const monetary = transformer.from(originalValue);
            if(!monetary) throw new Error(`from('${originalValue}') returned null`);

            const stringValue = transformer.to(monetary);
            const roundtripMonetary = transformer.from(stringValue);

            Assert.equal(stringValue, originalValue);
            Assert.equal(roundtripMonetary?.toNumber(), -500);
        });

        Test.case('handles zero in roundtrip', function() {
            const transformer = new MonetaryDecimalTransformer();

            const originalValue = '0';
            const monetary = transformer.from(originalValue);
            // An instance is truthy whatever its amount, so this catches a null and not a zero
            if(!monetary) throw new Error(`from('${originalValue}') returned null`);

            const stringValue = transformer.to(monetary);
            const roundtripMonetary = transformer.from(stringValue);

            Assert.equal(stringValue, originalValue);
            Assert.equal(roundtripMonetary?.toNumber(), 0);
        });
    });

    Test.group('type compatibility', function() {
        Test.case('implements ValueTransformer interface', function() {
            const transformer = new MonetaryDecimalTransformer();

            Assert.notEqual(transformer.to, undefined);
            Assert.notEqual(transformer.from, undefined);
            Assert.equal(typeof transformer.to, 'function');
            Assert.equal(typeof transformer.from, 'function');
        });

        Test.case('returns correct types', function() {
            const transformer = new MonetaryDecimalTransformer();

            const monetary = new MonetaryDecimal(100);
            const toResult = transformer.to(monetary);
            const fromResult = transformer.from('100');

            Assert.equal(typeof toResult, 'string');
            Assert.instanceOf(fromResult, MonetaryDecimal);
        });

        Test.case('handles null returns correctly', function() {
            const transformer = new MonetaryDecimalTransformer();

            const toResult = transformer.to(undefined);
            const fromResult = transformer.from(null);

            Assert.equal(toResult, null);
            Assert.equal(fromResult, null);
        });
    });
});
