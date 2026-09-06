/*
 * The monetary decimal is a decimal that is always in cents. (e.g. 1.23 dollar will be stored as 123)
 *
 * The value itself is always an integer, so it is held as a native `BigInt` rather than a
 * `decimal.js` `Decimal`. That keeps the class dependency free, which is what lets it move to
 * Nexus, and it makes the arithmetic exact rather than merely precise.
 *
 * The subtlety is that `times` and `div` accept fractional operands (a tax rate, a quantity, a
 * percentage), and a fractional operand is where a naive implementation quietly loses a cent. Two
 * rules carry all of it:
 *
 *   1. A JavaScript number is read through its shortest decimal representation, the one
 *      `String(value)` produces, rather than through its exact binary expansion. This is also what
 *      `decimal.js` did, which is why `new Decimal(0.1)` printed `0.1` and not
 *      `0.1000000000000000055511151231257827`. It matters: reading the binary expansion instead
 *      would make `100 * 0.333` land a cent low.
 *   2. The arithmetic is then exact, carried in an integer numerator and denominator, so no
 *      floating point error can enter between the operand and the result. The only value ever
 *      discarded is the fractional part that `times` and `div` are documented to floor away.
 *
 * This is exact where `decimal.js` was not. `decimal.js` rounded every arithmetic result to 20
 * significant digits, so it floored `(1000 * 1e18 - 1) / 1e18` to `1000` rather than to the correct
 * `999`. `BigInt` has no such limit, and the quirk sat thirteen orders of magnitude above any value
 * this system holds, so it was dropped rather than reproduced. Nothing else about the old behavior
 * changed, including the `toString` output format, which is a persistence contract.
 */

/*
 * Anything that renders itself as a decimal string. A `decimal.js` `Decimal` satisfies this
 * structurally, which is what lets a caller keep passing one without this file importing the
 * package. The string it produces is the value that gets read, so a `Decimal` is ingested through
 * the same path as a literal string and lands on the same result it always did.
 */
export interface DecimalStringConvertibleInterface {
    toString: () => string;
}

export namespace MonetaryDecimal {
    export type Type = number | string | DecimalStringConvertibleInterface | MonetaryDecimal;
}

/*
 * An exact decimal value, held as `mantissa * 10^exponent` with `mantissa` a `BigInt`. This is the
 * common form every fractional operand is converted into so the arithmetic can stay in integers.
 */
interface ExactDecimalInterface {
    mantissa: bigint;
    exponent: number;
}

/*
 * Matches an optionally signed decimal number with an optional exponent, which is exactly the
 * grammar `String(number)` can emit and the grammar `decimal.js` accepts for a finite value.
 */
const decimalPattern = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/;

/**
 * Read a number or a numeric string into an exact `mantissa * 10^exponent` pair.
 *
 * A number goes through `String(value)` first, so the value parsed is the shortest decimal
 * representation rather than the exact binary expansion, matching how `decimal.js` ingests a
 * number. Anything else is read through its own `toString`, which is how a `decimal.js` `Decimal`
 * still arrives at the value it always did.
 *
 * @example
 * exactDecimalFromValue(0.1); // { mantissa: 1n, exponent: -1 }
 * exactDecimalFromValue('1.0825'); // { mantissa: 10825n, exponent: -4 }
 * exactDecimalFromValue('1e21'); // { mantissa: 1n, exponent: 21 }
 */
