/*
 * ================================================================================================
 * TimeMath — Native date arithmetic replacing date-fns
 *
 * All functions follow immutability: they clone the input Date before mutating, so the
 * caller's original Date is never modified. Composition mirrors date-fns conventions
 * (e.g., subDays delegates to addDays with a negated count).
 * ================================================================================================
 */

// Dependencies - Nexus
import { Clock } from '@nexus/source/time/Clock';

// ================================================================================================
// Constants
// ================================================================================================

const millisecondsInSecond = 1000;
const millisecondsInMinute = 60 * millisecondsInSecond;
const millisecondsInHour = 60 * millisecondsInMinute;

// ================================================================================================
// Internal Helpers
// ================================================================================================

// Creates a new Date from the input without mutating the original.
function cloneDate(date: Date): Date {
    return new Date(date.getTime());
}

// ================================================================================================
// Add
// ================================================================================================

// Adds the specified number of milliseconds to a date.
export function addMilliseconds(date: Date, amount: number): Date {
    return new Date(date.getTime() + amount);
}

// Adds the specified number of minutes to a date.
export function addMinutes(date: Date, amount: number): Date {
    return new Date(date.getTime() + amount * millisecondsInMinute);
}

// Adds the specified number of hours to a date.
export function addHours(date: Date, amount: number): Date {
    return new Date(date.getTime() + amount * millisecondsInHour);
}

/**
 * Adds the specified number of days to a date.
 *
 * Uses setDate rather than millisecond arithmetic to correctly handle DST transitions
 * where a day may be 23 or 25 hours.
 */
export function addDays(date: Date, amount: number): Date {
    const result = cloneDate(date);
    if(amount === 0) return result;
    result.setDate(result.getDate() + amount);
    return result;
}

// Adds the specified number of weeks to a date.
export function addWeeks(date: Date, amount: number): Date {
    return addDays(date, amount * 7);
}

// ================================================================================================
// Subtract
// ================================================================================================

// Subtracts the specified number of milliseconds from a date.
export function subtractMilliseconds(date: Date, amount: number): Date {
    return addMilliseconds(date, -amount);
}

// Subtracts the specified number of minutes from a date.
export function subtractMinutes(date: Date, amount: number): Date {
    return addMinutes(date, -amount);
}

// Subtracts the specified number of hours from a date.
export function subtractHours(date: Date, amount: number): Date {
    return addHours(date, -amount);
}

// Subtracts the specified number of days from a date.
export function subtractDays(date: Date, amount: number): Date {
    return addDays(date, -amount);
}

// Subtracts the specified number of weeks from a date.
export function subtractWeeks(date: Date, amount: number): Date {
    return addWeeks(date, -amount);
}

// ================================================================================================
// Start Of
// ================================================================================================

// Returns the start of the minute for the given date (sets seconds and milliseconds to 0).
export function startOfMinute(date: Date): Date {
    const result = cloneDate(date);
    result.setSeconds(0, 0);
    return result;
}

// Returns the start of the hour for the given date (sets minutes, seconds, and milliseconds to 0).
export function startOfHour(date: Date): Date {
    const result = cloneDate(date);
    result.setMinutes(0, 0, 0);
    return result;
}

// Returns the start of the day for the given date (midnight: 00:00:00.000).
export function startOfDay(date: Date): Date {
    const result = cloneDate(date);
    result.setHours(0, 0, 0, 0);
    return result;
}

/**
 * Returns the start of the week for the given date.
 *
 * @param weekStartsOn - The day the week starts on (0 = Sunday, 1 = Monday, etc.). Defaults to 0 (Sunday).
 */
export function startOfWeek(date: Date, weekStartsOn = 0): Date {
    const result = cloneDate(date);
    const day = result.getDay();
    const difference = (day < weekStartsOn ? 7 : 0) + day - weekStartsOn;
    result.setDate(result.getDate() - difference);
    result.setHours(0, 0, 0, 0);
    return result;
}

// Returns the start of the month for the given date (1st of the month at midnight).
export function startOfMonth(date: Date): Date {
    const result = cloneDate(date);
    result.setDate(1);
    result.setHours(0, 0, 0, 0);
    return result;
}

/**
 * Returns the start of the quarter for the given date.
 *
 * Quarters: Jan-Mar, Apr-Jun, Jul-Sep, Oct-Dec.
 */
export function startOfQuarter(date: Date): Date {
    const result = cloneDate(date);
    const quarterStartMonth = result.getMonth() - (result.getMonth() % 3);
    result.setMonth(quarterStartMonth, 1);
    result.setHours(0, 0, 0, 0);
    return result;
}

// Returns the start of the year for the given date (January 1st at midnight).
export function startOfYear(date: Date): Date {
    const result = cloneDate(date);
    result.setFullYear(result.getFullYear(), 0, 1);
    result.setHours(0, 0, 0, 0);
    return result;
}

