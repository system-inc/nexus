/*
 * Money — amounts, the units they are carried in, and how they are displayed.
 *
 * Separate from Number.ts because money is not a JavaScript primitive: `type/` is the
 * shelf for the built-ins (Array, Function, Object, String, Number), while a concept that merely
 * operates on numbers gets its own domain folder, the way time, geo, math, and statistics already
 * do.
 *
 * Money earns one because its hard problem is not formatting, it is the unit. An amount is
 * meaningless without knowing whether it is dollars, cents, or micros, and mixing them up is a
 * silent 100x error rather than a crash. Before this file existed the codebase held two exported
 * functions both named `formatCurrency` whose second parameter meant different things (fraction
 * digits in one, the scale of the input in the other), plus five separate cents-to-dollars
 * conversions. The naming here is the fix: the unit is in the function name, so
 * `moneyFromCents(x)` and `centsFromMoney(x)` cannot be confused at a call site the way two
 * positional arguments can.
 *
 * Names follow the same law as Time.ts: subject first, qualifier second. `moneyCompact`, not
 * `formatCompactMoney`, so every money helper sorts and autocompletes together. The exceptions are
 * the same two Time.ts makes: a parser leads with `parse` because it inverts direction, and
 * conversions read `<target>From<source>` because direction is the whole point.
 *
 * `money` is the canonical unit throughout: a major-unit amount (dollars for USD) as a plain
 * number. Everything converts to money at the boundary and formats from there.
 */

// Dependencies - Nexus
import { formatLargeNumber } from '@nexus/source/numbers/Number';

// ================================================================================================
// Units
// ================================================================================================

/*
 * The scale an amount is carried in on the wire.
 *   - 'Money'  — major units (dollars). Our own canonical form.
 *   - 'Cents'  — minor units, 1/100. The Stripe and Meta convention.
 *   - 'Micros' — 1/1,000,000. The Google Ads and Pinterest convention.
 */
export type MoneyUnitType = 'Money' | 'Cents' | 'Micros';

// Minor units per major unit. Named rather than inlined so the 100 is never a bare literal.
export const CentsPerMoney = 100;

// Micros per major unit, the Google Ads wire scale.
export const MicrosPerMoney = 1_000_000;

/**
 * Convert an amount in any wire unit to canonical money (major units).
 *
 * The single function every external amount comes through, so a wire scale is named exactly once per
 * integration rather than divided inline at each call site.
 */
export function moneyFromUnit(amount: number, unit: MoneyUnitType): number {
    if(unit === 'Cents') {
        return amount / CentsPerMoney;
    }
    if(unit === 'Micros') {
        return amount / MicrosPerMoney;
    }
    return amount;
}

/**
 * Convert canonical money (major units) to minor units (cents), as an integer.
 *
 * Payment SDKs price in the smallest currency unit, while our GraphQL `MonetaryDecimal` scalar
 * reads out in dollars as a string. Passing a dollar figure straight into a payment SDK undercharges
 * by 100x, and passing cents where dollars are expected overcharges by 100x, so the conversion is
 * worth naming rather than repeating inline.
 *
 * Rounds rather than truncates: floating point turns 19.99 * 100 into 1998.9999999999998, which
 * would truncate to 1998 and quietly charge a cent short. Throws on a non-finite amount rather than
 * returning NaN cents, because a NaN reaching a charge call is worse than a loud failure.
 */
export function centsFromMoney(amountInMoney: number | string): number {
    const numericAmount = typeof amountInMoney === 'string' ? Number(amountInMoney) : amountInMoney;
    if(!Number.isFinite(numericAmount)) {
        throw new Error(`Cannot convert a non-finite amount to cents: ${amountInMoney}`);
    }
    return Math.round(numericAmount * CentsPerMoney);
}

/**
 * Convert canonical money (major units) to micros, as an integer.
 *
 * Rounds to absorb floating point dust, so 0.1 + 0.2 does not become 300_000.0000000004. Negative
 * values pass through so callers can model refunds without a special case. Throws on a non-finite
 * amount for the same reason `centsFromMoney` does.
 */
export function microsFromMoney(amountInMoney: number | string): number {
    const numericAmount = typeof amountInMoney === 'string' ? Number(amountInMoney) : amountInMoney;
    if(!Number.isFinite(numericAmount)) {
        throw new Error(`Cannot convert a non-finite amount to micros: ${amountInMoney}`);
    }
    return Math.round(numericAmount * MicrosPerMoney);
}

// Convert minor units (cents) to canonical money. Inverse of `centsFromMoney`.
export function moneyFromCents(cents: number): number {
    return cents / CentsPerMoney;
}

// Convert micros to canonical money. Inverse of `microsFromMoney`.
export function moneyFromMicros(micros: number): number {
    return micros / MicrosPerMoney;
}

// Convert micros directly to cents. Both are minor scales, so this is 1/10,000, not 1/1,000,000.
export function centsFromMicros(micros: number): number {
    return micros / (MicrosPerMoney / CentsPerMoney);
}

