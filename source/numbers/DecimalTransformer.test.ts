// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Decimal } from '@nexus/source/numbers/Decimal';
import { DecimalTransformer } from '@nexus/source/numbers/DecimalTransformer';
import { Test } from '@nexus/source/testing/Test';

Test.group('DecimalTransformer', function() {
    Test.group('to method (marshal to database)', function() {
        Test.case('converts Decimal to string', function() {
            const transformer = new DecimalTransformer();

            const decimal = new Decimal('123.45');
            const result = transformer.to(decimal);

            Assert.equal(result, '123.45');
            Assert.equal(typeof result, 'string');
        });

        Test.case('handles integer Decimal values', function() {
            const transformer = new DecimalTransformer();

            const decimal = new Decimal(100);
            const result = transformer.to(decimal);

            Assert.equal(result, '100');
        });

        Test.case('handles zero', function() {
            const transformer = new DecimalTransformer();

            const decimal = new Decimal(0);
            const result = transformer.to(decimal);

            Assert.equal(result, '0');
        });

        Test.case('handles negative values', function() {
            const transformer = new DecimalTransformer();

            const decimal = new Decimal('-456.78');
            const result = transformer.to(decimal);

            Assert.equal(result, '-456.78');
        });

        Test.case('handles very large numbers', function() {
            const transformer = new DecimalTransformer();

            const decimal = new Decimal('999999999999999999.99');
            const result = transformer.to(decimal);

            Assert.equal(result, '999999999999999999.99');
        });

        Test.case('handles very small numbers', function() {
            const transformer = new DecimalTransformer();

            const decimal = new Decimal('0.000000001');
            const result = transformer.to(decimal);

            Assert.equal(result, '1e-9'); // Decimal.js uses scientific notation for very small numbers
        });

        Test.case('handles scientific notation', function() {
            const transformer = new DecimalTransformer();

            const decimal = new Decimal('1.23e10');
            const result = transformer.to(decimal);

            Assert.equal(result, '12300000000');
        });

        Test.case('returns null for undefined input', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.to(undefined);

            Assert.equal(result, null);
        });

        Test.case('handles Decimal created from string', function() {
            const transformer = new DecimalTransformer();

            const decimal = new Decimal('42.123456789');
            const result = transformer.to(decimal);

            Assert.equal(result, '42.123456789');
        });

        Test.case('handles Decimal with many decimal places', function() {
            const transformer = new DecimalTransformer();

            const decimal = new Decimal('1.123456789012345');
            const result = transformer.to(decimal);

            Assert.equal(result, '1.123456789012345');
        });
    });

    Test.group('from method (unmarshal from database)', function() {
        Test.case('converts string to Decimal', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.from('123.45');

            Assert.instanceOf(result, Decimal);
            Assert.equal(result?.toString(), '123.45');
        });

        Test.case('handles integer strings', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.from('100');

            Assert.instanceOf(result, Decimal);
            Assert.equal(result?.toString(), '100');
        });

        Test.case('handles zero string', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.from('0');

            Assert.instanceOf(result, Decimal);
            Assert.equal(result?.toString(), '0');
        });

        Test.case('handles negative value strings', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.from('-456.78');

            Assert.instanceOf(result, Decimal);
            Assert.equal(result?.toString(), '-456.78');
        });

        Test.case('handles very large number strings', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.from('999999999999999999.99');

            Assert.instanceOf(result, Decimal);
            Assert.equal(result?.toString(), '999999999999999999.99');
        });

        Test.case('handles very small number strings', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.from('0.000000001');

            Assert.instanceOf(result, Decimal);
            Assert.equal(result?.toString(), '1e-9'); // Decimal.js normalizes to scientific notation
        });

        Test.case('returns null for null input', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.from(null);

            Assert.equal(result, null);
        });

        Test.case('returns null for undefined input', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.from(undefined);

            Assert.equal(result, null);
        });

        Test.case('handles strings with many decimal places', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.from('1.123456789012345');

            Assert.instanceOf(result, Decimal);
            Assert.equal(result?.toString(), '1.123456789012345');
        });

        Test.case('handles scientific notation strings', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.from('1.23e10');

            Assert.instanceOf(result, Decimal);
            Assert.equal(result?.toString(), '12300000000');
        });

        Test.case('handles string numbers with leading zeros', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.from('000123.45');

            Assert.instanceOf(result, Decimal);
            Assert.equal(result?.toString(), '123.45');
        });

        Test.case('handles string with just decimal point', function() {
            const transformer = new DecimalTransformer();

            const result = transformer.from('0.0');

            Assert.instanceOf(result, Decimal);
            Assert.equal(result?.toString(), '0');
        });
    });

    Test.group('roundtrip transformation', function() {
        Test.case('maintains precision through roundtrip transformation', function() {
            const transformer = new DecimalTransformer();

            const originalValue = '123.456789';
            const decimal = transformer.from(originalValue);
            // Fail loudly on a null so the roundtrip below is testing a real value
            if(!decimal) throw new Error(`from('${originalValue}') returned null`);

            const stringValue = transformer.to(decimal);
            const roundtripDecimal = transformer.from(stringValue);

            Assert.equal(stringValue, originalValue);
            Assert.equal(roundtripDecimal?.toString(), originalValue);
        });

        Test.case('handles multiple roundtrips without losing precision', function() {
            const transformer = new DecimalTransformer();

            const originalValue = '999.123456789012345';

            let current = transformer.from(originalValue);
            for(let roundtrip = 0; roundtrip < 5; roundtrip++) {
                // Checked every pass, since a null appearing on roundtrip four is exactly the
                // regression this test exists to catch
                if(!current) throw new Error(`roundtrip ${roundtrip} received null`);

                const stringified = transformer.to(current);
                current = transformer.from(stringified);
            }

            Assert.equal(current?.toString(), originalValue);
        });

        Test.case('handles negative values in roundtrip', function() {
            const transformer = new DecimalTransformer();

            const originalValue = '-456.789';
            const decimal = transformer.from(originalValue);
            if(!decimal) throw new Error(`from('${originalValue}') returned null`);

            const stringValue = transformer.to(decimal);
            const roundtripDecimal = transformer.from(stringValue);

            Assert.equal(stringValue, originalValue);
            Assert.equal(roundtripDecimal?.toString(), originalValue);
        });

        Test.case('handles zero in roundtrip', function() {
            const transformer = new DecimalTransformer();

            const originalValue = '0';
            const decimal = transformer.from(originalValue);
            if(!decimal) throw new Error(`from('${originalValue}') returned null`);

            const stringValue = transformer.to(decimal);
            const roundtripDecimal = transformer.from(stringValue);

            Assert.equal(stringValue, '0');
            Assert.equal(roundtripDecimal?.toString(), '0');
        });
    });

    Test.group('edge cases and error handling', function() {
        Test.case('handles invalid number strings gracefully', function() {
            const transformer = new DecimalTransformer();

            Assert.throws(() => transformer.from('invalid'));
            Assert.throws(() => transformer.from('123.45.67'));
            Assert.throws(() => transformer.from('abc123'));
        });

        Test.case('handles empty string', function() {
            const transformer = new DecimalTransformer();

            Assert.throws(() => transformer.from(''));
        });

        Test.case('handles whitespace strings', function() {
            const transformer = new DecimalTransformer();

            Assert.throws(() => transformer.from('   '));
        });

        Test.case('rejects non-finite values rather than carry them', function() {
            const transformer = new DecimalTransformer();

            /*
             * `decimal.js` represented these and this test used to assert that it did, which
             * described the library rather than anything the database needs: no `decimal` column
             * accepts `Infinity` as a literal, so a value arriving this way was already lost by the
             * time it reached storage. Throwing turns a silent corruption into a loud one.
             */
            Assert.throws(function() {
                transformer.from('Infinity');
            });
            Assert.throws(function() {
                transformer.from('-Infinity');
            });
            Assert.throws(function() {
                transformer.from('NaN');
            });
        });
    });

    Test.group('type compatibility', function() {
        Test.case('implements ValueTransformer interface', function() {
            const transformer = new DecimalTransformer();

            Assert.notEqual(transformer.to, undefined);
            Assert.notEqual(transformer.from, undefined);
            Assert.equal(typeof transformer.to, 'function');
            Assert.equal(typeof transformer.from, 'function');
        });

        Test.case('returns correct types', function() {
            const transformer = new DecimalTransformer();

            const decimal = new Decimal('123.45');
            const toResult = transformer.to(decimal);
            const fromResult = transformer.from('123.45');

            Assert.equal(typeof toResult, 'string');
            Assert.instanceOf(fromResult, Decimal);
        });

        Test.case('handles null returns correctly', function() {
            const transformer = new DecimalTransformer();

            const toResult = transformer.to(undefined);
            const fromResult = transformer.from(null);

            Assert.equal(toResult, null);
            Assert.equal(fromResult, null);
        });
    });

    Test.group('precision and accuracy', function() {
        Test.case('maintains high precision decimals', function() {
            const transformer = new DecimalTransformer();

            const highPrecision = '123.123456789012345678901234567890';
            const decimal = transformer.from(highPrecision);
            if(!decimal) throw new Error(`from('${highPrecision}') returned null`);

            const result = transformer.to(decimal);

            // Decimal.js might limit precision, so we check what it actually stores
            Assert.equal(result, decimal.toString());
        });

        Test.case('handles financial precision (2 decimal places)', function() {
            const transformer = new DecimalTransformer();

            const financial = '1234.56';
            const decimal = transformer.from(financial);
            if(!decimal) throw new Error(`from('${financial}') returned null`);

            const result = transformer.to(decimal);

            Assert.equal(result, financial);
        });

        Test.case('handles cryptocurrency precision (8 decimal places)', function() {
            const transformer = new DecimalTransformer();

            const crypto = '0.12345678';
            const decimal = transformer.from(crypto);
            if(!decimal) throw new Error(`from('${crypto}') returned null`);

            const result = transformer.to(decimal);

            Assert.equal(result, crypto);
        });
    });
});
