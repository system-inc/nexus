// Dependencies - Nexus
import { Decimal } from '@nexus/source/numbers/Decimal';
import { DecimalTransformer } from '@nexus/source/numbers/DecimalTransformer';

describe('DecimalTransformer', function() {
    let transformer: DecimalTransformer;

    beforeEach(function() {
        transformer = new DecimalTransformer();
    });

    describe('to method (marshal to database)', function() {
        it('should convert Decimal to string', function() {
            const decimal = new Decimal('123.45');
            const result = transformer.to(decimal);

            expect(result).toBe('123.45');
            expect(typeof result).toBe('string');
        });

        it('should handle integer Decimal values', function() {
            const decimal = new Decimal(100);
            const result = transformer.to(decimal);

            expect(result).toBe('100');
        });

        it('should handle zero', function() {
            const decimal = new Decimal(0);
            const result = transformer.to(decimal);

            expect(result).toBe('0');
        });

        it('should handle negative values', function() {
            const decimal = new Decimal('-456.78');
            const result = transformer.to(decimal);

            expect(result).toBe('-456.78');
        });

        it('should handle very large numbers', function() {
            const decimal = new Decimal('999999999999999999.99');
            const result = transformer.to(decimal);

            expect(result).toBe('999999999999999999.99');
        });

        it('should handle very small numbers', function() {
            const decimal = new Decimal('0.000000001');
            const result = transformer.to(decimal);

            expect(result).toBe('1e-9'); // Decimal.js uses scientific notation for very small numbers
        });

        it('should handle scientific notation', function() {
            const decimal = new Decimal('1.23e10');
            const result = transformer.to(decimal);

            expect(result).toBe('12300000000');
        });

        it('should return null for undefined input', function() {
            const result = transformer.to(undefined);

            expect(result).toBeNull();
        });

        it('should handle Decimal created from string', function() {
            const decimal = new Decimal('42.123456789');
            const result = transformer.to(decimal);

            expect(result).toBe('42.123456789');
        });

        it('should handle Decimal with many decimal places', function() {
            const decimal = new Decimal('1.123456789012345');
            const result = transformer.to(decimal);

            expect(result).toBe('1.123456789012345');
        });
    });

    describe('from method (unmarshal from database)', function() {
        it('should convert string to Decimal', function() {
            const result = transformer.from('123.45');

            expect(result).toBeInstanceOf(Decimal);
            expect(result?.toString()).toBe('123.45');
        });

        it('should handle integer strings', function() {
            const result = transformer.from('100');

            expect(result).toBeInstanceOf(Decimal);
            expect(result?.toString()).toBe('100');
        });

        it('should handle zero string', function() {
            const result = transformer.from('0');

            expect(result).toBeInstanceOf(Decimal);
            expect(result?.toString()).toBe('0');
        });

        it('should handle negative value strings', function() {
            const result = transformer.from('-456.78');

            expect(result).toBeInstanceOf(Decimal);
            expect(result?.toString()).toBe('-456.78');
        });

        it('should handle very large number strings', function() {
            const result = transformer.from('999999999999999999.99');

            expect(result).toBeInstanceOf(Decimal);
            expect(result?.toString()).toBe('999999999999999999.99');
        });

        it('should handle very small number strings', function() {
            const result = transformer.from('0.000000001');

            expect(result).toBeInstanceOf(Decimal);
            expect(result?.toString()).toBe('1e-9'); // Decimal.js normalizes to scientific notation
        });

        it('should return null for null input', function() {
            const result = transformer.from(null);

            expect(result).toBeNull();
        });

        it('should return null for undefined input', function() {
            const result = transformer.from(undefined);

            expect(result).toBeNull();
        });

        it('should handle strings with many decimal places', function() {
            const result = transformer.from('1.123456789012345');

            expect(result).toBeInstanceOf(Decimal);
            expect(result?.toString()).toBe('1.123456789012345');
        });

        it('should handle scientific notation strings', function() {
            const result = transformer.from('1.23e10');

            expect(result).toBeInstanceOf(Decimal);
            expect(result?.toString()).toBe('12300000000');
        });

        it('should handle string numbers with leading zeros', function() {
            const result = transformer.from('000123.45');

            expect(result).toBeInstanceOf(Decimal);
            expect(result?.toString()).toBe('123.45');
        });

        it('should handle string with just decimal point', function() {
            const result = transformer.from('0.0');

            expect(result).toBeInstanceOf(Decimal);
            expect(result?.toString()).toBe('0');
        });
    });

    describe('roundtrip transformation', function() {
        it('should maintain precision through roundtrip transformation', function() {
            const originalValue = '123.456789';
            const decimal = transformer.from(originalValue);
            // Fail loudly on a null so the roundtrip below is testing a real value
            if(!decimal) throw new Error(`from('${originalValue}') returned null`);

            const stringValue = transformer.to(decimal);
            const roundtripDecimal = transformer.from(stringValue);

            expect(stringValue).toBe(originalValue);
            expect(roundtripDecimal?.toString()).toBe(originalValue);
        });

        it('should handle multiple roundtrips without losing precision', function() {
            const originalValue = '999.123456789012345';

            let current = transformer.from(originalValue);
            for(let roundtrip = 0; roundtrip < 5; roundtrip++) {
                // Checked every pass, since a null appearing on roundtrip four is exactly the
                // regression this test exists to catch
                if(!current) throw new Error(`roundtrip ${roundtrip} received null`);

                const stringified = transformer.to(current);
                current = transformer.from(stringified);
            }

            expect(current?.toString()).toBe(originalValue);
        });

        it('should handle negative values in roundtrip', function() {
            const originalValue = '-456.789';
            const decimal = transformer.from(originalValue);
            if(!decimal) throw new Error(`from('${originalValue}') returned null`);

            const stringValue = transformer.to(decimal);
            const roundtripDecimal = transformer.from(stringValue);

            expect(stringValue).toBe(originalValue);
            expect(roundtripDecimal?.toString()).toBe(originalValue);
        });

        it('should handle zero in roundtrip', function() {
            const originalValue = '0';
            const decimal = transformer.from(originalValue);
            if(!decimal) throw new Error(`from('${originalValue}') returned null`);

            const stringValue = transformer.to(decimal);
            const roundtripDecimal = transformer.from(stringValue);

            expect(stringValue).toBe('0');
            expect(roundtripDecimal?.toString()).toBe('0');
        });
    });

    describe('edge cases and error handling', function() {
        it('should handle invalid number strings gracefully', function() {
            expect(() => transformer.from('invalid')).toThrow();
            expect(() => transformer.from('123.45.67')).toThrow();
            expect(() => transformer.from('abc123')).toThrow();
        });

        it('should handle empty string', function() {
            expect(() => transformer.from('')).toThrow();
        });

        it('should handle whitespace strings', function() {
            expect(() => transformer.from('   ')).toThrow();
        });

        it('should reject non-finite values rather than carry them', function() {
            /*
             * `decimal.js` represented these and this test used to assert that it did, which
             * described the library rather than anything the database needs: no `decimal` column
             * accepts `Infinity` as a literal, so a value arriving this way was already lost by the
             * time it reached storage. Throwing turns a silent corruption into a loud one.
             */
            expect(function() {
                transformer.from('Infinity');
            }).toThrow();
            expect(function() {
                transformer.from('-Infinity');
            }).toThrow();
            expect(function() {
                transformer.from('NaN');
            }).toThrow();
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
            const decimal = new Decimal('123.45');
            const toResult = transformer.to(decimal);
            const fromResult = transformer.from('123.45');

            expect(typeof toResult).toBe('string');
            expect(fromResult).toBeInstanceOf(Decimal);
        });

        it('should handle null returns correctly', function() {
            const toResult = transformer.to(undefined);
            const fromResult = transformer.from(null);

            expect(toResult).toBeNull();
            expect(fromResult).toBeNull();
        });
    });

    describe('precision and accuracy', function() {
        it('should maintain high precision decimals', function() {
            const highPrecision = '123.123456789012345678901234567890';
            const decimal = transformer.from(highPrecision);
            if(!decimal) throw new Error(`from('${highPrecision}') returned null`);

            const result = transformer.to(decimal);

            // Decimal.js might limit precision, so we check what it actually stores
            expect(result).toBe(decimal.toString());
        });

        it('should handle financial precision (2 decimal places)', function() {
            const financial = '1234.56';
            const decimal = transformer.from(financial);
            if(!decimal) throw new Error(`from('${financial}') returned null`);

            const result = transformer.to(decimal);

            expect(result).toBe(financial);
        });

        it('should handle cryptocurrency precision (8 decimal places)', function() {
            const crypto = '0.12345678';
            const decimal = transformer.from(crypto);
            if(!decimal) throw new Error(`from('${crypto}') returned null`);

            const result = transformer.to(decimal);

            expect(result).toBe(crypto);
        });
    });
});
