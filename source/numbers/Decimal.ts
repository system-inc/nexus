/*
 * Decimal — arbitrary-precision decimal arithmetic, with no npm dependency.
 *
 * This is a behavioral replacement for the `decimal.js` package as we actually use it. It is not a
 * port of that library's 4,914 lines; it is an independent implementation of the 21 methods our
 * codebase calls, written to be bit-identical to `decimal.js` running on its stock configuration.
 *
 * Why it exists: `TaxRate.rate` holds values like 0.0825 and is multiplied by monetary amounts, and
 * `DecimalTransformer` marshals a Decimal to the database through `toString()`. That makes the
 * string form a persistence contract, not a display detail, so existing rows must parse and
 * reproduce byte-identically. An arbitrary-precision type is the only way to get that; binary
 * floating point cannot represent 0.0825 at all.
 *
 * Representation: a sign, an unsigned BigInt coefficient, and a base-10 exponent, where the value
 * is `sign * coefficient * 10^exponent`. `decimal.js` stores a base-1e7 word array instead, which
 * mattered when it was written because JavaScript had no integer type wider than a double. We have
 * BigInt, so the word array buys nothing but code. The two representations denote exactly the same
 * set of values, so matching the observable behavior is a question of matching the rounding and
 * formatting rules, which are reproduced here deliberately rather than inherited.
 *
 * The configuration is fixed at the `decimal.js` defaults because the codebase never calls
 * `Decimal.set` or `Decimal.config`: 20 significant digits of precision, ROUND_HALF_UP, and the
 * exponent thresholds at which `toString` switches to exponential notation. Those constants are
 * exported so a reader can see the contract instead of hunting for magic numbers.
 *
 * Deliberately absent: the transcendental and irrational operations (`sqrt`, `pow`, `ln`, `exp`,
 * the trigonometric and hyperbolic families), base conversion, and `toFraction`. They account for
 * most of the original library's size, none of them are reachable from our code, and money code has
 * no business carrying a Taylor series it never evaluates.
 */

/**
 * Significant digits carried by an arithmetic result, matching the `decimal.js` default.
 *
 * Addition, subtraction, multiplication, and division each compute exactly and then round the
 * result to this many significant digits.
 */
export const DecimalPrecision = 20;

/**
 * Exponent at or below which `toString` emits exponential notation, matching the `decimal.js`
 * `toExpNeg` default. A value whose base-10 exponent is `-7` or lower prints as `1e-7`.
 */
export const DecimalToExponentialNegative = -7;

/**
 * Exponent at or above which `toString` emits exponential notation, matching the `decimal.js`
 * `toExpPos` default. A value whose base-10 exponent is `21` or higher prints as `1e+21`.
 */
export const DecimalToExponentialPositive = 21;

/**
 * Values a Decimal can be constructed from.
 *
 * A `number` is converted through its own `toString()`, so `new Decimal(0.1)` is exactly one tenth
 * rather than the binary double nearest to it. This matches `decimal.js` and is the reason a
 * literal written in source survives the round trip.
 */
export type DecimalValueType = number | string | bigint | Decimal;

/*
 * Rounding modes. Only the two the codebase can reach are defined: ROUND_HALF_UP is the configured
 * default used by every arithmetic result and by `toFixed`, and the directed modes are what `floor`
 * and `ceil` are expressed in terms of. The original library defines nine; the seven we cannot
 * reach are omitted rather than written and left untested.
 */
type DecimalRoundingType = 'HalfUp' | 'Down' | 'Up' | 'Floor' | 'Ceiling';

