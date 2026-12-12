/*
 * Calendar arithmetic in `UTC`: adding days and months, the end of a day and a month, the time of day, and whole days
 * between two moments, each answering the same on every machine whatever its zone.
 *
 * TimeMath.ts does the same arithmetic on the machine's local calendar, with getDate and setHours, which is right for a
 * person's own day and wrong for a date that must not move with the machine: a billing date computed in a Node test
 * under America/Denver would land a day off from the one a Worker, which runs in `UTC`, computes. Every function here
 * reads and writes only the `UTC` fields of a Date, so the answer is the Worker's answer everywhere.
 *
 * Each function returns a new Date and leaves its input alone. Each refuses an invalid Date and an amount that isn't
 * a whole number, by throwing, since both are a caller's defect: setUTCDate would quietly drop the half of 1.5 days and
 * carry an invalid Date through as one, and on a money path a quiet wrong date is worse than a loud one.
 *
 * The file imports nothing, so it loads in a Worker, a page and Node alike. TimeUnits.ts holds the same day length,
 * but it loads Clock, which reaches Node's `async_hooks`.
 */

// ================================================================================================
// Constants
// ================================================================================================

// A `UTC` day is always this long: `UTC` has no daylight saving time, and a Date counts no leap seconds.
const millisecondsInDay = 24 * 60 * 60 * 1000;

// ================================================================================================
// Types
// ================================================================================================

/*
 * What adding months does when the month it lands in is too short for the day, as January 31 plus one month:
 * - 'UseLastDay' lands on the month's last day, February 28, or 29 in a leap year, as TimeMath.addMonths does.
 * - 'RollOver' carries the extra days into the next month, March 3, or March 2 in a leap year, as setUTCMonth does.
 */
export type UtcMissingDayType = 'UseLastDay' | 'RollOver';

export interface AddUtcMonthsOptionsInterface {
    // Absent is 'UseLastDay', so a monthly date never skips the month it was meant for.
    readonly whenDayIsMissing?: UtcMissingDayType;
}

// ================================================================================================
// Internal Helpers
// ================================================================================================

// Throws when date holds no moment, naming the function the caller asked.
function assertValidDate(functionName: string, date: Date): void {
    if(Number.isNaN(date.getTime())) {
        throw new RangeError(`${functionName} takes a valid Date, and was handed an invalid one`);
    }
}

// Throws when amount isn't a whole number, naming the function the caller asked.
function assertWholeAmount(functionName: string, amount: number): void {
    if(!Number.isSafeInteger(amount)) {
        throw new RangeError(`${functionName} takes a whole number amount, and was handed ${String(amount)}`);
    }
}

// Throws when value isn't a whole number from 0 to maximum, naming the function and the part of the time it is.
function assertTimePart(functionName: string, partName: string, value: number, maximum: number): void {
    if(!Number.isInteger(value) || value < 0 || value > maximum) {
        throw new RangeError(
            `${functionName} takes ${partName} as a whole number from 0 to ${String(maximum)}, and was handed ${String(
                value,
            )}`,
        );
    }
}

// The last day of the `UTC` month date falls in, from an already checked Date.
function lastDayOfUtcMonthOf(date: Date): number {
    // Day 0 of the next month is the last day of this one. setUTCFullYear takes the year as it is, where Date.UTC
    // would read a year below 100 as one in the 1900s.
    const lastDay = new Date(0);
    lastDay.setUTCFullYear(date.getUTCFullYear(), date.getUTCMonth() + 1, 0);
    return lastDay.getUTCDate();
}

// ================================================================================================
// Days
// ================================================================================================

/**
 * Adds amount days to date on the `UTC` calendar, keeping the time of day. A day past a month's end carries into the
 * next month, and past December 31 into the next year.
 *
 * It answers exactly what `date.setUTCDate(date.getUTCDate() + amount)` does to a copy of date.
 */
export function addUtcDays(date: Date, amount: number): Date {
    assertValidDate('addUtcDays', date);
    assertWholeAmount('addUtcDays', amount);
    const result = new Date(date.getTime());
    result.setUTCDate(result.getUTCDate() + amount);
    return result;
}

// Subtracts amount days from date on the `UTC` calendar, keeping the time of day.
export function subtractUtcDays(date: Date, amount: number): Date {
    assertWholeAmount('subtractUtcDays', amount);
    return addUtcDays(date, -amount);
}

/**
 * The moment on date's `UTC` day at the time of day given, the parts left out read as zero, so
 * `atUtcTimeOfDay(date, 13)` is 13:00:00.000 `UTC` that day. The day stays the one date falls on.
 *
 * It answers exactly what `date.setUTCHours(hours, minutes, seconds, milliseconds)` does to a copy of date, for the
 * parts in range. A part out of range is a caller's defect and throws, where setUTCHours would move to another day.
 */
