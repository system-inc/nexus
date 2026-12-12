/*
 * Date arithmetic on a zone's calendar: the start and end of a minute, hour, day, week, month, quarter and year, a
 * time of day, adding and subtracting days, weeks, months, quarters and years, and counting them between two moments.
 *
 * Every calendar function answers in the zone in effect, TimeZone.current() (time/TimeZone.ts), unless its options name
 * one: `{ timeZone: 'UTC' }`, or any IANA name. The zone in effect is the reader's, a command line's machine, a page's
 * reader, a Worker's `UTC`, or the reader a server's request runs under, so a server computes its reader's day rather
 * than its own. A date that must not move with whoever computes it, a billing date or a storage key, names its zone.
 * Milliseconds, minutes and hours are as long in every zone, so adding them and counting seconds, minutes and hours
 * between two moments take no zone.
 *
 * The arithmetic runs on the zone's wall clock: a moment is read as the wall-clock time it shows in the zone, that is
 * moved, and the moved wall-clock time is read back as a moment. `UTC` has no daylight saving time and skips the
 * reading, with no Intl work at all. Reading a wall-clock time back is where daylight saving time decides, and it
 * resolves as Temporal's 'compatible' does (TimeZone.momentFromWallClock):
 * - A wall time the change skips moves forward past the gap, by as long as it was into it: 02:30 on the March night
 *   Denver springs forward is 03:30 daylight time.
 * - A wall time the change repeats is the earlier of its two moments: 01:30 on the November night Denver falls back is
 *   01:30 daylight time, an hour before 01:30 standard time.
 * The start and end of a minute and of an hour keep the offset the moment had wherever it still holds, as Temporal's
 * round does, so the start of the second 01:00 hour of a night that falls back is that hour's start, not the first's.
 * The end of a day, week, month, quarter or year is the millisecond before the next one starts, so a day of 23 or 25
 * hours ends where it does.
 *
 * Each function returns a new Date and leaves its input alone. A calendar function refuses an invalid Date and an
 * amount that isn't a whole number, by throwing a RangeError, since both are a caller's defect: setUTCDate would
 * quietly drop the half of 1.5 days and carry an invalid Date through as one, and on a money path a quiet wrong date is
 * worse than a loud one.
 */

// Dependencies - Nexus
import { Clock } from '@nexus/source/time/Clock';
import {
    MillisecondsPerDay,
    MillisecondsPerHour,
    MillisecondsPerMinute,
    MillisecondsPerSecond,
} from '@nexus/source/time/TimeUnits';
import { TimeZone } from '@nexus/source/time/TimeZone';

// ================================================================================================
// Types
// ================================================================================================

// Which zone's calendar a calendar function answers in.
export interface TimeMathOptionsInterface {
    // The IANA name of the zone, 'UTC' or 'America/Denver'. Absent is the zone in effect, TimeZone.current().
    readonly timeZone?: string;
}

// Which zone's calendar a week is in, and the day it starts on.
export interface TimeMathWeekOptionsInterface extends TimeMathOptionsInterface {
    // The weekday a week starts on, 0 for Sunday through 6 for Saturday. Absent is 0; an ISO week starts on 1, Monday.
    readonly weekStartsOn?: number;
}

/*
 * What adding months does when the month it lands in is too short for the day, as January 31 plus one month:
 * - 'UseLastDay' lands on the month's last day, February 28, or 29 in a leap year.
 * - 'RollOver' carries the extra days into the next month, March 3, or March 2 in a leap year, as setMonth does.
 */
export type TimeMathMissingDayType = 'UseLastDay' | 'RollOver';

// Which zone's calendar months are added on, and what a month too short for the day does.
export interface TimeMathMonthsOptionsInterface extends TimeMathOptionsInterface {
    // Absent is 'UseLastDay', so a monthly date never skips the month it was meant for.
    readonly whenDayIsMissing?: TimeMathMissingDayType;
}

// A time of day on a wall clock, the parts left out read as zero.
export interface TimeMathTimeOfDayInterface {
    readonly hours: number;
    readonly minutes?: number;
    readonly seconds?: number;
    readonly milliseconds?: number;
}

// ================================================================================================
// Internal Helpers
// ================================================================================================

// The zone options name, or the zone in effect, asked only when options name none.
function zoneOf(options: TimeMathOptionsInterface | undefined): string {
    return options?.timeZone ?? TimeZone.current();
}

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