// Matches the subset of numeric strings `decimal.js` parses with its own decimal parser.
const decimalStringPattern = /^(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;

/**
 * An arbitrary-precision decimal number.
 *
 * Instances are immutable: every operation returns a new Decimal and none mutate the receiver, so a
 * value can be shared without defensive copying.
 *
 * @example
 * const taxRate = new Decimal('0.0825');
 * const total = new Decimal('19.99').times(taxRate).toDecimalPlaces(2).toString(); // '1.65'
 */
export class Decimal {
    /*
     * The magnitude, as an unsigned integer with no trailing zeros. Zero is represented by a
     * coefficient of `0n` paired with an exponent of `0`, so there is exactly one encoding of zero
     * for a given sign and equality never has to consider a second form.
     */
    private readonly coefficient: bigint;

    // The power of ten the coefficient is scaled by. The value is sign * coefficient * 10^exponent.
    private readonly exponent: number;

    // 1 or -1. Carried separately so that negative zero survives, as it does in `decimal.js`.
    private readonly sign: 1 | -1;

    /**
     * Construct a Decimal from a number, string, bigint, or another Decimal.
     *
     * @example
     * new Decimal('0.0825').toString(); // '0.0825'
     * new Decimal(1234).toString(); // '1234'
     * new Decimal('1.23e10').toString(); // '12300000000'
     */
    constructor(value: DecimalValueType) {
        if(value instanceof Decimal) {
            this.coefficient = value.coefficient;
            this.exponent = value.exponent;
            this.sign = value.sign;
            return;
        }

        let text: string;
        if(typeof value === 'bigint') {
            text = value.toString();
        }
        else if(typeof value === 'number') {
            if(!Number.isFinite(value)) {
                throw new Error('[DecimalError] Invalid argument: ' + String(value));
            }
            // Negative zero is preserved here the same way `decimal.js` preserves it.
            if(value === 0) {
                this.coefficient = 0n;
                this.exponent = 0;
                this.sign = 1 / value < 0 ? -1 : 1;
                return;
            }
            text = value.toString();
        }
        else if(typeof value === 'string') {
            text = value;
        }
        else {
            throw new Error('[DecimalError] Invalid argument: ' + String(value));
        }

        let sign: 1 | -1 = 1;
        let body = text;
        if(body.charCodeAt(0) === 45) {
            sign = -1;
            body = body.slice(1);
        }
        else if(body.charCodeAt(0) === 43) {
            body = body.slice(1);
        }

        if(!decimalStringPattern.test(body)) {
            throw new Error('[DecimalError] Invalid argument: ' + text);
        }

        const parsed = Decimal.parseDecimalString(body);
        this.coefficient = parsed.coefficient;
        this.exponent = parsed.exponent;
        this.sign = sign;
    }

    /*
     * Parse a validated unsigned decimal string into a normalized coefficient and exponent.
     * Normalization strips trailing zeros from the coefficient, which is what makes `'1.50'` and
     * `'1.5'` compare and print identically, exactly as `decimal.js` does when it strips trailing
     * zeros in its own parser.
     */
    private static parseDecimalString(body: string): { coefficient: bigint; exponent: number } {
        let digits = body;
        let exponentAdjustment = 0;

        const exponentIndex = digits.search(/e/i);
        if(exponentIndex > -1) {
            exponentAdjustment = Number(digits.slice(exponentIndex + 1));
            digits = digits.slice(0, exponentIndex);
        }

        const pointIndex = digits.indexOf('.');
        if(pointIndex > -1) {
            const fractionLength = digits.length - pointIndex - 1;
            exponentAdjustment -= fractionLength;
            digits = digits.slice(0, pointIndex) + digits.slice(pointIndex + 1);
        }

        let coefficient = BigInt(digits);
        if(coefficient === 0n) {
            return { coefficient: 0n, exponent: 0 };
        }

        let exponent = exponentAdjustment;
        while(coefficient % 10n === 0n) {
            coefficient = coefficient / 10n;
            exponent = exponent + 1;
        }

        return { coefficient, exponent };
    }

    // Build an instance directly from parts, normalizing trailing zeros and the zero encoding.
    private static fromParts(sign: 1 | -1, coefficient: bigint, exponent: number): Decimal {
        const result = Object.create(Decimal.prototype) as {
            coefficient: bigint;
            exponent: number;
            sign: 1 | -1;
        };

        if(coefficient === 0n) {
            result.coefficient = 0n;
            result.exponent = 0;
            result.sign = sign;
            return result as unknown as Decimal;
        }

        let normalizedCoefficient = coefficient;
        let normalizedExponent = exponent;
        while(normalizedCoefficient % 10n === 0n) {
            normalizedCoefficient = normalizedCoefficient / 10n;
            normalizedExponent = normalizedExponent + 1;
        }

        result.coefficient = normalizedCoefficient;
        result.exponent = normalizedExponent;
        result.sign = sign;
        return result as unknown as Decimal;
    }

    // Number of decimal digits in an unsigned BigInt. Zero is treated as having one digit.
    private static countDigits(value: bigint): number {
        if(value === 0n) {
            return 1;
        }
        return value.toString().length;
    }

    /*
     * Round an unsigned coefficient to `significantDigits` digits.
     *
     * `sticky` reports whether any nonzero digit was already discarded before this call, which is
     * how division communicates that its quotient was truncated.
     *
     * It changes nothing under ROUND_HALF_UP, the only mode any caller currently reaches: half up
     * rounds away from zero on a rounding digit of 5 whether or not anything follows it, so the
     * "is there more after the 5" question the flag answers is one HALF_UP never asks. The flag is
     * carried anyway because the directed modes do ask it, and because a future caller that rounds
     * a truncated quotient under HALF_EVEN or ROUND_UP would get a silently wrong answer without
     * it. Mutating it away does not fail the differential suite, which is expected rather than a
     * gap in the suite.
     */
    private static roundCoefficient(
        coefficient: bigint,
        exponent: number,
        significantDigits: number,
        sign: 1 | -1,
        rounding: DecimalRoundingType,
        sticky: boolean,
    ): { coefficient: bigint; exponent: number } {
        if(coefficient === 0n) {
            return { coefficient: 0n, exponent: 0 };
        }

        const digitCount = Decimal.countDigits(coefficient);

        // Rounding to zero or fewer significant digits collapses the value toward or past zero.
        if(significantDigits <= 0) {
            const discardedAll = coefficient !== 0n;
            const roundUp = Decimal.shouldRoundUp(
                // With every digit discarded, the leading digit only counts as the rounding digit
                // when exactly one digit position separates the value from the target.
                significantDigits === 0 ? Number(coefficient.toString()[0]) : 0,
                discardedAll,
                0n,
                sign,
                rounding,
            );
            if(roundUp) {
                // The result is a single 1 at the position just above the discarded digits.
                return { coefficient: 1n, exponent: exponent + digitCount - significantDigits };
            }
            return { coefficient: 0n, exponent: 0 };
        }

        if(digitCount <= significantDigits) {
            // Nothing to discard here, but a caller may still have discarded something earlier.
            if(!sticky) {
                return { coefficient, exponent };
            }
            const roundUp = Decimal.shouldRoundUp(0, true, coefficient, sign, rounding);
            if(roundUp) {
                // The increment lands one digit below the least significant digit we hold, so the
                // value has to be shifted to make room for it.
                return { coefficient: coefficient * 10n + 1n, exponent: exponent - 1 };
            }
            return { coefficient, exponent };
        }

        const discardCount = digitCount - significantDigits;
        const divisor = 10n ** BigInt(discardCount);
        const kept = coefficient / divisor;
        const remainder = coefficient % divisor;

        const roundingDigitDivisor = divisor / 10n;
        const roundingDigit = Number(remainder / roundingDigitDivisor);
        const hasMoreAfterRoundingDigit = remainder % roundingDigitDivisor !== 0n || sticky;

        let resultCoefficient = kept;
        if(Decimal.shouldRoundUp(roundingDigit, hasMoreAfterRoundingDigit, kept, sign, rounding)) {
            resultCoefficient = resultCoefficient + 1n;
        }

        return { coefficient: resultCoefficient, exponent: exponent + discardCount };
    }

    /*
     * Decide whether a rounding operation increments the kept digits, given the first discarded
     * digit and whether anything nonzero follows it.
     */
    private static shouldRoundUp(
        roundingDigit: number,
        hasMoreAfterRoundingDigit: boolean,
        keptCoefficient: bigint,
        sign: 1 | -1,
        rounding: DecimalRoundingType,
    ): boolean {
        const hasDiscarded = roundingDigit !== 0 || hasMoreAfterRoundingDigit;

        switch(rounding) {
            case 'HalfUp': {
                /*
                 * Away from zero when the discarded part is at least one half. A rounding digit of
                 * exactly 5 rounds up whether or not anything follows it, which is what
                 * distinguishes HALF_UP from HALF_EVEN and is the whole reason 1.005 becomes 1.01.
                 */
                return roundingDigit >= 5;
            }
            case 'Down': {
                return false;
            }
            case 'Up': {
                return hasDiscarded;
            }
            case 'Floor': {
                // Toward negative infinity: a negative value grows in magnitude.
                return hasDiscarded && sign < 0;
            }
            case 'Ceiling': {
                // Toward positive infinity: a positive value grows in magnitude.
                return hasDiscarded && sign > 0;
            }
        }

        // Unreachable, but keeps the exhaustiveness obvious to a reader.
        void keptCoefficient;
        return false;
    }

    /*
     * Round to `significantDigits`, then rebuild an instance. Every arithmetic result funnels
     * through here so the precision rule lives in exactly one place.
     */
    private static finalize(
        sign: 1 | -1,
        coefficient: bigint,
        exponent: number,
        significantDigits: number,
        rounding: DecimalRoundingType,
        sticky: boolean,
    ): Decimal {
        const rounded = Decimal.roundCoefficient(coefficient, exponent, significantDigits, sign, rounding, sticky);
        return Decimal.fromParts(sign, rounded.coefficient, rounded.exponent);
    }

    /*
     * Align two values onto a common exponent so their coefficients can be added or compared as
     * plain integers. Exact: alignment only ever scales a coefficient up.
     */
    private static align(
        left: Decimal,
        right: Decimal,
    ): { leftCoefficient: bigint; rightCoefficient: bigint; exponent: number } {
        const exponent = Math.min(left.exponent, right.exponent);
        const leftShift = BigInt(left.exponent - exponent);
        const rightShift = BigInt(right.exponent - exponent);
        return {
            leftCoefficient: left.coefficient * 10n ** leftShift,
            rightCoefficient: right.coefficient * 10n ** rightShift,
            exponent,
        };
    }

    // The signed coefficient, used where the sign needs to participate in integer arithmetic.
    private signedCoefficient(): bigint {
        return this.sign < 0 ? -this.coefficient : this.coefficient;
    }

    /*
     * The base-10 exponent of the leading significant digit, which is what `decimal.js` stores as
     * `e` and what every formatting and rounding decision is expressed against. For 123.45 it is 2.
     */
    private leadingExponent(): number {
        if(this.coefficient === 0n) {
            return 0;
        }
        return this.exponent + Decimal.countDigits(this.coefficient) - 1;
    }

    /**
     * Add another value to this one.
     *
     * @example
     * new Decimal('0.1').plus('0.2').toString(); // '0.3'
     */
    plus(value: DecimalValueType): Decimal {
        const other = value instanceof Decimal ? value : new Decimal(value);
        const aligned = Decimal.align(this, other);
        const leftSigned = this.sign < 0 ? -aligned.leftCoefficient : aligned.leftCoefficient;
        const rightSigned = other.sign < 0 ? -aligned.rightCoefficient : aligned.rightCoefficient;
        const total = leftSigned + rightSigned;

        if(total === 0n) {
            /*
             * A sum that cancels to zero is positive zero unless both addends were negative zero,
             * which is IEEE 754's rule and the one `decimal.js` follows.
             */
            const sign: 1 | -1 = this.sign < 0 && other.sign < 0 ? -1 : 1;
            return Decimal.fromParts(sign, 0n, 0);
        }

        const sign: 1 | -1 = total < 0n ? -1 : 1;
        const magnitude = total < 0n ? -total : total;
        return Decimal.finalize(sign, magnitude, aligned.exponent, DecimalPrecision, 'HalfUp', false);
    }

    /**
     * Subtract another value from this one.
     *
     * @example
     * new Decimal('0.3').minus('0.1').toString(); // '0.2'
     */
    minus(value: DecimalValueType): Decimal {
        const other = value instanceof Decimal ? value : new Decimal(value);
        const negated = Decimal.fromParts(other.sign < 0 ? 1 : -1, other.coefficient, other.exponent);
        return this.plus(negated);
    }

    /**
     * Multiply this value by another.
     *
     * @example
     * new Decimal('19.99').times('0.0825').toString(); // '1.649175'
     */
    times(value: DecimalValueType): Decimal {
        const other = value instanceof Decimal ? value : new Decimal(value);
        const sign: 1 | -1 = this.sign === other.sign ? 1 : -1;
        const coefficient = this.coefficient * other.coefficient;

        if(coefficient === 0n) {
            return Decimal.fromParts(sign, 0n, 0);
        }

        return Decimal.finalize(sign, coefficient, this.exponent + other.exponent, DecimalPrecision, 'HalfUp', false);
    }

    /**
     * Divide this value by another, rounded to 20 significant digits.
     *
     * Non-terminating quotients are carried to the configured precision and rounded, so `1/3` is
     * `0.33333333333333333333`.
     *
     * @example
     * new Decimal(1).div(3).toString(); // '0.33333333333333333333'
     */
    div(value: DecimalValueType): Decimal {
        const other = value instanceof Decimal ? value : new Decimal(value);

        if(other.coefficient === 0n) {
            throw new Error('[DecimalError] Division by zero');
        }

        const sign: 1 | -1 = this.sign === other.sign ? 1 : -1;

        if(this.coefficient === 0n) {
            return Decimal.fromParts(sign, 0n, 0);
        }

        /*
         * Long division on integers. The quotient is produced with one guard digit beyond the
         * target precision so the rounding decision has the digit it needs, and the remainder is
         * carried out as a sticky flag so a non-terminating quotient rounds like the exact value
         * rather than like its truncation.
         */
        const numeratorDigits = Decimal.countDigits(this.coefficient);
        const denominatorDigits = Decimal.countDigits(other.coefficient);

        /*
         * Scale the numerator so the quotient has at least `DecimalPrecision + 1` digits. The
         * quotient of two integers has either `numeratorDigits - denominatorDigits + 1` or one
         * fewer digits, so shifting by the shortfall plus one guarantees enough and never wastes
         * more than a digit.
         */
        const targetDigits = DecimalPrecision + 1;
        const shift = Math.max(0, targetDigits - (numeratorDigits - denominatorDigits));
        const scaledNumerator = this.coefficient * 10n ** BigInt(shift);

        const quotient = scaledNumerator / other.coefficient;
        const remainder = scaledNumerator % other.coefficient;

        const exponent = this.exponent - other.exponent - shift;

        return Decimal.finalize(sign, quotient, exponent, DecimalPrecision, 'HalfUp', remainder !== 0n);
    }

    /**
     * Round down to the nearest whole number, toward negative infinity.
     *
     * @example
     * new Decimal('2.7').floor().toString(); // '2'
     * new Decimal('-2.1').floor().toString(); // '-3'
     */
    floor(): Decimal {
        return this.roundToIntegerBoundary('Floor');
    }

    /**
     * Round up to the nearest whole number, toward positive infinity.
     *
     * @example
     * new Decimal('2.1').ceil().toString(); // '3'
     * new Decimal('-2.7').ceil().toString(); // '-2'
     */
    ceil(): Decimal {
        return this.roundToIntegerBoundary('Ceiling');
    }

    /*
     * Shared body of `floor` and `ceil`. Both are a round to `leadingExponent + 1` significant
     * digits, which is precisely the count that leaves the integer part and discards the fraction.
     */
    private roundToIntegerBoundary(rounding: DecimalRoundingType): Decimal {
        if(this.coefficient === 0n) {
            return Decimal.fromParts(this.sign, 0n, 0);
        }
        return Decimal.finalize(
            this.sign,
            this.coefficient,
            this.exponent,
            this.leadingExponent() + 1,
            rounding,
            false,
        );
    }

    /**
     * The absolute value.
     *
     * @example
     * new Decimal('-4.2').abs().toString(); // '4.2'
     */
    abs(): Decimal {
        return Decimal.fromParts(1, this.coefficient, this.exponent);
    }

    /**
     * Whether this value equals another. Ignores sign on zero, so `0` equals `-0`.
     *
     * @example
     * new Decimal('1.50').equals('1.5'); // true
     */
    equals(value: DecimalValueType): boolean {
        return this.comparedTo(value) === 0;
    }

    /**
     * Whether this value is greater than another.
     *
     * @example
     * new Decimal('2').gt('1.999'); // true
     */
    gt(value: DecimalValueType): boolean {
        return this.comparedTo(value) > 0;
    }

    /**
     * Whether this value is less than another.
     *
     * @example
     * new Decimal('1.999').lt('2'); // true
     */
    lt(value: DecimalValueType): boolean {
        return this.comparedTo(value) < 0;
    }

    /**
     * Whether this value is less than or equal to another.
     *
     * @example
     * new Decimal('2').lte('2'); // true
     */
    lte(value: DecimalValueType): boolean {
        return this.comparedTo(value) <= 0;
    }

    /**
     * The remainder of truncated division by another value, taking the sign of the dividend.
     *
     * This matches the `decimal.js` default modulo mode, which is the same rule as JavaScript's
     * `%` operator.
     *
     * @example
     * new Decimal('7.5').mod('2').toString(); // '1.5'
     * new Decimal('-7').mod('2').toString(); // '-1'
     */
    mod(value: DecimalValueType): Decimal {
        const other = value instanceof Decimal ? value : new Decimal(value);

        if(other.coefficient === 0n) {
            throw new Error('[DecimalError] Division by zero');
        }

        if(this.coefficient === 0n) {
            return Decimal.fromParts(this.sign, 0n, 0);
        }

        /*
         * Computed exactly on aligned integers rather than as `x - trunc(x / y) * y`, because the
         * quotient of that intermediate division would be rounded to 20 digits and the error would
         * survive into the remainder. Integer remainder has no such intermediate.
         */
        const aligned = Decimal.align(this, other);
        const remainder = aligned.leftCoefficient % aligned.rightCoefficient;

        /*
         * An exact division leaves positive zero even when the dividend was negative, because
         * `decimal.js` computes the remainder as `x - trunc(x / y) * y` and that subtraction
         * cancels to `+0` rather than carrying the dividend's sign. Only a `-0` dividend produces
         * `-0`, and that case returned above before reaching here.
         */
        if(remainder === 0n) {
            return Decimal.fromParts(1, 0n, 0);
        }

        // Truncated division leaves the remainder with the sign of the dividend.
        return Decimal.finalize(this.sign, remainder, aligned.exponent, DecimalPrecision, 'HalfUp', false);
    }

    /**
     * Whether this value is a whole number.
     *
     * @example
     * new Decimal('4.0').isInteger(); // true
     * new Decimal('4.5').isInteger(); // false
     */
    isInteger(): boolean {
        // The coefficient carries no trailing zeros, so a nonnegative exponent means no fraction.
        return this.coefficient === 0n || this.exponent >= 0;
    }

    /**
     * Convert to a JavaScript number, with the precision loss that implies for large or long values.
     *
     * @example
     * new Decimal('1.65').toNumber(); // 1.65
     */
    toNumber(): number {
        if(this.coefficient === 0n) {
            return this.sign < 0 ? -0 : 0;
        }
        return Number(this.toStringInternal(true));
    }

    /**
     * The canonical string form, which is what the database column stores.
     *
     * Exponential notation is used when the base-10 exponent is at or below -7 or at or above 21,
     * matching the `decimal.js` defaults. Negative zero prints as `'0'`.
     *
     * @example
     * new Decimal('0.0825').toString(); // '0.0825'
     * new Decimal('0.000000001').toString(); // '1e-9'
     */
    toString(): string {
        return this.toStringInternal(false);
    }

    /*
     * Shared body of `toString` and `valueOf`. They differ only on negative zero: `toString`
     * suppresses the sign and `valueOf` keeps it, which is the `decimal.js` distinction.
     */
    private toStringInternal(keepNegativeZero: boolean): string {
        const leading = this.leadingExponent();
        const useExponential = leading <= DecimalToExponentialNegative || leading >= DecimalToExponentialPositive;

        const body = useExponential ? this.toExponentialString() : this.toFixedPointString();

        const isZero = this.coefficient === 0n;
        const showMinus = this.sign < 0 && (keepNegativeZero || !isZero);
        return showMinus ? '-' + body : body;
    }

    // The unsigned fixed-point rendering, with no padding beyond what the value itself carries.
    private toFixedPointString(): string {
        const digits = this.coefficient.toString();

        if(this.coefficient === 0n) {
            return '0';
        }

        if(this.exponent >= 0) {
            return digits + '0'.repeat(this.exponent);
        }

        const fractionLength = -this.exponent;
        if(fractionLength >= digits.length) {
            return '0.' + '0'.repeat(fractionLength - digits.length) + digits;
        }

        const pointIndex = digits.length - fractionLength;
        return digits.slice(0, pointIndex) + '.' + digits.slice(pointIndex);
    }

    // The unsigned exponential rendering, in the `d.ddde+n` shape `decimal.js` produces.
    private toExponentialString(): string {
        const digits = this.coefficient.toString();
        const leading = this.leadingExponent();
        const mantissa = digits.length > 1 ? digits[0] + '.' + digits.slice(1) : digits;
        return mantissa + (leading < 0 ? 'e' : 'e+') + String(leading);
    }

    /**
     * Render with exactly `decimalPlaces` digits after the point, rounded half up.
     *
     * The sign is taken from the value before rounding, so a small negative that rounds to zero
     * still prints as `'-0.00'`, matching both `decimal.js` and JavaScript's own `toFixed`.
     *
     * @example
     * new Decimal('1.005').toFixed(2); // '1.01'
     * new Decimal('1.65').toFixed(2); // '1.65'
     */
    toFixed(decimalPlaces?: number): string {
        if(decimalPlaces === undefined) {
            return this.toString();
        }

        if(!Number.isInteger(decimalPlaces) || decimalPlaces < 0) {
            throw new Error('[DecimalError] Invalid argument: ' + String(decimalPlaces));
        }

        const rounded = this.roundToDecimalPlaces(decimalPlaces);

        let body: string;
        if(rounded.coefficient === 0n) {
            body = decimalPlaces > 0 ? '0.' + '0'.repeat(decimalPlaces) : '0';
        }
        else {
            body = rounded.toFixedPointStringPadded(decimalPlaces);
        }

        // The minus comes from the pre-rounding value, so -0.001 at 2 places is '-0.00'.
        const showMinus = this.sign < 0 && this.coefficient !== 0n;
        return showMinus ? '-' + body : body;
    }

    // Fixed-point rendering padded out to exactly `decimalPlaces` fractional digits.
    private toFixedPointStringPadded(decimalPlaces: number): string {
        const plain = this.toFixedPointString();
        const pointIndex = plain.indexOf('.');

        if(decimalPlaces === 0) {
            return pointIndex === -1 ? plain : plain.slice(0, pointIndex);
        }

        if(pointIndex === -1) {
            return plain + '.' + '0'.repeat(decimalPlaces);
        }

        const existing = plain.length - pointIndex - 1;
        return existing >= decimalPlaces ? plain : plain + '0'.repeat(decimalPlaces - existing);
    }

    /**
     * Round to at most `decimalPlaces` digits after the point, half up.
     *
     * Unlike `toFixed` this returns a Decimal and does not pad, so trailing zeros are absent.
     *
     * @example
     * new Decimal('1.649175').toDecimalPlaces(2).toString(); // '1.65'
     */
    toDecimalPlaces(decimalPlaces?: number): Decimal {
        if(decimalPlaces === undefined) {
            return new Decimal(this);
        }

        if(!Number.isInteger(decimalPlaces) || decimalPlaces < 0) {
            throw new Error('[DecimalError] Invalid argument: ' + String(decimalPlaces));
        }

        return this.roundToDecimalPlaces(decimalPlaces);
    }

    /*
     * Round half up at a fixed number of decimal places. Expressed as a significant-digit round at
     * `decimalPlaces + leadingExponent + 1`, which is the same identity `decimal.js` uses.
     */
    private roundToDecimalPlaces(decimalPlaces: number): Decimal {
        if(this.coefficient === 0n) {
            return Decimal.fromParts(this.sign, 0n, 0);
        }

        // Already shorter than the requested precision, so nothing can change.
        if(this.exponent >= -decimalPlaces) {
            return Decimal.fromParts(this.sign, this.coefficient, this.exponent);
        }

        const significantDigits = decimalPlaces + this.leadingExponent() + 1;
        return Decimal.finalize(this.sign, this.coefficient, this.exponent, significantDigits, 'HalfUp', false);
    }

    /**
     * Compare against another value: `1` if greater, `-1` if less, `0` if equal.
     *
     * @example
     * new Decimal('1.5').comparedTo('2'); // -1
     */
    comparedTo(value: DecimalValueType): number {
        const other = value instanceof Decimal ? value : new Decimal(value);

        const thisIsZero = this.coefficient === 0n;
        const otherIsZero = other.coefficient === 0n;

        // Zero compares equal to zero regardless of either sign.
        if(thisIsZero && otherIsZero) {
            return 0;
        }
        if(thisIsZero) {
            return other.sign < 0 ? 1 : -1;
        }
        if(otherIsZero) {
            return this.sign < 0 ? -1 : 1;
        }

        if(this.sign !== other.sign) {
            return this.sign < 0 ? -1 : 1;
        }

        /*
         * Same sign and both nonzero, so the leading exponents settle it whenever they differ:
         * coefficients carry no leading zeros, so a larger leading exponent is a larger magnitude.
         */
        const thisLeading = this.leadingExponent();
        const otherLeading = other.leadingExponent();
        if(thisLeading !== otherLeading) {
            const magnitudeOrder = thisLeading > otherLeading ? 1 : -1;
            return this.sign < 0 ? -magnitudeOrder : magnitudeOrder;
        }

        const aligned = Decimal.align(this, other);
        if(aligned.leftCoefficient === aligned.rightCoefficient) {
            return 0;
        }
        const magnitudeOrder = aligned.leftCoefficient > aligned.rightCoefficient ? 1 : -1;
        return this.sign < 0 ? -magnitudeOrder : magnitudeOrder;
    }

    /**
     * Clamp into the inclusive range delimited by `minimum` and `maximum`.
     *
     * @example
     * new Decimal('15').clamp('0', '10').toString(); // '10'
     */
    clamp(minimum: DecimalValueType, maximum: DecimalValueType): Decimal {
        const lower = minimum instanceof Decimal ? minimum : new Decimal(minimum);
        const upper = maximum instanceof Decimal ? maximum : new Decimal(maximum);

        if(lower.comparedTo(upper) > 0) {
            throw new Error('[DecimalError] Invalid argument: ' + upper.toString());
        }

        if(this.comparedTo(lower) < 0) {
            return new Decimal(lower);
        }
        if(this.comparedTo(upper) > 0) {
            return new Decimal(upper);
        }
        return new Decimal(this);
    }

    /**
     * The largest of the given values.
     *
     * Ties between `0` and `-0` resolve to the positive zero, matching `decimal.js`.
     *
     * @example
     * Decimal.maximum('1', '7', '3').toString(); // '7'
     */
    static maximum(...values: DecimalValueType[]): Decimal {
        return Decimal.maximumOrMinimum(values, -1);
    }

    /**
     * The smallest of the given values.
     *
     * Ties between `0` and `-0` resolve to the negative zero, matching `decimal.js`.
     *
     * @example
     * Decimal.minimum('1', '7', '3').toString(); // '1'
     */
    static minimum(...values: DecimalValueType[]): Decimal {
        return Decimal.maximumOrMinimum(values, 1);
    }

    /*
     * Shared body of `maximum` and `minimum`. `direction` matches the sign `decimal.js` passes to
     * its own helper: -1 for maximum and 1 for minimum, where the running value is replaced when
     * the comparison equals `direction`. The tie-break on signed zero falls out of the same rule,
     * so with 0 and -0 comparing equal, maximum keeps the positive and minimum keeps the negative.
     */
    private static maximumOrMinimum(values: DecimalValueType[], direction: 1 | -1): Decimal {
        // The first value seeds the comparison and the rest are folded into it,
        // so the walk reads each element once instead of indexing back for it.
        // Checking the seed is also the empty-input guard.
        const [seed, ...rest] = values;
        if(seed === undefined) {
            throw new Error('[DecimalError] Invalid argument: no values');
        }

        let result = seed instanceof Decimal ? seed : new Decimal(seed);

        for(const value of rest) {
            const candidate = value instanceof Decimal ? value : new Decimal(value);
            const order = result.comparedTo(candidate);
            if(order === direction || (order === 0 && result.sign === direction)) {
                result = candidate;
            }
        }

        return new Decimal(result);
    }

    /**
     * The string form, keeping the sign on negative zero. Used when a Decimal is coerced or
     * serialized to JSON.
     *
     * @example
     * JSON.stringify({ rate: new Decimal('0.0825') }); // '{"rate":"0.0825"}'
     */
    valueOf(): string {
        return this.toStringInternal(true);
    }

    /**
     * The JSON form, identical to `valueOf`.
     *
     * @example
     * new Decimal('1.5').toJSON(); // '1.5'
     */
    toJSON(): string {
        return this.toStringInternal(true);
    }
}
