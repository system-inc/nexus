// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { formatCurrency } from '@nexus/source/money/Currency';
import { Test } from '@nexus/source/testing/Test';

Test.group('FormatCurrency', function() {
    Test.group('formatCurrency', function() {
        Test.group('default behavior (en-US locale)', function() {
            Test.case('formats whole numbers without decimals', function() {
                Assert.equal(formatCurrency(1000), '$1,000');
                Assert.equal(formatCurrency(2500), '$2,500');
                Assert.equal(formatCurrency(0), '$0');
                Assert.equal(formatCurrency(42), '$42');
            });

            Test.case('formats decimal numbers with 2 decimal places', function() {
                Assert.equal(formatCurrency(1000.5), '$1,000.50');
                Assert.equal(formatCurrency(2500.25), '$2,500.25');
                Assert.equal(formatCurrency(0.99), '$0.99');
                Assert.equal(formatCurrency(42.01), '$42.01');
            });

            Test.case('handles large numbers with proper thousands separators', function() {
                Assert.equal(formatCurrency(1000000), '$1,000,000');
                Assert.equal(formatCurrency(1234567.89), '$1,234,567.89');
                Assert.equal(formatCurrency(999999999), '$999,999,999');
            });

            Test.case('handles small decimal amounts', function() {
                Assert.equal(formatCurrency(0.01), '$0.01');
                Assert.equal(formatCurrency(0.1), '$0.10');
                Assert.equal(formatCurrency(0.001), '$0.00'); // rounds to 2 decimal places
            });

            Test.case('handles negative amounts', function() {
                Assert.equal(formatCurrency(-1000), '-$1,000');
                Assert.equal(formatCurrency(-2500.5), '-$2,500.50');
                Assert.equal(formatCurrency(-0.99), '-$0.99');
            });

            Test.case('rounds to 2 decimal places when needed', function() {
                Assert.equal(formatCurrency(1000.999), '$1,001.00');
                Assert.equal(formatCurrency(2500.001), '$2,500.00');
                Assert.equal(formatCurrency(42.126), '$42.13');
                Assert.equal(formatCurrency(42.124), '$42.12');
            });
        });

        Test.group('with custom minimumDecimals option', function() {
            Test.case('forces decimal places when minimumDecimals is specified', function() {
                Assert.equal(formatCurrency(1000, { minimumDecimals: 2 }), '$1,000.00');
                Assert.equal(formatCurrency(2500, { minimumDecimals: 2 }), '$2,500.00');
                Assert.equal(formatCurrency(0, { minimumDecimals: 2 }), '$0.00');
            });

            Test.case('respects minimumDecimals even for whole numbers', function() {
                Assert.equal(formatCurrency(42, { minimumDecimals: 0 }), '$42');
                Assert.equal(formatCurrency(42, { minimumDecimals: 1 }), '$42.0');
                Assert.equal(formatCurrency(42, { minimumDecimals: 2 }), '$42.00');
            });

            Test.case('still shows decimals for decimal numbers regardless of minimumDecimals', function() {
                Assert.equal(formatCurrency(42.5, { minimumDecimals: 0 }), '$42.5');
                Assert.equal(formatCurrency(42.25, { minimumDecimals: 1 }), '$42.25');
            });
        });

        Test.group('with different locales', function() {
            Test.case('formats with German locale', function() {
                Assert.equal(formatCurrency(1234.56, { locale: 'de-DE' }), '1.234,56\u00A0$');
            });

            Test.case('formats with French locale', function() {
                Assert.equal(formatCurrency(1234.56, { locale: 'fr-FR' }), '1\u202F234,56\u00A0$US');
            });

            Test.case('formats with Japanese locale', function() {
                Assert.equal(formatCurrency(1234, { locale: 'ja-JP' }), '$1,234');
            });

            Test.case('handles custom locale with minimumDecimals', function() {
                Assert.equal(formatCurrency(1000, { locale: 'de-DE', minimumDecimals: 2 }), '1.000,00\u00A0$');
            });
        });

        Test.group('edge cases', function() {
            Test.case('handles very small numbers', function() {
                Assert.equal(formatCurrency(0.001), '$0.00');
                Assert.equal(formatCurrency(0.004), '$0.00');
                Assert.equal(formatCurrency(0.005), '$0.01');
                Assert.equal(formatCurrency(0.009), '$0.01');
            });

            Test.case('handles very large numbers', function() {
                Assert.contains(formatCurrency(Number.MAX_SAFE_INTEGER), '$');
                Assert.equal(formatCurrency(1e12), '$1,000,000,000,000');
            });

            Test.case('handles floating point precision issues', function() {
                Assert.equal(formatCurrency(0.1 + 0.2), '$0.30'); // 0.1 + 0.2 = 0.30000000000000004
                Assert.equal(formatCurrency(1.005), '$1.01'); // Rounding behavior
            });

            Test.case('handles zero with different options', function() {
                Assert.equal(formatCurrency(0), '$0');
                Assert.equal(formatCurrency(0, { minimumDecimals: 0 }), '$0');
                Assert.equal(formatCurrency(0, { minimumDecimals: 2 }), '$0.00');
                Assert.equal(formatCurrency(0, { locale: 'de-DE' }), '0\u00A0$');
            });

            Test.case('handles negative zero', function() {
                Assert.equal(formatCurrency(-0), '-$0');
            });
        });

        Test.group('parameter validation', function() {
            Test.case('handles NaN gracefully', function() {
                const result = formatCurrency(NaN);
                Assert.equal(typeof result, 'string');
                Assert.contains(result, 'NaN');
            });

            Test.case('handles Infinity gracefully', function() {
                const resultPositive = formatCurrency(Infinity);
                const resultNegative = formatCurrency(-Infinity);
                Assert.equal(typeof resultPositive, 'string');
                Assert.equal(typeof resultNegative, 'string');
                Assert.contains(resultPositive, '∞');
                Assert.contains(resultNegative, '∞');
            });

            Test.case('handles undefined options', function() {
                Assert.equal(formatCurrency(1000, undefined), '$1,000');
                Assert.equal(formatCurrency(1000.5, undefined), '$1,000.50');
            });

            Test.case('handles empty options object', function() {
                Assert.equal(formatCurrency(1000, {}), '$1,000');
                Assert.equal(formatCurrency(1000.5, {}), '$1,000.50');
            });
        });

        Test.group('consistency tests', function() {
            Test.case('produces consistent results for same input', function() {
                const amount = 1234.56;
                const options = { locale: 'en-US', minimumDecimals: 2 };
                const result1 = formatCurrency(amount, options);
                const result2 = formatCurrency(amount, options);
                Assert.equal(result1, result2);
            });

            Test.case('handles various decimal patterns consistently', function() {
                Assert.equal(formatCurrency(1.0), '$1');
                Assert.equal(formatCurrency(1.0), '$1');
                Assert.equal(formatCurrency(1.1), '$1.10');
                Assert.equal(formatCurrency(1.01), '$1.01');
            });
        });
    });
});