// Returns the start of today (midnight of the current day), today as the clock in effect reads it.
export function startOfToday(): Date {
    return startOfDay(Clock.nowAsDate());
}

// ================================================================================================
// End Of
// ================================================================================================

// Returns the end of the minute for the given date (sets seconds to 59 and milliseconds to 999).
export function endOfMinute(date: Date): Date {
    const result = cloneDate(date);
    result.setSeconds(59, 999);
    return result;
}

// Returns the end of the hour for the given date (sets minutes to 59, seconds to 59, ms to 999).
export function endOfHour(date: Date): Date {
    const result = cloneDate(date);
    result.setMinutes(59, 59, 999);
    return result;
}

// Returns the end of the day for the given date (23:59:59.999).
export function endOfDay(date: Date): Date {
    const result = cloneDate(date);
    result.setHours(23, 59, 59, 999);
    return result;
}

/**
 * Returns the end of the week for the given date.
 *
 * @param weekStartsOn - The day the week starts on (0 = Sunday, 1 = Monday, etc.). Defaults to 0 (Sunday).
 */
export function endOfWeek(date: Date, weekStartsOn = 0): Date {
    const result = cloneDate(date);
    const day = result.getDay();
    const difference = (day < weekStartsOn ? -7 : 0) + 6 - (day - weekStartsOn);
    result.setDate(result.getDate() + difference);
    result.setHours(23, 59, 59, 999);
    return result;
}

// Returns the end of the month for the given date (last day of the month at 23:59:59.999).
export function endOfMonth(date: Date): Date {
    const result = cloneDate(date);
    // Setting day 0 of the next month gives the last day of the current month
    result.setFullYear(result.getFullYear(), result.getMonth() + 1, 0);
    result.setHours(23, 59, 59, 999);
    return result;
}

// Returns the end of the quarter for the given date.
export function endOfQuarter(date: Date): Date {
    const result = cloneDate(date);
    const quarterEndMonth = result.getMonth() - (result.getMonth() % 3) + 3;
    // Day 0 of the month after the quarter = last day of the quarter
    result.setMonth(quarterEndMonth, 0);
    result.setHours(23, 59, 59, 999);
    return result;
}

// Returns the end of the year for the given date (December 31st at 23:59:59.999).
export function endOfYear(date: Date): Date {
    const result = cloneDate(date);
    // Day 0 of January next year = December 31st of the current year
    result.setFullYear(result.getFullYear() + 1, 0, 0);
    result.setHours(23, 59, 59, 999);
    return result;
}

// Returns the end of today (23:59:59.999 of the current day), today as the clock in effect reads it.
export function endOfToday(): Date {
    return endOfDay(Clock.nowAsDate());
}

// ================================================================================================
// Difference
// ================================================================================================

// Returns the number of seconds between two dates (truncated toward zero).
export function differenceInSeconds(laterDate: Date, earlierDate: Date): number {
    return Math.trunc((laterDate.getTime() - earlierDate.getTime()) / millisecondsInSecond);
}

// Returns the number of minutes between two dates (truncated toward zero).
export function differenceInMinutes(laterDate: Date, earlierDate: Date): number {
    return Math.trunc((laterDate.getTime() - earlierDate.getTime()) / millisecondsInMinute);
}

// Returns the number of hours between two dates (truncated toward zero).
export function differenceInHours(laterDate: Date, earlierDate: Date): number {
    return Math.trunc((laterDate.getTime() - earlierDate.getTime()) / millisecondsInHour);
}

/**
 * Returns the number of calendar days between two dates.
 *
 * Uses local timezone midnight comparison to correctly handle DST transitions.
 */
export function differenceInDays(laterDate: Date, earlierDate: Date): number {
    // Compare local midnights to avoid DST issues
    const laterMidnight = startOfDay(laterDate);
    const earlierMidnight = startOfDay(earlierDate);

    // Get UTC timestamps and adjust for timezone offset differences (DST may cause different offsets)
    const laterTimestamp = laterMidnight.getTime() - laterMidnight.getTimezoneOffset() * millisecondsInMinute;
    const earlierTimestamp = earlierMidnight.getTime() - earlierMidnight.getTimezoneOffset() * millisecondsInMinute;

    return Math.round((laterTimestamp - earlierTimestamp) / (millisecondsInHour * 24));
}

// Returns the number of full weeks between two dates (truncated toward zero).
export function differenceInWeeks(laterDate: Date, earlierDate: Date): number {
    return Math.trunc(differenceInDays(laterDate, earlierDate) / 7);
}

/**
 * Returns the number of full months between two dates.
 *
 * Accounts for month lengths: Feb 1 to Mar 1 = 1 month, Jan 31 to Feb 28 = 0 months
 * (because Feb 28 + 1 month > Mar 28 which is past Mar 1... the logic accounts for
 * whether a full month has elapsed).
 */