function exactDecimalFromValue(value: number | string | DecimalStringConvertibleInterface): ExactDecimalInterface {
    // Not trimmed: `decimal.js` rejects a whitespace padded string, and a money value arriving
    // with stray whitespace is a bug worth surfacing rather than quietly accepting.
    const text = String(value);

    /*
     * `decimal.js` accepts 'NaN' and 'Infinity' as valid Decimal values and only rejects them one
     * step later, when `MonetaryDecimal` asks whether they are an integer. Both are non finite and
     * so can never be integer cents, so they are rejected here with that same message rather than
     * as a parse failure, which keeps the error a caller sees unchanged.
     */
    if(/^[+-]?(?:Infinity|NaN)$/.test(text)) {
        throw new Error('MonetaryDecimal can only accept integer[cent] values');
    }

    const match = decimalPattern.exec(text);
    // Anything else unparseable is a bad argument, the same way `decimal.js` treats it.
    if(!match || (match[2] === '' && (match[3] === undefined || match[3] === ''))) {
        throw new Error(`[DecimalError] Invalid argument: ${String(value)}`);
    }

    const sign = match[1] === '-' ? -1n : 1n;
    const integerDigits = match[2] ?? '';
    const fractionDigits = match[3] ?? '';
    const explicitExponent = match[4] === undefined ? 0 : Number(match[4]);

    const mantissa = sign * BigInt(`${integerDigits}${fractionDigits}` || '0');
    return { mantissa: mantissa, exponent: explicitExponent - fractionDigits.length };
}

// Ten raised to a non negative integer power, as a `BigInt`.
function bigIntPowerOfTen(power: number): bigint {
    return 10n ** BigInt(power);
}

/**
 * Divide two integers and take the floor of the exact quotient, running toward negative infinity.
 *
 * `BigInt` division truncates toward zero, so a negative quotient with any remainder has to be
 * pushed one further out to become a floor. Everything here is exact: no precision limit and no
 * intermediate rounding, so the only value that is ever discarded is the fractional part the floor
 * is defined to discard.
 *
 * @example
 * flooredIntegerFromRatio(100n * 333n, 1000n); // 33n, from 33.3
 * flooredIntegerFromRatio(-100n, 3n); // -34n, floor is toward negative infinity
 */
function flooredIntegerFromRatio(numerator: bigint, denominator: bigint): bigint {
    if(denominator === 0n) {
        // `decimal.js` returned Infinity here and the `MonetaryDecimal` constructor then rejected it
        // as non integer, so a divide by zero has always been fatal. It is raised directly instead.
        throw new Error('MonetaryDecimal can only accept integer[cent] values');
    }

    // Normalize the sign onto the numerator, so the remainder test below reads off one value.
    let signedNumerator = numerator;
    let positiveDenominator = denominator;
    if(positiveDenominator < 0n) {
        signedNumerator = -signedNumerator;
        positiveDenominator = -positiveDenominator;
    }

    const truncatedQuotient = signedNumerator / positiveDenominator;
    const remainder = signedNumerator % positiveDenominator;
    // A negative value with a fractional part truncated toward zero, so step one further down.
    return remainder !== 0n && signedNumerator < 0n ? truncatedQuotient - 1n : truncatedQuotient;
}

/**
 * Render a `BigInt` the way `decimal.js` renders an integer `Decimal`.
 *
 * `decimal.js` switches to exponential notation once the exponent reaches its `toExpPos` of 21, so
 * `1e21` prints as `1e+21` while `1e20` prints in full. Every value this codebase actually stores
 * is far below that, but matching it keeps `toString` byte identical for the database round trip.
 *
 * @example
 * decimalStringFromBigInt(12345n); // '12345'
 * decimalStringFromBigInt(-50n); // '-50'
 * decimalStringFromBigInt(10n ** 21n); // '1e+21'
 */
function decimalStringFromBigInt(value: bigint): string {
    if(value === 0n) {
        return '0';
    }

    const isNegative = value < 0n;
    const digits = (isNegative ? -value : value).toString();
    // `decimal.js` normalizes away trailing zeros, so the exponent is measured on the significant
    // digits rather than on the full digit string.
    const significantDigits = digits.replace(/0+$/, '');
    const exponent = digits.length - 1;

    let text: string;
    if(exponent >= 21) {
        const fraction = significantDigits.slice(1);
        text = `${significantDigits.slice(0, 1)}${fraction === '' ? '' : `.${fraction}`}e+${exponent}`;
    }
    else {
        text = digits;
    }
    return isNegative ? `-${text}` : text;
}