/*
 * The wall-clock time date shows in timeZone, as a Date whose `UTC` fields are the wall clock's, so the arithmetic is
 * Date's own `UTC` setters and getters, which read no machine's zone.
 */
function wallOf(functionName: string, date: Date, timeZone: string): Date {
    assertValidDate(functionName, date);
    return new Date(date.getTime() + TimeZone.offsetInMinutes(timeZone, date) * MillisecondsPerMinute);
}

// The moment timeZone's clocks show the wall-clock time wall holds, resolved as the header says.
function momentOf(wall: Date, timeZone: string): Date {
    if(timeZone === 'UTC') {
        return new Date(wall.getTime());
    }
    return TimeZone.momentFromWallClock(
        {
            year: wall.getUTCFullYear(),
            month: wall.getUTCMonth() + 1,
            day: wall.getUTCDate(),
            hours: wall.getUTCHours(),
            minutes: wall.getUTCMinutes(),
            seconds: wall.getUTCSeconds(),
            milliseconds: wall.getUTCMilliseconds(),
        },
        timeZone,
    );
}

// Moves a copy of date's wall clock in the zone options name with move, and answers the moment the moved one shows.
function onWallClock(
    functionName: string,
    date: Date,
    options: TimeMathOptionsInterface | undefined,
    move: (wall: Date) => void,
): Date {
    const timeZone = zoneOf(options);
    const wall = wallOf(functionName, date, timeZone);
    move(wall);
    return momentOf(wall, timeZone);
}

// As onWallClock, keeping the offset date had wherever the moved wall clock still shows it, as Temporal's round does.
function onWallClockKeepingOffset(
    functionName: string,
    date: Date,
    options: TimeMathOptionsInterface | undefined,
    move: (wall: Date) => void,
): Date {
    const timeZone = zoneOf(options);
    const wall = wallOf(functionName, date, timeZone);
    const offset = wall.getTime() - date.getTime();
    move(wall);
    const keepingOffset = new Date(wall.getTime() - offset);
    return TimeZone.offsetInMinutes(timeZone, keepingOffset) * MillisecondsPerMinute === offset
        ? keepingOffset
        : momentOf(wall, timeZone);
}

// The millisecond before the moment the wall clock moved by moveToNextStart shows, the end of the span it started.
function endBefore(
    functionName: string,
    date: Date,
    options: TimeMathOptionsInterface | undefined,
    moveToNextStart: (wall: Date) => void,
): Date {
    return new Date(onWallClock(functionName, date, options, moveToNextStart).getTime() - 1);
}

// The last day of the month the wall clock wall shows falls in.
function lastDayOfWallMonth(wall: Date): number {
    // Day 0 of the next month is the last day of this one. setUTCFullYear takes the year as it is, where Date.UTC
    // would read a year below 100 as one in the 1900s.
    const lastDay = new Date(0);
    lastDay.setUTCFullYear(wall.getUTCFullYear(), wall.getUTCMonth() + 1, 0);
    return lastDay.getUTCDate();
}

// Moves wall back to midnight starting its week, a week starting on weekStartsOn, which it checks.
function moveToStartOfWeek(functionName: string, wall: Date, weekStartsOn: number): void {
    if(!Number.isInteger(weekStartsOn) || weekStartsOn < 0 || weekStartsOn > 6) {
        throw new RangeError(
            `${functionName} takes weekStartsOn as a whole number from 0 to 6, and was handed ${String(weekStartsOn)}`,
        );
    }
    wall.setUTCDate(wall.getUTCDate() - ((wall.getUTCDay() - weekStartsOn + 7) % 7));
    wall.setUTCHours(0, 0, 0, 0);
}

// The wall-clock day wall falls on, counted from January 1 1970, so two days' counts differ by the days between. A
// wall clock has no daylight saving time, so every one of its days is MillisecondsPerDay long.
function wallDayNumber(wall: Date): number {
    return Math.floor(wall.getTime() / MillisecondsPerDay);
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
    return new Date(date.getTime() + amount * MillisecondsPerMinute);
}

// Adds the specified number of hours to a date.
export function addHours(date: Date, amount: number): Date {
    return new Date(date.getTime() + amount * MillisecondsPerHour);
}