export function differenceInMonths(laterDate: Date, earlierDate: Date): number {
    const yearDifference = laterDate.getFullYear() - earlierDate.getFullYear();
    const monthDifference = laterDate.getMonth() - earlierDate.getMonth();
    const dayDifference = laterDate.getDate() - earlierDate.getDate();

    let totalMonths = yearDifference * 12 + monthDifference;

    // If the day of the later date hasn't reached the day of the earlier date,
    // we haven't completed a full month yet
    if(dayDifference < 0) {
        totalMonths--;
    }

    return totalMonths;
}

// Returns the number of full quarters between two dates (truncated toward zero).
export function differenceInQuarters(laterDate: Date, earlierDate: Date): number {
    return Math.trunc(differenceInMonths(laterDate, earlierDate) / 3);
}

// Returns the number of full years between two dates.
export function differenceInYears(laterDate: Date, earlierDate: Date): number {
    return Math.trunc(differenceInMonths(laterDate, earlierDate) / 12);
}

// ================================================================================================
// Comparison
// ================================================================================================

// Returns true if both dates fall on the same calendar day (same year, month, and day).
export function isSameDay(dateLeft: Date, dateRight: Date): boolean {
    return startOfDay(dateLeft).getTime() === startOfDay(dateRight).getTime();
}

// ================================================================================================
// Week Utilities
// ================================================================================================

/**
 * Returns the ISO week number (1-53) for the given date.
 *
 * Uses the ISO 8601 week-numbering convention: weeks start on Monday, and the first
 * week of the year is the one that contains January 4th.
 */
export function getWeek(date: Date): number {
    // ISO weeks start on Monday (weekStartsOn = 1)
    const weekStart = startOfWeek(date, 1);

    /*
     * The ISO week year is the year containing the week's Thursday, which is not always the
     * calendar year of the date being asked about. The week beginning Monday 29 December 2025
     * has its Thursday on 1 January 2026, so every day in it, including the December ones,
     * belongs to week 1 of 2026.
     *
     * Reading the year off the input date instead gets those days wrong: it looks up the
     * January 4th of the wrong year and reports the last week of the outgoing year, 53, for a
     * week that is really the first of the incoming one.
     */
    const thursdayOfWeek = new Date(weekStart.getTime());
    thursdayOfWeek.setDate(thursdayOfWeek.getDate() + 3);
    const year = thursdayOfWeek.getFullYear();

    // January 4th is always in week 1 of the ISO year
    const january4th = new Date(year, 0, 4);
    const startOfWeek1 = startOfWeek(january4th, 1);

    const diffInDays = Math.round((weekStart.getTime() - startOfWeek1.getTime()) / (millisecondsInHour * 24));
    return Math.floor(diffInDays / 7) + 1;
}

// ================================================================================================
// Month Utilities
// ================================================================================================

// Returns the last day of the month for the given date (28, 29, 30, or 31).
export function getLastDayOfMonth(date: Date): number {
    // Day 0 of the next month = last day of the current month
    return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}

/**
 * Adds the specified number of months to a date.
 *
 * Handles month overflow: adding 1 month to Jan 31 yields Feb 28 (or 29 in a leap year)
 * rather than overflowing into March.
 */
export function addMonths(date: Date, amount: number): Date {
    const result = cloneDate(date);
    if(amount === 0) return result;

    const dayOfMonth = result.getDate();

    // Set to the first of the month to avoid overflow during setMonth
    result.setDate(1);
    result.setMonth(result.getMonth() + amount);

    // Determine the last day of the target month
    const lastDayOfTargetMonth = getLastDayOfMonth(result);

    // Clamp to the last day of the target month if the original day exceeds it
    result.setDate(Math.min(dayOfMonth, lastDayOfTargetMonth));

    return result;
}

// Adds the specified number of quarters (3-month periods) to a date.
export function addQuarters(date: Date, amount: number): Date {
    return addMonths(date, amount * 3);
}

/**
 * Adds the specified number of years to a date.
 *
 * Delegates to addMonths to correctly handle Feb 29 in leap years — adding 1 year
 * to Feb 29 yields Feb 28.
 */
export function addYears(date: Date, amount: number): Date {
    return addMonths(date, amount * 12);
}

// Subtracts the specified number of months from a date.
export function subtractMonths(date: Date, amount: number): Date {
    return addMonths(date, -amount);
}

// Subtracts the specified number of quarters from a date.
export function subtractQuarters(date: Date, amount: number): Date {
    return addQuarters(date, -amount);
}

// Subtracts the specified number of years from a date.
export function subtractYears(date: Date, amount: number): Date {
    return addYears(date, -amount);
}

// Returns true if the given date is the last day of its month.
export function isLastDayOfMonth(date: Date): boolean {
    return date.getDate() === getLastDayOfMonth(date);
}