export class MonetaryDecimal {
    private readonly cents: bigint;

    constructor(cents: number | string | bigint | DecimalStringConvertibleInterface | MonetaryDecimal) {
        if(cents instanceof MonetaryDecimal) {
            this.cents = cents.cents;
            return;
        }
        // A `BigInt` is an integer by construction, so it needs neither the parse nor the check.
        if(typeof cents === 'bigint') {
            this.cents = cents;
            return;
        }

        const exactDecimal = exactDecimalFromValue(cents);
        if(exactDecimal.exponent >= 0) {
            this.cents = exactDecimal.mantissa * bigIntPowerOfTen(exactDecimal.exponent);
        }
        else {
            const divisor = bigIntPowerOfTen(-exactDecimal.exponent);
            if(exactDecimal.mantissa % divisor !== 0n) {
                throw new Error('MonetaryDecimal can only accept integer[cent] values');
            }
            this.cents = exactDecimal.mantissa / divisor;
        }
    }

    toNumber() {
        return Number(this.cents);
    }

    toString(): string {
        return decimalStringFromBigInt(this.cents);
    }

    equals(value: MonetaryDecimal.Type) {
        if(value instanceof MonetaryDecimal) {
            return this.cents === value.cents;
        }
        const exactDecimal = exactDecimalFromValue(value);
        // Compare on a common scale rather than converting the operand to an integer, so a
        // fractional operand compares unequal instead of throwing.
        if(exactDecimal.exponent >= 0) {
            return this.cents === exactDecimal.mantissa * bigIntPowerOfTen(exactDecimal.exponent);
        }
        const scale = bigIntPowerOfTen(-exactDecimal.exponent);
        return this.cents * scale === exactDecimal.mantissa;
    }

    notEquals(value: MonetaryDecimal.Type) {
        return !this.equals(value);
    }

    // minus and plus would expect integer value
    minus(value: MonetaryDecimal) {
        return MonetaryDecimal.fromCents(this.cents - new MonetaryDecimal(value).cents);
    }

    plus(value: MonetaryDecimal) {
        return MonetaryDecimal.fromCents(this.cents + new MonetaryDecimal(value).cents);
    }

    // times will floor the floating point value (as our accuracy is at most 2 decimal places)
    times(value: MonetaryDecimal.Type) {
        const multiplier =
            value instanceof MonetaryDecimal
                ? ({ mantissa: value.cents, exponent: 0 } satisfies ExactDecimalInterface)
                : exactDecimalFromValue(value);

        // cents * (mantissa * 10^exponent), carried as an exact ratio so no floating point error
        // can enter before the floor is taken.
        const product = this.cents * multiplier.mantissa;
        if(multiplier.exponent >= 0) {
            return MonetaryDecimal.fromCents(product * bigIntPowerOfTen(multiplier.exponent));
        }
        return MonetaryDecimal.fromCents(flooredIntegerFromRatio(product, bigIntPowerOfTen(-multiplier.exponent)));
    }

    /**
     * div will floor the floating point value (as our accuracy is at most 2 decimal places
     * NOTE: this is not meant to be used to convert to dollar value, use toCurrencyValue instead
     */
    div(value: MonetaryDecimal.Type) {
        const divisor =
            value instanceof MonetaryDecimal
                ? ({ mantissa: value.cents, exponent: 0 } satisfies ExactDecimalInterface)
                : exactDecimalFromValue(value);

        // cents / (mantissa * 10^exponent), rearranged so both sides of the ratio stay integers.
        if(divisor.exponent >= 0) {
            return MonetaryDecimal.fromCents(
                flooredIntegerFromRatio(this.cents, divisor.mantissa * bigIntPowerOfTen(divisor.exponent)),
            );
        }
        return MonetaryDecimal.fromCents(
            flooredIntegerFromRatio(this.cents * bigIntPowerOfTen(-divisor.exponent), divisor.mantissa),
        );
    }