export function atUtcTimeOfDay(date: Date, hours: number, minutes = 0, seconds = 0, milliseconds = 0): Date {
    assertValidDate('atUtcTimeOfDay', date);
    assertTimePart('atUtcTimeOfDay', 'hours', hours, 23);
    assertTimePart('atUtcTimeOfDay', 'minutes', minutes, 59);
    assertTimePart('atUtcTimeOfDay', 'seconds', seconds, 59);
    assertTimePart('atUtcTimeOfDay', 'milliseconds', milliseconds, 999);
    const result = new Date(date.getTime());
    result.setUTCHours(hours, minutes, seconds, milliseconds);
    return result;
}

// The first millisecond of the `UTC` day date falls in, 00:00:00.000.
export function startOfUtcDay(date: Date): Date {
    return atUtcTimeOfDay(date, 0);
}

// The last millisecond of the `UTC` day date falls in, 23:59:59.999.
export function endOfUtcDay(date: Date): Date {
    return atUtcTimeOfDay(date, 23, 59, 59, 999);
}

/**
 * The number of `UTC` calendar days from earlierDate's day to laterDate's, whatever the time of day either holds:
 * 23:59 on one day to 00:01 on the next is 1, and 00:01 to 23:59 on the same day is 0. Negative when laterDate falls
 * on an earlier day.
 */
export function differenceInUtcDays(laterDate: Date, earlierDate: Date): number {
    // Both starts are whole multiples of a day from the epoch, so the division is exact and needs no rounding.
    return (startOfUtcDay(laterDate).getTime() - startOfUtcDay(earlierDate).getTime()) / millisecondsInDay;
}

// Whether both moments fall on the same `UTC` calendar day.
export function isSameUtcDay(dateLeft: Date, dateRight: Date): boolean {
    return differenceInUtcDays(dateLeft, dateRight) === 0;
}

// ================================================================================================
// Months
// ================================================================================================

// The last day of the `UTC` month date falls in: 28, 29, 30 or 31.
export function getLastDayOfUtcMonth(date: Date): number {
    assertValidDate('getLastDayOfUtcMonth', date);
    return lastDayOfUtcMonthOf(date);
}

// The last millisecond of the `UTC` month date falls in, its last day at 23:59:59.999.
export function endOfUtcMonth(date: Date): Date {
    assertValidDate('endOfUtcMonth', date);
    const result = new Date(date.getTime());
    result.setUTCDate(lastDayOfUtcMonthOf(date));
    result.setUTCHours(23, 59, 59, 999);
    return result;
}

/**
 * Adds amount months to date on the `UTC` calendar, keeping the day of the month and the time of day. When the month
 * it lands in is too short for the day, options.whenDayIsMissing decides (see UtcMissingDayType): 'UseLastDay', the
 * default, gives January 31 plus one month as February 28; 'RollOver' gives March 3.
 *
 * With 'RollOver' it answers exactly what `date.setUTCMonth(date.getUTCMonth() + amount)` does to a copy of date.
 *
 * 'UseLastDay' is the default because a monthly date that rolls over skips a month: billing on the 31st, January's
 * next date would fall in March and February would never be billed. Add from the first date each time rather than
 * from the last answer, since the last day sticks: January 31 plus one month is February 28, and February 28 plus one
 * month is March 28, where January 31 plus two months is March 31.
 */
export function addUtcMonths(date: Date, amount: number, options?: AddUtcMonthsOptionsInterface): Date {
    assertValidDate('addUtcMonths', date);
    assertWholeAmount('addUtcMonths', amount);
    const result = new Date(date.getTime());
    if(options?.whenDayIsMissing === 'RollOver') {
        result.setUTCMonth(result.getUTCMonth() + amount);
        return result;
    }

    // Move from the first of the month so setUTCMonth can't roll over, then put back the day, or the month's last.
    const dayOfMonth = result.getUTCDate();
    result.setUTCDate(1);
    result.setUTCMonth(result.getUTCMonth() + amount);
    result.setUTCDate(Math.min(dayOfMonth, lastDayOfUtcMonthOf(result)));
    return result;
}

// Subtracts amount months from date on the `UTC` calendar, as addUtcMonths adds them.
export function subtractUtcMonths(date: Date, amount: number, options?: AddUtcMonthsOptionsInterface): Date {
    assertWholeAmount('subtractUtcMonths', amount);
    return addUtcMonths(date, -amount, options);
}

/**
 * Adds amount years to date on the `UTC` calendar, as twelve months each. February 29 plus a year is February 28 by
 * default, and March 1 with 'RollOver', which is exactly what `date.setUTCFullYear(date.getUTCFullYear() + amount)`
 * does to a copy of date.
 */
export function addUtcYears(date: Date, amount: number, options?: AddUtcMonthsOptionsInterface): Date {
    assertWholeAmount('addUtcYears', amount);
    return addUtcMonths(date, amount * 12, options);
}

// Subtracts amount years from date on the `UTC` calendar, as addUtcYears adds them.
export function subtractUtcYears(date: Date, amount: number, options?: AddUtcMonthsOptionsInterface): Date {
    assertWholeAmount('subtractUtcYears', amount);
    return addUtcYears(date, -amount, options);
}
