/**
 * Adds thousand separators to a number based on the current locale, accepting numeric strings too.
 * A falsy input, including zero, yields "0".
 *
 * @example
 * addCommas("5000.50") // Returns "5,000.5" in US locale
 * addCommas(undefined) // Returns "0"
 */
export function addCommas(number?: number | string): string {
    if(!number) return '0';
    const value = typeof number === 'string' ? Number(number) : number;

    return value.toLocaleString(); // Handles international separators (e.g., 5,000.00 vs 5.000,00) depending on locale
    // return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); // Leaving this here in case we don't want to use localized numbers for some reason.
}

/**
 * Parses a number string formatted with international separators back to a numeric value, detecting
 * the locale's thousand and decimal separators from a probe number. Throws when the current locale
 * yields no detectable separators.
 *
 * @example
 * // In US locale:
 * parseInternationalNumber("1,234.56") // Returns 1234.56
 * // In German locale:
 * parseInternationalNumber("1.234,56") // Returns 1234.56
 */
export function parseInternationalNumber(internationalString: string): number {
    const probeNumber = 1111.11;

    // Format the probe number to check the grouping separators
    const numberGroupingSeparators = Intl.NumberFormat().format(probeNumber).replace(/\d/g, '');

    // Split the separators into an array
    const separators = numberGroupingSeparators.split('');

    // Remove the first index from the number, swap the second separator for a decimal
    const [firstSeparator, secondSeparator] = separators;
    const decimalSeparator = secondSeparator;

    if(!decimalSeparator || !firstSeparator) {
        throw new Error('Cannot parse number string: No separators found');
    }

    const [integerPart, decimalPart] = internationalString.split(decimalSeparator) as [string, string];

    // Replace all instances of the first separator with an empty string
    const parsedInteger = parseInt(integerPart.replace(new RegExp(firstSeparator, 'g'), ''), 10);
    const parsedDecimal = decimalPart ? parseFloat(decimalPart) : 0;

    return parsedInteger + parsedDecimal;
}

/**
 * Format large numbers with K/M/B/T abbreviations, to one decimal place by default.
 *
 * @example
 * formatLargeNumber(19270912) // Returns "19.3M"
 * formatLargeNumber(500) // Returns "500"
 */
export function formatLargeNumber(value: number, decimals: number = 1): string {
    if(value >= 1000000000000) {
        return `${(value / 1000000000000).toFixed(decimals)}T`;
    }
    if(value >= 1000000000) {
        return `${(value / 1000000000).toFixed(decimals)}B`;
    }
    if(value >= 1000000) {
        return `${(value / 1000000).toFixed(decimals)}M`;
    }
    if(value >= 1000) {
        return `${(value / 1000).toFixed(decimals)}K`;
    }
    // Sub-1000: round to integer so chart axis ticks never show "6.875" etc.
    return Math.round(value).toLocaleString();
}

/**
 * Format a BigInt in scientific notation with Unicode superscript exponents. The mantissa keeps two
 * decimal places, and negative values are not handled.
 *
 * @example
 * scientificNotation(BigInt("185469772467817564095897403392")) // Returns "1.85 × 10²⁹"
 */
export function scientificNotation(value: bigint): string {
    const string = value.toString();
    const exponent = string.length - 1;
    const superscriptDigits: Record<string, string> = {
        '0': '\u2070',
        '1': '\u00B9',
        '2': '\u00B2',
        '3': '\u00B3',
        '4': '\u2074',
        '5': '\u2075',
        '6': '\u2076',
        '7': '\u2077',
        '8': '\u2078',
        '9': '\u2079',
    };
    const superExponent = String(exponent)
        .split('')
        .map(function (digit) {
            return superscriptDigits[digit];
        })
        .join('');
    const mantissa = string[0] + '.' + string.slice(1, 3);
    return `${mantissa} \u00D7 10${superExponent}`;
}