// ================================================================================================
// Money Formatting
// ================================================================================================

/*
 * What a formatter renders when handed nothing. A dash rather than "$0.00", because an absent
 * amount and a zero amount are different facts and a table that shows $0.00 for "we have no data"
 * is lying about the data.
 */
export const MoneyAbsentPlaceholder = '-';

// Options every formatter shares.
interface MoneyFormatOptionsInterface {
    // ISO-4217 code. Defaults to USD.
    currency?: string;
    // BCP-47 locale. Defaults to `en-US`.
    locale?: string;
    // The scale the incoming amount is carried in. Defaults to 'Money' (major units).
    unit?: MoneyUnitType;
}

/*
 * Render through Intl, falling back to a plain string when the currency code is unknown to Intl.
 * The fallback matters because a bad currency code from an API should degrade to a readable figure
 * rather than throw inside a display path.
 */
function renderThroughIntl(
    amountInMoney: number,
    options: MoneyFormatOptionsInterface | undefined,
    fractionDigits: { minimum: number; maximum: number },
): string {
    const currency = options?.currency ?? 'USD';
    try {
        return new Intl.NumberFormat(options?.locale ?? 'en-US', {
            style: 'currency',
            currency,
            minimumFractionDigits: fractionDigits.minimum,
            maximumFractionDigits: fractionDigits.maximum,
        }).format(amountInMoney);
    }
    catch(error) {
        // Intl says a currency code or a locale it doesn't know with a RangeError, and its call is all the try holds.
        if(error instanceof RangeError) {
            const sign = amountInMoney < 0 ? '-' : '';
            return `${sign}${currency} ${Math.abs(amountInMoney).toFixed(fractionDigits.maximum)}`;
        }
        throw error;
    }
}

/*
 * Normalize any accepted input to canonical money, or null when there is nothing to render.
 *
 * Strings are accepted because GraphQL Decimal scalars come over the wire as strings to preserve
 * precision, so coercing here keeps every call site from doing it by hand.
 */
function moneyFromInput(amount: number | string | null | undefined, unit: MoneyUnitType | undefined): number | null {
    if(amount === null || amount === undefined || amount === '') {
        return null;
    }
    const numericAmount = typeof amount === 'string' ? Number(amount) : amount;
    if(!Number.isFinite(numericAmount)) {
        return null;
    }
    return moneyFromUnit(numericAmount, unit ?? 'Money');
}

/**
 * Money with cents: `$1,234.56`. The default for anything a person will reconcile against a
 * statement, and the right choice wherever a column of figures sits above a total, since
 * whole-dollar rounding makes rows visibly fail to add up to their own sum.
 */
export function moneyFull(amount: number | string | null | undefined, options?: MoneyFormatOptionsInterface): string {
    const amountInMoney = moneyFromInput(amount, options?.unit);
    if(amountInMoney === null) {
        return MoneyAbsentPlaceholder;
    }
    return renderThroughIntl(amountInMoney, options, { minimum: 2, maximum: 2 });
}

/**
 * Money rounded to whole units: `$1,234`. For headline figures and dense tables where the cents are
 * noise. Rounds rather than truncates, so a column does not drift systematically low.
 */
export function moneyWhole(amount: number | string | null | undefined, options?: MoneyFormatOptionsInterface): string {
    const amountInMoney = moneyFromInput(amount, options?.unit);
    if(amountInMoney === null) {
        return MoneyAbsentPlaceholder;
    }
    return renderThroughIntl(amountInMoney, options, { minimum: 0, maximum: 0 });
}

/**
 * Money abbreviated at scale: `$1.5M`, `$28K`. For the two or three big numbers at the top of a
 * board, where the magnitude is the message and the exact figure is not.
 *
 * Amounts below a thousand fall through to whole-unit rendering. Only USD gets a bare symbol; any
 * other currency abbreviates through the localized form so the code is never silently dropped.
 */
export function moneyCompact(
    amount: number | string | null | undefined,
    options?: MoneyFormatOptionsInterface & { decimals?: number },
): string {
    const amountInMoney = moneyFromInput(amount, options?.unit);
    if(amountInMoney === null) {
        return MoneyAbsentPlaceholder;
    }

    /*
     * Re-enter moneyWhole with the unit stripped: the amount has already been converted to money,
     * so passing the original options through would apply the same divisor a second time and render
     * a hundredth of the real figure.
     */
    const magnitude = Math.abs(amountInMoney);
    if(magnitude < 1000) {
        return moneyWhole(amountInMoney, { ...options, unit: 'Money' });
    }

    /*
     * Thousands render whole and millions-and-up render to one decimal, unless a caller asks for a
     * specific precision. The asymmetry is deliberate and predates this file: "$47K" carries the
     * same information as "$46.9K" at that scale, while "$1M" loses real magnitude against "$1.5M".
     * Matching it keeps the finance CLI's headline figures byte-identical.
     */
    const sign = amountInMoney < 0 ? '-' : '';
    const decimals = options?.decimals ?? (magnitude >= 1_000_000 ? 1 : 0);
    const abbreviated = formatLargeNumber(magnitude, decimals);
    const isUnitedStatesDollars = (options?.currency ?? 'USD') === 'USD';
    if(isUnitedStatesDollars) {
        return `${sign}$${abbreviated}`;
    }
    return `${sign}${options?.currency} ${abbreviated}`;
}