/**
 * Adds amount days to date on the zone's calendar, keeping the wall-clock time of day, so a day across a daylight
 * saving change is 23 or 25 hours. A day past a month's end carries into the next month, and past December 31 into the
 * next year. No days answers date's own moment, even in an hour the zone repeats.
 *
 * @example
 * addDays(new Date('2025-12-31T13:00:00Z'), 1, { timeZone: 'UTC' }) // 2026-01-01T13:00:00.000Z
 */
export function addDays(date: Date, amount: number, options?: TimeMathOptionsInterface): Date {
    assertValidDate('addDays', date);
    assertWholeAmount('addDays', amount);
    if(amount === 0) {
        return new Date(date.getTime());
    }
    return onWallClock('addDays', date, options, function(wall) {
        wall.setUTCDate(wall.getUTCDate() + amount);
    });
}

// Adds amount weeks to date on the zone's calendar, seven days each.
export function addWeeks(date: Date, amount: number, options?: TimeMathOptionsInterface): Date {
    assertWholeAmount('addWeeks', amount);
    return addDays(date, amount * 7, options);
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

// Subtracts amount days from date on the zone's calendar, as addDays adds them.
export function subtractDays(date: Date, amount: number, options?: TimeMathOptionsInterface): Date {
    assertWholeAmount('subtractDays', amount);
    return addDays(date, -amount, options);
}

// Subtracts amount weeks from date on the zone's calendar, as addWeeks adds them.
export function subtractWeeks(date: Date, amount: number, options?: TimeMathOptionsInterface): Date {
    assertWholeAmount('subtractWeeks', amount);
    return addWeeks(date, -amount, options);
}

// ================================================================================================
// Start Of
// ================================================================================================

// The start of the minute date falls in, its seconds and milliseconds zero on the zone's wall clock.
export function startOfMinute(date: Date, options?: TimeMathOptionsInterface): Date {
    return onWallClockKeepingOffset('startOfMinute', date, options, function(wall) {
        wall.setUTCSeconds(0, 0);
    });
}

// The start of the hour date falls in, its minutes, seconds and milliseconds zero on the zone's wall clock.
export function startOfHour(date: Date, options?: TimeMathOptionsInterface): Date {
    return onWallClockKeepingOffset('startOfHour', date, options, function(wall) {
        wall.setUTCMinutes(0, 0, 0);
    });
}

/**
 * The first moment of the day date falls on in the zone, its midnight, or the first moment after where a daylight
 * saving change skips midnight.
 *
 * @example
 * startOfDay(new Date('2025-01-15T03:00:00Z'), { timeZone: 'America/Denver' }) // 2025-01-14T07:00:00.000Z
 */
export function startOfDay(date: Date, options?: TimeMathOptionsInterface): Date {
    return onWallClock('startOfDay', date, options, function(wall) {
        wall.setUTCHours(0, 0, 0, 0);
    });
}

// The first moment of the week date falls in on the zone's calendar, a week starting on options.weekStartsOn, Sunday
// unless named.
export function startOfWeek(date: Date, options?: TimeMathWeekOptionsInterface): Date {
    return onWallClock('startOfWeek', date, options, function(wall) {
        moveToStartOfWeek('startOfWeek', wall, options?.weekStartsOn ?? 0);
    });
}

// The first moment of the month date falls in on the zone's calendar.
export function startOfMonth(date: Date, options?: TimeMathOptionsInterface): Date {
    return onWallClock('startOfMonth', date, options, function(wall) {
        wall.setUTCDate(1);
        wall.setUTCHours(0, 0, 0, 0);
    });
}

// The first moment of the quarter date falls in on the zone's calendar, quarters starting in January, April, July and
// October.
export function startOfQuarter(date: Date, options?: TimeMathOptionsInterface): Date {
    return onWallClock('startOfQuarter', date, options, function(wall) {
        wall.setUTCMonth(wall.getUTCMonth() - (wall.getUTCMonth() % 3), 1);
        wall.setUTCHours(0, 0, 0, 0);
    });
}

// The first moment of the year date falls in on the zone's calendar, January 1.
export function startOfYear(date: Date, options?: TimeMathOptionsInterface): Date {
    return onWallClock('startOfYear', date, options, function(wall) {
        wall.setUTCMonth(0, 1);
        wall.setUTCHours(0, 0, 0, 0);
    });
}

// The first moment of today in the zone, today as the clock in effect reads it.
export function startOfToday(options?: TimeMathOptionsInterface): Date {
    return startOfDay(Clock.nowAsDate(), options);
}

/**
 * The moment on date's day in the zone at timeOfDay on its wall clock, the parts left out read as zero, so
 * `atTimeOfDay(date, { hours: 13 }, { timeZone: 'UTC' })` is 13:00:00.000 `UTC` that day. The day stays the one date
 * falls on. A part out of range is a caller's defect and throws, where setHours would move to another day.
 */
export function atTimeOfDay(
    date: Date,
    timeOfDay: TimeMathTimeOfDayInterface,
    options?: TimeMathOptionsInterface,
): Date {
    const minutes = timeOfDay.minutes ?? 0;
    const seconds = timeOfDay.seconds ?? 0;
    const milliseconds = timeOfDay.milliseconds ?? 0;
    assertTimePart('atTimeOfDay', 'hours', timeOfDay.hours, 23);
    assertTimePart('atTimeOfDay', 'minutes', minutes, 59);
    assertTimePart('atTimeOfDay', 'seconds', seconds, 59);
    assertTimePart('atTimeOfDay', 'milliseconds', milliseconds, 999);
    return onWallClock('atTimeOfDay', date, options, function(wall) {
        wall.setUTCHours(timeOfDay.hours, minutes, seconds, milliseconds);
    });
}

// ================================================================================================
// End Of
// ================================================================================================

// The last millisecond of the minute date falls in, its seconds 59 and milliseconds 999 on the zone's wall clock.
export function endOfMinute(date: Date, options?: TimeMathOptionsInterface): Date {
    return onWallClockKeepingOffset('endOfMinute', date, options, function(wall) {
        wall.setUTCSeconds(59, 999);
    });
}

// The last millisecond of the hour date falls in, at 59:59.999 past it on the zone's wall clock.
export function endOfHour(date: Date, options?: TimeMathOptionsInterface): Date {
    return onWallClockKeepingOffset('endOfHour', date, options, function(wall) {
        wall.setUTCMinutes(59, 59, 999);
    });
}

// The last millisecond of the day date falls on in the zone, the one before the next day starts.
export function endOfDay(date: Date, options?: TimeMathOptionsInterface): Date {
    return endBefore('endOfDay', date, options, function(wall) {
        wall.setUTCHours(0, 0, 0, 0);
        wall.setUTCDate(wall.getUTCDate() + 1);
    });
}

// The last millisecond of the week date falls in on the zone's calendar, a week starting on options.weekStartsOn,
// Sunday unless named.
export function endOfWeek(date: Date, options?: TimeMathWeekOptionsInterface): Date {
    return endBefore('endOfWeek', date, options, function(wall) {
        moveToStartOfWeek('endOfWeek', wall, options?.weekStartsOn ?? 0);
        wall.setUTCDate(wall.getUTCDate() + 7);
    });
}

// The last millisecond of the month date falls in on the zone's calendar.
export function endOfMonth(date: Date, options?: TimeMathOptionsInterface): Date {
    return endBefore('endOfMonth', date, options, function(wall) {
        wall.setUTCMonth(wall.getUTCMonth() + 1, 1);
        wall.setUTCHours(0, 0, 0, 0);
    });
}

// The last millisecond of the quarter date falls in on the zone's calendar.
export function endOfQuarter(date: Date, options?: TimeMathOptionsInterface): Date {
    return endBefore('endOfQuarter', date, options, function(wall) {
        wall.setUTCMonth(wall.getUTCMonth() - (wall.getUTCMonth() % 3) + 3, 1);
        wall.setUTCHours(0, 0, 0, 0);
    });
}

// The last millisecond of the year date falls in on the zone's calendar, December 31 at 23:59:59.999.
export function endOfYear(date: Date, options?: TimeMathOptionsInterface): Date {
    return endBefore('endOfYear', date, options, function(wall) {
        wall.setUTCFullYear(wall.getUTCFullYear() + 1, 0, 1);
        wall.setUTCHours(0, 0, 0, 0);
    });
}

// The last millisecond of today in the zone, today as the clock in effect reads it.
export function endOfToday(options?: TimeMathOptionsInterface): Date {
    return endOfDay(Clock.nowAsDate(), options);
}

// ================================================================================================
// Difference
// ================================================================================================

// Returns the number of seconds between two dates (truncated toward zero).
export function differenceInSeconds(laterDate: Date, earlierDate: Date): number {
    return Math.trunc((laterDate.getTime() - earlierDate.getTime()) / MillisecondsPerSecond);
}

// Returns the number of minutes between two dates (truncated toward zero).
export function differenceInMinutes(laterDate: Date, earlierDate: Date): number {
    return Math.trunc((laterDate.getTime() - earlierDate.getTime()) / MillisecondsPerMinute);
}

// Returns the number of hours between two dates (truncated toward zero).
export function differenceInHours(laterDate: Date, earlierDate: Date): number {
    return Math.trunc((laterDate.getTime() - earlierDate.getTime()) / MillisecondsPerHour);
}

/**
 * The number of calendar days from earlierDate's day to laterDate's in the zone, whatever the time of day either
 * holds: 23:59 on one day to 00:01 on the next is 1, and 00:01 to 23:59 on the same day is 0. Negative when laterDate
 * falls on an earlier day. A day of 23 or 25 hours counts as one.
 */
export function differenceInDays(laterDate: Date, earlierDate: Date, options?: TimeMathOptionsInterface): number {
    const timeZone = zoneOf(options);
    return (
        wallDayNumber(wallOf('differenceInDays', laterDate, timeZone)) -
        wallDayNumber(wallOf('differenceInDays', earlierDate, timeZone))
    );
}

// The number of whole weeks of calendar days from earlierDate's day to laterDate's in the zone, truncated toward zero.
export function differenceInWeeks(laterDate: Date, earlierDate: Date, options?: TimeMathOptionsInterface): number {
    return Math.trunc(differenceInDays(laterDate, earlierDate, options) / 7);
}

/**
 * The number of whole months from earlierDate's day to laterDate's on the zone's calendar, reading only the dates and
 * never the time of day: February 1 to March 1 is 1, and January 31 to February 28 is 0, since February has no 31st
 * for a whole month to reach.
 */
export function differenceInMonths(laterDate: Date, earlierDate: Date, options?: TimeMathOptionsInterface): number {
    const timeZone = zoneOf(options);
    const laterWall = wallOf('differenceInMonths', laterDate, timeZone);
    const earlierWall = wallOf('differenceInMonths', earlierDate, timeZone);
    const months =
        (laterWall.getUTCFullYear() - earlierWall.getUTCFullYear()) * 12 +
        laterWall.getUTCMonth() -
        earlierWall.getUTCMonth();

    // A later day of the month that hasn't reached the earlier one hasn't completed the last month.
    return laterWall.getUTCDate() < earlierWall.getUTCDate() ? months - 1 : months;
}

// The number of whole quarters from earlierDate's day to laterDate's on the zone's calendar, truncated toward zero.
export function differenceInQuarters(laterDate: Date, earlierDate: Date, options?: TimeMathOptionsInterface): number {
    return Math.trunc(differenceInMonths(laterDate, earlierDate, options) / 3);
}

// The number of whole years from earlierDate's day to laterDate's on the zone's calendar, truncated toward zero.
export function differenceInYears(laterDate: Date, earlierDate: Date, options?: TimeMathOptionsInterface): number {
    return Math.trunc(differenceInMonths(laterDate, earlierDate, options) / 12);
}

// ================================================================================================
// Comparison
// ================================================================================================

// Whether both moments fall on the same calendar day in the zone.
export function isSameDay(dateLeft: Date, dateRight: Date, options?: TimeMathOptionsInterface): boolean {
    return differenceInDays(dateLeft, dateRight, options) === 0;
}

// ================================================================================================
// Week Utilities
// ================================================================================================

/**
 * The ISO week number, 1 to 53, of the day date falls on in the zone. An ISO week starts on Monday, and the first week
 * of a year is the one holding its January 4.
 */
export function getWeek(date: Date, options?: TimeMathOptionsInterface): number {
    const weekStart = wallOf('getWeek', date, zoneOf(options));
    moveToStartOfWeek('getWeek', weekStart, 1);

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
    thursdayOfWeek.setUTCDate(thursdayOfWeek.getUTCDate() + 3);

    // January 4th is always in week 1 of the ISO year
    const startOfWeekOne = new Date(0);
    startOfWeekOne.setUTCFullYear(thursdayOfWeek.getUTCFullYear(), 0, 4);
    moveToStartOfWeek('getWeek', startOfWeekOne, 1);

    return (wallDayNumber(weekStart) - wallDayNumber(startOfWeekOne)) / 7 + 1;
}

/**
 * The ISO week-numbering year of the day date falls on in the zone, the year getWeek's number counts in: the year
 * holding its week's Thursday. At a year's edge it is not the calendar year: Monday December 29 2025 is in week 1 of
 * 2026, and Friday January 1 2027 in week 53 of 2026.
 */
export function getWeekYear(date: Date, options?: TimeMathOptionsInterface): number {
    const thursdayOfWeek = wallOf('getWeekYear', date, zoneOf(options));
    moveToStartOfWeek('getWeekYear', thursdayOfWeek, 1);
    thursdayOfWeek.setUTCDate(thursdayOfWeek.getUTCDate() + 3);
    return thursdayOfWeek.getUTCFullYear();
}

// ================================================================================================
// Month Utilities
// ================================================================================================

// The last day of the month date falls in on the zone's calendar: 28, 29, 30 or 31.
export function getLastDayOfMonth(date: Date, options?: TimeMathOptionsInterface): number {
    return lastDayOfWallMonth(wallOf('getLastDayOfMonth', date, zoneOf(options)));
}

// Whether date falls on the last day of its month on the zone's calendar.
export function isLastDayOfMonth(date: Date, options?: TimeMathOptionsInterface): boolean {
    const wall = wallOf('isLastDayOfMonth', date, zoneOf(options));
    return wall.getUTCDate() === lastDayOfWallMonth(wall);
}

/**
 * Adds amount months to date on the zone's calendar, keeping the day of the month and the wall-clock time of day. When
 * the month it lands in is too short for the day, options.whenDayIsMissing decides (see TimeMathMissingDayType):
 * 'UseLastDay', the default, gives January 31 plus one month as February 28; 'RollOver' gives March 3.
 *
 * 'UseLastDay' is the default because a monthly date that rolls over skips a month: billing on the 31st, January's
 * next date would fall in March and February would never be billed. Add from the first date each time rather than
 * from the last answer, since the last day sticks: January 31 plus one month is February 28, and February 28 plus one
 * month is March 28, where January 31 plus two months is March 31.
 *
 * @example
 * addMonths(new Date('2026-01-31T13:00:00Z'), 1, { timeZone: 'UTC' }) // 2026-02-28T13:00:00.000Z
 */
export function addMonths(date: Date, amount: number, options?: TimeMathMonthsOptionsInterface): Date {
    assertValidDate('addMonths', date);
    assertWholeAmount('addMonths', amount);
    if(amount === 0) {
        return new Date(date.getTime());
    }
    return onWallClock('addMonths', date, options, function(wall) {
        if(options?.whenDayIsMissing === 'RollOver') {
            wall.setUTCMonth(wall.getUTCMonth() + amount);
            return;
        }
        // Move from the first of the month so setUTCMonth can't roll over, then put back the day, or the month's last.
        const dayOfMonth = wall.getUTCDate();
        wall.setUTCDate(1);
        wall.setUTCMonth(wall.getUTCMonth() + amount);
        wall.setUTCDate(Math.min(dayOfMonth, lastDayOfWallMonth(wall)));
    });
}

// Adds amount quarters to date on the zone's calendar, as three months each.
export function addQuarters(date: Date, amount: number, options?: TimeMathMonthsOptionsInterface): Date {
    assertWholeAmount('addQuarters', amount);
    return addMonths(date, amount * 3, options);
}

/**
 * Adds amount years to date on the zone's calendar, as twelve months each. February 29 plus a year is February 28 by
 * default, and March 1 with 'RollOver', as setFullYear gives it.
 */
export function addYears(date: Date, amount: number, options?: TimeMathMonthsOptionsInterface): Date {
    assertWholeAmount('addYears', amount);
    return addMonths(date, amount * 12, options);
}

// Subtracts amount months from date on the zone's calendar, as addMonths adds them.
export function subtractMonths(date: Date, amount: number, options?: TimeMathMonthsOptionsInterface): Date {
    assertWholeAmount('subtractMonths', amount);
    return addMonths(date, -amount, options);
}

// Subtracts amount quarters from date on the zone's calendar, as addQuarters adds them.
export function subtractQuarters(date: Date, amount: number, options?: TimeMathMonthsOptionsInterface): Date {
    assertWholeAmount('subtractQuarters', amount);
    return addQuarters(date, -amount, options);
}

// Subtracts amount years from date on the zone's calendar, as addYears adds them.
export function subtractYears(date: Date, amount: number, options?: TimeMathMonthsOptionsInterface): Date {
    assertWholeAmount('subtractYears', amount);
    return addYears(date, -amount, options);
}
