/*
 * FixedPoint - an integer count of a smallest unit, written as a decimal of the whole unit and read
 * back, exactly: wei as ether, cents as dollars, satoshis as bitcoin.
 *
 * Decimal (beside this file) is the wrong tool for it. It rounds every arithmetic result to 20
 * significant digits and prints small values in exponential notation, and an amount of 10.000000000000000001
 * ether is 21 significant digits of wei that must survive to the last one. Here the value is a BigInt
 * of the smallest unit and only the decimal point moves, so nothing is ever rounded: formatting is
 * exact, and parsing refuses a digit past the unit's precision rather than rounding it away.
 */

// A plain decimal: an optional minus sign, digits, and optionally a point and more digits.
const fixedPointPattern = /^(-?)(\d+)(?:\.(\d+))?$/;

function checkedDecimals(decimals: number): number {
    if(!Number.isInteger(decimals) || decimals < 0) {
        throw new RangeError(`Decimals must be a whole number of at least zero, got ${decimals}.`);
    }
    return decimals;
}

/*
 * The decimal form of value smallest units at this many decimals: 1500000000000000000n at 18 is "1.5".
 * Trailing zeros after the point are dropped, and so is the point when nothing follows it.
 */
export function fixedPointToString(value: bigint, decimals: number): string {
    checkedDecimals(decimals);
    const sign = value < 0n ? '-' : '';
    const digits = (value < 0n ? -value : value).toString().padStart(decimals + 1, '0');
    const whole = digits.slice(0, digits.length - decimals);
    const fraction = digits.slice(digits.length - decimals).replace(/0+$/, '');
    return `${sign}${whole}${fraction === '' ? '' : `.${fraction}`}`;
}

/*
 * The smallest units a decimal string names at this many decimals: "1.5" at 18 is 1500000000000000000n.
 * Throws for anything but a plain decimal, and for a fraction with more digits than the unit holds,
 * since keeping it would mean rounding.
 */
export function fixedPointFromString(text: string, decimals: number): bigint {
    checkedDecimals(decimals);
    const match = fixedPointPattern.exec(text);
    if(match === null) {
        throw new RangeError(`"${text}" isn't a plain decimal number.`);
    }
    const [, sign = '', whole = '', fraction = ''] = match;
    if(fraction.replace(/0+$/, '').length > decimals) {
        throw new RangeError(
            `"${text}" has more than ${decimals} digits after the point, so it can't be held exactly.`,
        );
    }
    const value = BigInt(`${whole}${fraction.padEnd(decimals, '0').slice(0, decimals)}`);
    return sign === '-' ? -value : value;
}