/**
 * Money at an explicit number of fraction digits: `moneyAtPrecision(x, { minimum: 2, maximum: 4 })`.
 *
 * The escape hatch for a figure whose precision is a real decision rather than a house style, such
 * as a per-token rate that is meaningless at two decimals but absurd at six. Prefer the named
 * formatters when one fits, so a call site says what a number is rather than how it is rounded.
 */
export function moneyAtPrecision(
    amount: number | string | null | undefined,
    fractionDigits: { minimum: number; maximum: number },
    options?: MoneyFormatOptionsInterface,
): string {
    const amountInMoney = moneyFromInput(amount, options?.unit);
    if(amountInMoney === null) {
        return MoneyAbsentPlaceholder;
    }
    return renderThroughIntl(amountInMoney, options, fractionDigits);
}

/**
 * Money with as much precision as the amount needs: `$12.34`, `$0.004`, `$0.0034`.
 *
 * For per-unit costs that live below a cent, where every other formatter collapses the number to
 * `$0.00` and destroys the only information the reader wanted. Tiers the decimals rather than
 * fixing them, so ordinary amounts still read as ordinary money.
 */
export function moneyPrecise(
    amount: number | string | null | undefined,
    options?: MoneyFormatOptionsInterface,
): string {
    const amountInMoney = moneyFromInput(amount, options?.unit);
    if(amountInMoney === null) {
        return MoneyAbsentPlaceholder;
    }
    if(amountInMoney === 0) {
        return renderThroughIntl(0, options, { minimum: 0, maximum: 0 });
    }

    const magnitude = Math.abs(amountInMoney);
    const decimals = magnitude < 0.01 ? 4 : magnitude < 1 ? 3 : 2;
    return renderThroughIntl(amountInMoney, options, { minimum: decimals, maximum: decimals });
}

/**
 * Money with no grouping separators: `$1234.56`.
 *
 * For fixed-width terminal output and any surface whose bytes are compared, where a locale-aware
 * thousands separator would change the string. Deliberately does not use Intl, which is the entire
 * reason it exists as its own function rather than an option.
 */
export function moneyBare(amount: number | string | null | undefined, options?: MoneyFormatOptionsInterface): string {
    const amountInMoney = moneyFromInput(amount, options?.unit);
    if(amountInMoney === null) {
        return MoneyAbsentPlaceholder;
    }
    const sign = amountInMoney < 0 ? '-' : '';
    return `${sign}$${Math.abs(amountInMoney).toFixed(2)}`;
}

/**
 * The monthly equivalent of a yearly price, rounded the way the currency actually divides.
 *
 * A zero-decimal currency has no minor unit, so a twelfth of it rounds to a whole number or it
 * names an amount that cannot be charged. Everything else rounds to the minor unit. Dividing by 12
 * and formatting later would show a Korean won price with cents that do not exist.
 *
 * Returns a number rather than a string so a caller can format it with whichever formatter fits the
 * surface, or feed it to an animated counter that needs the value.
 */
export function moneyMonthlyFromYearly(yearlyAmount: number, options?: { zeroDecimal?: boolean }): number {
    if(options?.zeroDecimal) {
        return Math.round(yearlyAmount / 12);
    }
    return Math.round((yearlyAmount / 12) * CentsPerMoney) / CentsPerMoney;
}

// ================================================================================================
// Money Parsing
// ================================================================================================

/**
 * Parse a human-typed amount into canonical money: `10000000`, `$10,000,000`, `10M`, `1.3M`, `340k`.
 *
 * Strict by design. This is where a person's typing enters the system, so it throws on anything it
 * cannot read cleanly rather than guessing a number, because a wrong guess here becomes a wrong
 * figure in a ledger that nobody re-checks.
 */
export function parseMoney(input: string): number {
    const cleaned = input.trim().replace(/[$,\s]/g, '');
    // A failed match gives an empty array, so both groups come back undefined and the throw below
    // covers a bad input and a pattern edit that makes a group optional
    const [, magnitudeText, suffixText] = /^(-?\d+(?:\.\d+)?)([kKmMbB]?)$/.exec(cleaned) ?? [];
    if(magnitudeText === undefined || suffixText === undefined) {
        throw new Error(`Cannot parse amount '${input}'. Use e.g. 10000000, $10,000,000, 10M, 1.3M, or 340k.`);
    }

    const magnitude = parseFloat(magnitudeText);
    const suffix = suffixText.toLowerCase();
    const multiplier = suffix === 'k' ? 1_000 : suffix === 'm' ? 1_000_000 : suffix === 'b' ? 1_000_000_000 : 1;
    return magnitude * multiplier;
}