    /**
     * Converts the monetary decimal to a currency value (e.g. 123 cents -> 1.23 dollar)
     *
     * The cents are always an integer, so dividing by one hundred lands on at most two decimal
     * places and the result is exact. It is built as a string and parsed once, which is what keeps
     * `1` reading out as `0.01` rather than as floating point dust.
     *
     * @example
     * new MonetaryDecimal(123).toDollarAmount(); // 1.23
     * new MonetaryDecimal(-5).toDollarAmount(); // -0.05
     */
    toDollarAmount(): number {
        const isNegative = this.cents < 0n;
        const magnitude = isNegative ? -this.cents : this.cents;
        const wholeDollars = magnitude / 100n;
        const remainingCents = magnitude % 100n;
        const text = `${wholeDollars.toString()}.${remainingCents.toString().padStart(2, '0')}`;
        return Number(isNegative ? `-${text}` : text);
    }

    static maximum(...values: MonetaryDecimal[]) {
        // The maximum of no values is not zero, it is undefined, so the empty
        // call is rejected rather than answered with a fabricated amount.
        const [first] = values;
        if(!first) {
            throw new Error('MonetaryDecimal.maximum requires at least one value');
        }

        let maximumCents = first.cents;
        for(const value of values) {
            if(value.cents > maximumCents) {
                maximumCents = value.cents;
            }
        }
        return MonetaryDecimal.fromCents(maximumCents);
    }

    static minimum(...values: MonetaryDecimal[]) {
        // As with `maximum`, an empty call has no answer to give.
        const [first] = values;
        if(!first) {
            throw new Error('MonetaryDecimal.minimum requires at least one value');
        }

        let minimumCents = first.cents;
        for(const value of values) {
            if(value.cents < minimumCents) {
                minimumCents = value.cents;
            }
        }
        return MonetaryDecimal.fromCents(minimumCents);
    }

    static clamp(value: MonetaryDecimal, minimum: MonetaryDecimal, maximum: MonetaryDecimal) {
        if(value.cents < minimum.cents) {
            return MonetaryDecimal.fromCents(minimum.cents);
        }
        if(value.cents > maximum.cents) {
            return MonetaryDecimal.fromCents(maximum.cents);
        }
        return MonetaryDecimal.fromCents(value.cents);
    }

    /*
     * Build an instance from cents that are already known to be an integer, skipping the parse and
     * the integer check the public constructor performs. Every arithmetic method produces a
     * `BigInt`, which is an integer by construction, so routing one back through string parsing
     * would be wasted work.
     */
    private static fromCents(cents: bigint): MonetaryDecimal {
        return new MonetaryDecimal(cents);
    }

    /**
     * The value `JSON.stringify` writes for this instance.
     *
     * Without this hook `JSON.stringify` walks the instance's own fields, finds the `bigint` the
     * cents are held in, and throws `Do not know how to serialize a BigInt`. The decimal.js version
     * this replaced stored plain numbers, so it serialized by accident rather than by design and
     * nothing declared the intent.
     *
     * The string form is what the database already holds, so a serialized amount reads the same
     * whether it went through `MonetaryDecimalTransformer` or through a plain stringify.
     *
     * The capitalization is the language's, not ours. `JSON.stringify` looks up a method spelled
     * exactly `toJSON`, so `toJson` would read as a house-style improvement and quietly restore the
     * throw. Four other classes in the tree spell it this way for the same reason.
     *
     * @example
     * JSON.stringify({ amount: new MonetaryDecimal(12000) }) // Returns '{"amount":"12000"}'
     */
    toJSON(): string {
        return this.toString();
    }
}

export class MonetaryDecimalTransformer {
    // Used to marshal MonetaryDecimal when writing to the database. This will guarantee the write in cent
    to(decimal?: MonetaryDecimal): string | null {
        return decimal?.toString() ?? null;
    }
    // Used to unmarshal MonetaryDecimal when reading from the database.
    from(decimal?: string | null): MonetaryDecimal | null {
        return decimal === undefined || decimal === null ? null : new MonetaryDecimal(decimal);
    }
}
