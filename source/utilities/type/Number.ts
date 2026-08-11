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
 * Format a number as currency. Accepts numeric strings too because GraphQL Decimal scalars come over
 * the wire as strings to preserve precision; `Number()` coerces them at the boundary so call sites
 * don't need to convert by hand.
 *
 * Defaults to USD in `en-US` with no fraction digits.
 */
export function formatCurrency(
    amount: number | string,
    options?: {
        currency?: string;
        locale?: string;
        minimumFractionDigits?: number;
        maximumFractionDigits?: number;
    },
): string {
    const numericAmount = typeof amount === 'string' ? Number(amount) : amount;
    return new Intl.NumberFormat(options?.locale || 'en-US', {
        style: 'currency',
        currency: options?.currency || 'USD',
        minimumFractionDigits: options?.minimumFractionDigits ?? 0,
        maximumFractionDigits: options?.maximumFractionDigits ?? 0,
    }).format(numericAmount);
}

/**
 * Convert a currency amount in major units (dollars) to minor units (cents).
 *
 * Payment SDKs price in the smallest currency unit, while our GraphQL `MonetaryDecimal` scalar
 * reads out in dollars as a string. Passing a dollar figure straight into a payment SDK therefore
 * undercharges by 100x, and passing cents where dollars are expected overcharges by 100x, so the
 * conversion is worth naming rather than repeating inline at every call site.
 *
 * Rounds rather than truncates: floating point turns 19.99 * 100 into 1998.9999999999998, which would
 * truncate to 1998 and quietly charge a cent short. Throws on a non-finite amount rather than
 * returning NaN cents.
 */
export function minorCurrencyUnitsFromMajor(amountInMajorUnits: number | string): number {
    const numericAmount = typeof amountInMajorUnits === 'string' ? Number(amountInMajorUnits) : amountInMajorUnits;
    if(!Number.isFinite(numericAmount)) {
        throw new Error(`Cannot convert a non-finite currency amount to minor units: ${amountInMajorUnits}`);
    }
    return Math.round(numericAmount * 100);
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
 * Format large currency values with K/M/B/T abbreviations. Amounts under 1000 fall through to
 * `formatCurrency`. Only USD gets a symbol; any other currency abbreviates without one.
 *
 * @example
 * formatLargeCurrency(1500000) // Returns "$1.5M"
 * formatLargeCurrency(500) // Returns "$500"
 */
export function formatLargeCurrency(
    amount: number,
    options?: {
        decimals?: number;
        currency?: string;
    },
): string {
    const currencySymbol = options?.currency === 'USD' || !options?.currency ? '$' : '';
    if(amount >= 1000) {
        return `${currencySymbol}${formatLargeNumber(amount, options?.decimals ?? 1)}`;
    }
    return formatCurrency(amount, { currency: options?.currency });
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
