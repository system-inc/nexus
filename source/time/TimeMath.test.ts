// Holds TimeMath to the calendar's hard dates, to the zone in effect and the zone named, to daylight saving time, to
// the billing code it replaces, and to answering alike whatever the machine's zone.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { builtinImportsReachedFrom, builtinImportText } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { decodeJsonOrThrow, encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';
import { runWithClock } from '@nexus/source/time/Clock';
import {
    addDays,
    addHours,
    addMilliseconds,
    addMinutes,
    addMonths,
    addQuarters,
    addWeeks,
    addYears,
    atTimeOfDay,
    differenceInDays,
    differenceInHours,
    differenceInMinutes,
    differenceInMonths,
    differenceInQuarters,
    differenceInSeconds,
    differenceInWeeks,
    differenceInYears,
    endOfDay,
    endOfHour,
    endOfMinute,
    endOfMonth,
    endOfQuarter,
    endOfToday,
    endOfWeek,
    endOfYear,
    getLastDayOfMonth,
    getWeek,
    getWeekYear,
    isLastDayOfMonth,
    isSameDay,
    startOfDay,
    startOfHour,
    startOfMinute,
    startOfMonth,
    startOfQuarter,
    startOfToday,
    startOfWeek,
    startOfYear,
    subtractDays,
    subtractHours,
    subtractMilliseconds,
    subtractMinutes,
    subtractMonths,
    subtractQuarters,
    subtractWeeks,
    subtractYears,
} from '@nexus/source/time/TimeMath';
import { runWithTimeZone } from '@nexus/source/time/TimeZone';
import { sweptMoments, utcAnswersInZone, UtcBillingSites } from '@nexus/source/time/tests/UtcBillingSites';
import { timeZoneFixedAdapter } from '@nexus/source/time/time-zone/TimeZoneFixedAdapter';

/*
 * These pin the two promises the file's own header makes, because both fail quietly.
 *
 * Immutability is the first: every function clones before it mutates, so a caller's Date is
 * never touched. A regression there does not throw, it corrupts a value the caller still
 * believes in, somewhere else, later.
 *
 * Month-end clamping is the second. `setMonth` on a 31st rolls into the following month on its
 * own, which is why `addMonths` sets the day to 1 first and clamps afterwards. Jan 31 plus one
 * month is Feb 28, not Mar 3, and only a test says so.
 */
const juneFifteenthAtNoon = new Date(2026, 5, 15, 12, 0, 0);
const juneSeventeenthAfternoon = new Date(2026, 5, 17, 13, 45, 30, 500);
// 2026-06-17 is a Wednesday.
const wednesday = new Date(2026, 5, 17, 13, 45);

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

// The fixture a child imports by its path.
const utcBillingSitesModule = Path.join(import.meta.dirname, 'tests', 'UtcBillingSites.ts');

// The moment an ISO text names, so a case reads in the calendar's own words.
function at(isoText: string): Date {
    return new Date(isoText);
}

// What work answers when the zone in effect is timeZone, as a server request for a reader there runs.
function inZone<Result>(timeZone: string, work: () => Result): Result {
    return runWithTimeZone(timeZoneFixedAdapter(timeZone), work);
}

// The years a child sweeps: a leap year and the year after, each crossing a December 31 and a February's end.
const childFirstYear = 2024;
const childLastYear = 2025;

/*
 * Zones whose offsets pull the local calendar every way from `UTC`'s: behind with daylight saving time, ahead by a half
 * hour, the furthest ahead there is, and far behind. Each with its offsets mid January and mid July, as
 * getTimezoneOffset reads them, so a child that didn't take its zone fails on the offsets before anything else.
 */
const zones: readonly { readonly name: string; readonly offsetsInMinutes: readonly number[] }[] = [
    { name: 'America/Denver', offsetsInMinutes: [420, 360] },
    { name: 'Asia/Kolkata', offsetsInMinutes: [-330, -330] },
    { name: 'Pacific/Kiritimati', offsetsInMinutes: [-840, -840] },
    { name: 'Pacific/Pago_Pago', offsetsInMinutes: [660, 660] },
];

Test.group('TimeMath', function() {
    Test.group('immutability', function() {
        /*
         * One case per family rather than per function, since within a family they delegate:
         * subtract negates and calls add, and the end-of helpers build on the start-of ones.
         */
        Test.table(
            'leaves its input alone',
            [
                { name: 'addMilliseconds', operation: (date: Date) => addMilliseconds(date, 5) },
                { name: 'addMinutes', operation: (date: Date) => addMinutes(date, 5) },
                { name: 'addHours', operation: (date: Date) => addHours(date, 5) },
                { name: 'addDays', operation: (date: Date) => addDays(date, 5) },
                { name: 'addWeeks', operation: (date: Date) => addWeeks(date, 5) },
                { name: 'addMonths', operation: (date: Date) => addMonths(date, 5) },
                { name: 'addQuarters', operation: (date: Date) => addQuarters(date, 5) },
                { name: 'addYears', operation: (date: Date) => addYears(date, 5) },
                { name: 'subtractDays', operation: (date: Date) => subtractDays(date, 5) },
                { name: 'subtractMonths', operation: (date: Date) => subtractMonths(date, 5) },
                { name: 'startOfDay', operation: (date: Date) => startOfDay(date) },
                { name: 'startOfWeek', operation: (date: Date) => startOfWeek(date) },
                { name: 'startOfMonth', operation: (date: Date) => startOfMonth(date) },
                { name: 'endOfDay', operation: (date: Date) => endOfDay(date) },
                { name: 'endOfMonth', operation: (date: Date) => endOfMonth(date) },
                { name: 'atTimeOfDay', operation: (date: Date) => atTimeOfDay(date, { hours: 13 }) },
                {
                    name: 'addMonths rolling over',
                    operation: (date: Date) => addMonths(date, 0, { whenDayIsMissing: 'RollOver' }),
                },
                {
                    name: 'startOfDay in a zone other than UTC',
                    operation: (date: Date) => startOfDay(date, { timeZone: 'America/Denver' }),
                },
                {
                    name: 'addMonths in a zone other than UTC',
                    operation: (date: Date) => addMonths(date, 5, { timeZone: 'America/Denver' }),
                },
            ],
            function(testContext, row) {
                const original = new Date(2026, 2, 15, 13, 45, 30, 500);
                const before = original.getTime();

                Assert.notSame(row.operation(original), original);
                Assert.equal(original.getTime(), before);
            },
        );

        Test.case('returns a new Date rather than the one passed in', function() {
            const original = new Date(2026, 2, 15);
            Assert.notSame(addDays(original, 0), original);
            Assert.notSame(startOfDay(original), original);
        });
    });

    Test.group('addMonths', function() {
        Test.case('clamps to the last day when the target month is shorter', function() {
            // The case setMonth gets wrong on its own: it would roll to March 3.
            Assert.equal(addMonths(new Date(2026, 0, 31), 1), new Date(2026, 1, 28));
        });

        Test.case('clamps to February 29 in a leap year', function() {
            Assert.equal(addMonths(new Date(2024, 0, 31), 1), new Date(2024, 1, 29));
        });

        Test.case('keeps the day when the target month is long enough', function() {
            Assert.equal(addMonths(new Date(2026, 0, 15), 1), new Date(2026, 1, 15));
        });

        Test.case('crosses a year boundary', function() {
            Assert.equal(addMonths(new Date(2026, 11, 15), 1), new Date(2027, 0, 15));
        });

        Test.case('returns an equal date for an amount of zero', function() {
            const date = new Date(2026, 0, 31, 9, 30);
            Assert.equal(addMonths(date, 0), date);
        });

        Test.case('clamps going backwards too', function() {
            Assert.equal(addMonths(new Date(2026, 2, 31), -1), new Date(2026, 1, 28));
        });
    });

    Test.group('subtract mirrors add', function() {
        Test.table(
            'subtracting equals adding the negation',
            [
                { name: 'milliseconds', add: addMilliseconds, subtract: subtractMilliseconds },
                { name: 'minutes', add: addMinutes, subtract: subtractMinutes },
                { name: 'hours', add: addHours, subtract: subtractHours },
                { name: 'days', add: addDays, subtract: subtractDays },
                { name: 'weeks', add: addWeeks, subtract: subtractWeeks },
                { name: 'months', add: addMonths, subtract: subtractMonths },
                { name: 'quarters', add: addQuarters, subtract: subtractQuarters },
                { name: 'years', add: addYears, subtract: subtractYears },
            ],
            function(testContext, row) {
                Assert.equal(row.subtract(juneFifteenthAtNoon, 3), row.add(juneFifteenthAtNoon, -3));
            },
        );
    });

    Test.group('addWeeks and addQuarters compose', function() {
        Test.case('a week is seven days', function() {
            const date = new Date(2026, 5, 15);
            Assert.equal(addWeeks(date, 2), addDays(date, 14));
        });

        Test.case('a quarter is three months', function() {
            const date = new Date(2026, 0, 15);
            Assert.equal(addQuarters(date, 2), addMonths(date, 6));
        });
    });

    Test.group('startOf', function() {
        Test.case('startOfMinute zeroes seconds and milliseconds', function() {
            Assert.equal(startOfMinute(juneSeventeenthAfternoon), new Date(2026, 5, 17, 13, 45, 0, 0));
        });

        Test.case('startOfHour zeroes minutes downward', function() {
            Assert.equal(startOfHour(juneSeventeenthAfternoon), new Date(2026, 5, 17, 13, 0, 0, 0));
        });

        Test.case('startOfDay zeroes the whole time', function() {
            Assert.equal(startOfDay(juneSeventeenthAfternoon), new Date(2026, 5, 17, 0, 0, 0, 0));
        });

        Test.case('startOfMonth goes to the first', function() {
            Assert.equal(startOfMonth(juneSeventeenthAfternoon), new Date(2026, 5, 1, 0, 0, 0, 0));
        });

        Test.case('startOfQuarter goes to the quarter s first month', function() {
            // June sits in the second quarter, which begins in April.
            Assert.equal(startOfQuarter(juneSeventeenthAfternoon), new Date(2026, 3, 1, 0, 0, 0, 0));
        });

        Test.case('startOfYear goes to January first', function() {
            Assert.equal(startOfYear(juneSeventeenthAfternoon), new Date(2026, 0, 1, 0, 0, 0, 0));
        });
    });

    Test.group('startOfWeek', function() {
        Test.case('defaults to Sunday', function() {
            Assert.equal(startOfWeek(wednesday), new Date(2026, 5, 14, 0, 0, 0, 0));
        });

        Test.case('honours a Monday start', function() {
            Assert.equal(startOfWeek(wednesday, { weekStartsOn: 1 }), new Date(2026, 5, 15, 0, 0, 0, 0));
        });

        Test.case('wraps backwards when the day sits before the start of its week', function() {
            // Sunday with a Monday-start week belongs to the week that began six days earlier.
            const sunday = new Date(2026, 5, 14);
            Assert.equal(startOfWeek(sunday, { weekStartsOn: 1 }), new Date(2026, 5, 8, 0, 0, 0, 0));
        });

        Test.case('endOfWeek ends the week a Monday start begins', function() {
            Assert.equal(endOfWeek(wednesday, { weekStartsOn: 1 }), new Date(2026, 5, 21, 23, 59, 59, 999));
        });

        Test.case('is idempotent', function() {
            const once = startOfWeek(wednesday);
            Assert.equal(startOfWeek(once), once);
        });
    });

    Test.group('endOf', function() {
        Test.case('endOfMinute reaches the last millisecond', function() {
            Assert.equal(endOfMinute(juneSeventeenthAfternoon), new Date(2026, 5, 17, 13, 45, 59, 999));
        });

        Test.case('endOfHour reaches the last millisecond', function() {
            Assert.equal(endOfHour(juneSeventeenthAfternoon), new Date(2026, 5, 17, 13, 59, 59, 999));
        });

        Test.case('endOfDay reaches the last millisecond', function() {
            Assert.equal(endOfDay(juneSeventeenthAfternoon), new Date(2026, 5, 17, 23, 59, 59, 999));
        });

        Test.case('endOfMonth lands on the real last day', function() {
            Assert.equal(endOfMonth(new Date(2026, 1, 10)), new Date(2026, 1, 28, 23, 59, 59, 999));
        });

        Test.case('endOfMonth knows about leap years', function() {
            Assert.equal(endOfMonth(new Date(2024, 1, 10)), new Date(2024, 1, 29, 23, 59, 59, 999));
        });

        Test.case('endOfQuarter lands on the quarter s last day', function() {
            Assert.equal(endOfQuarter(juneSeventeenthAfternoon), new Date(2026, 5, 30, 23, 59, 59, 999));
        });

        Test.case('endOfYear lands on December 31', function() {
            Assert.equal(endOfYear(juneSeventeenthAfternoon), new Date(2026, 11, 31, 23, 59, 59, 999));
        });

        Test.case('endOfWeek is six days after startOfWeek', function() {
            Assert.equal(endOfWeek(juneSeventeenthAfternoon), new Date(2026, 5, 20, 23, 59, 59, 999));
        });
    });

    Test.group('difference', function() {
        Test.case('counts seconds', function() {
            Assert.equal(differenceInSeconds(new Date(2026, 0, 1, 0, 0, 30), new Date(2026, 0, 1, 0, 0, 0)), 30);
        });

        Test.case('counts minutes', function() {
            Assert.equal(differenceInMinutes(new Date(2026, 0, 1, 0, 30), new Date(2026, 0, 1, 0, 0)), 30);
        });

        Test.case('counts hours', function() {
            Assert.equal(differenceInHours(new Date(2026, 0, 1, 12), new Date(2026, 0, 1, 0)), 12);
        });

        Test.case('counts days', function() {
            Assert.equal(differenceInDays(new Date(2026, 0, 11), new Date(2026, 0, 1)), 10);
        });

        Test.case('counts weeks', function() {
            Assert.equal(differenceInWeeks(new Date(2026, 0, 15), new Date(2026, 0, 1)), 2);
        });

        Test.case('counts months', function() {
            Assert.equal(differenceInMonths(new Date(2026, 6, 1), new Date(2026, 0, 1)), 6);
        });

        Test.case('counts quarters', function() {
            Assert.equal(differenceInQuarters(new Date(2026, 6, 1), new Date(2026, 0, 1)), 2);
        });

        Test.case('counts years', function() {
            Assert.equal(differenceInYears(new Date(2029, 0, 1), new Date(2026, 0, 1)), 3);
        });

        Test.case('goes negative when the later date comes second', function() {
            Assert.equal(differenceInDays(new Date(2026, 0, 1), new Date(2026, 0, 11)), -10);
        });

        Test.case('reads zero for the same instant', function() {
            const date = new Date(2026, 0, 1, 12, 30);
            Assert.equal(differenceInSeconds(date, date), 0);
        });
    });

    Test.group('isSameDay', function() {
        Test.case('is true across different times on one day', function() {
            Assert.equal(isSameDay(new Date(2026, 5, 17, 0, 0), new Date(2026, 5, 17, 23, 59)), true);
        });

        Test.case('is false one millisecond into the next day', function() {
            Assert.equal(isSameDay(new Date(2026, 5, 17, 23, 59, 59, 999), new Date(2026, 5, 18, 0, 0, 0, 0)), false);
        });

        Test.case('is false for the same day number in different months', function() {
            Assert.equal(isSameDay(new Date(2026, 5, 17), new Date(2026, 6, 17)), false);
        });

        Test.case('is false for the same day in different years', function() {
            Assert.equal(isSameDay(new Date(2026, 5, 17), new Date(2027, 5, 17)), false);
        });
    });

    Test.group('getLastDayOfMonth and isLastDayOfMonth', function() {
        Test.table(
            'reads how many days a month has in 2026',
            [
                { name: 'January', month: 0, expected: 31 },
                { name: 'February', month: 1, expected: 28 },
                { name: 'April', month: 3, expected: 30 },
                { name: 'December', month: 11, expected: 31 },
            ],
            function(testContext, row) {
                Assert.equal(getLastDayOfMonth(new Date(2026, row.month, 1)), row.expected);
            },
        );

        Test.case('reports 29 for February in a leap year', function() {
            Assert.equal(getLastDayOfMonth(new Date(2024, 1, 1)), 29);
        });

        Test.case('reports 28 for a century year that is not a leap year', function() {
            // 1900 is divisible by 100 but not 400, so it is not a leap year.
            Assert.equal(getLastDayOfMonth(new Date(1900, 1, 1)), 28);
        });

        Test.case('reports 29 for a year divisible by 400', function() {
            Assert.equal(getLastDayOfMonth(new Date(2000, 1, 1)), 29);
        });

        Test.case('isLastDayOfMonth agrees with getLastDayOfMonth', function() {
            Assert.equal(isLastDayOfMonth(new Date(2026, 1, 28)), true);
            Assert.equal(isLastDayOfMonth(new Date(2026, 1, 27)), false);
            Assert.equal(isLastDayOfMonth(new Date(2024, 1, 29)), true);
        });
    });

    Test.group('getWeek', function() {
        Test.case('reads week 1 for January 4, which is always in week 1', function() {
            Assert.equal(getWeek(new Date(2026, 0, 4)), 1);
        });

        Test.case('counts forward through the year', function() {
            Assert.equal(getWeek(new Date(2026, 0, 11)), 2);
        });

        Test.case('is stable across a single week', function() {
            // The Monday and the Sunday of one ISO week read the same number.
            const monday = startOfWeek(new Date(2026, 5, 17), { weekStartsOn: 1 });
            const sunday = addDays(monday, 6);
            Assert.equal(getWeek(sunday), getWeek(monday));
        });

        Test.case('rolls a late-December day into the previous year s last week when it belongs there', function() {
            // January 1 2026 is a Thursday, so 2025-12-29 starts an ISO week that
            // already belongs to 2026 rather than to the tail of 2025.
            Assert.equal(getWeek(new Date(2025, 11, 29)), 1);
        });

        Test.case('reads week 53 in a year that has one', function() {
            // 2026 begins on a Thursday, so it holds 53 ISO weeks, the last ending January 3 2027.
            Assert.equal(getWeek(at('2026-12-31T12:00:00.000Z'), { timeZone: 'UTC' }), 53);
            Assert.equal(getWeek(at('2027-01-03T12:00:00.000Z'), { timeZone: 'UTC' }), 53);
            Assert.equal(getWeek(at('2027-01-04T12:00:00.000Z'), { timeZone: 'UTC' }), 1);
        });
    });

    Test.group('getWeekYear', function() {
        Test.table(
            'reads the year holding the week s Thursday, which at a year s edge is not the calendar year',
            [
                {
                    name: 'a late December day in the next year s first week',
                    moment: '2025-12-29T12:00:00.000Z',
                    year: 2026,
                },
                {
                    name: 'an early January day in the last year s week 53',
                    moment: '2027-01-01T12:00:00.000Z',
                    year: 2026,
                },
                { name: 'an early January day in week 53 of 2020', moment: '2021-01-03T12:00:00.000Z', year: 2020 },
                { name: 'the Monday starting the first week of 2025', moment: '2024-12-30T12:00:00.000Z', year: 2025 },
                { name: 'a day in the middle of the year', moment: '2026-06-17T12:00:00.000Z', year: 2026 },
            ],
            function(testContext, row) {
                Assert.equal(getWeekYear(at(row.moment), { timeZone: 'UTC' }), row.year);
            },
        );

        Test.case('reads the day in the zone in effect', function() {
            // 03:00 UTC on Monday January 4 2027 is still Sunday January 3 in Denver, the last day of 2026 s week 53.
            const moment = at('2027-01-04T03:00:00.000Z');
            Assert.equal(getWeekYear(moment, { timeZone: 'UTC' }), 2027);
            Assert.equal(
                runWithTimeZone(timeZoneFixedAdapter('America/Denver'), function() {
                    return getWeekYear(moment);
                }),
                2026,
            );
        });
    });

    Test.group('in UTC', function() {
        Test.table(
            'addDays lands on the day it should, keeping the time of day',
            [
                {
                    name: 'December 31 into the next year',
                    from: '2025-12-31T13:00:00.000Z',
                    amount: 1,
                    to: '2026-01-01T13:00:00.000Z',
                },
                {
                    name: 'February 28 into February 29 in a leap year',
                    from: '2024-02-28T00:00:00.000Z',
                    amount: 1,
                    to: '2024-02-29T00:00:00.000Z',
                },
                {
                    name: 'February 28 into March 1 in a year without',
                    from: '2026-02-28T00:00:00.000Z',
                    amount: 1,
                    to: '2026-03-01T00:00:00.000Z',
                },
                {
                    name: 'February 28 into March 1 in 2100, a century year without',
                    from: '2100-02-28T12:00:00.000Z',
                    amount: 1,
                    to: '2100-03-01T12:00:00.000Z',
                },
                {
                    name: 'the last millisecond of January into February',
                    from: '2026-01-31T23:59:59.999Z',
                    amount: 1,
                    to: '2026-02-01T23:59:59.999Z',
                },
                {
                    name: 'January 31 across all of February',
                    from: '2026-01-31T13:00:00.000Z',
                    amount: 28,
                    to: '2026-02-28T13:00:00.000Z',
                },
                {
                    name: 'March 1 back to February 29',
                    from: '2024-03-01T00:00:00.000Z',
                    amount: -1,
                    to: '2024-02-29T00:00:00.000Z',
                },
                {
                    name: 'January 1 back into the year before',
                    from: '2026-01-01T00:00:00.000Z',
                    amount: -1,
                    to: '2025-12-31T00:00:00.000Z',
                },
                {
                    name: 'a whole leap year',
                    from: '2024-01-01T13:00:00.000Z',
                    amount: 366,
                    to: '2025-01-01T13:00:00.000Z',
                },
                { name: 'no days', from: '2026-06-17T08:30:00.000Z', amount: 0, to: '2026-06-17T08:30:00.000Z' },
            ],
            function(testContext, row) {
                Assert.equal(addDays(at(row.from), row.amount, { timeZone: 'UTC' }).toISOString(), row.to);
            },
        );

        Test.table(
            'addMonths lands on the last day of a month too short, and keeps the day otherwise',
            [
                {
                    name: 'January 31 to February 28',
                    from: '2026-01-31T13:00:00.000Z',
                    amount: 1,
                    to: '2026-02-28T13:00:00.000Z',
                },
                {
                    name: 'January 31 to February 29 in a leap year',
                    from: '2024-01-31T13:00:00.000Z',
                    amount: 1,
                    to: '2024-02-29T13:00:00.000Z',
                },
                {
                    name: 'January 31 to February 28 in 2100',
                    from: '2100-01-31T13:00:00.000Z',
                    amount: 1,
                    to: '2100-02-28T13:00:00.000Z',
                },
                {
                    name: 'January 31 two months on to March 31',
                    from: '2026-01-31T13:00:00.000Z',
                    amount: 2,
                    to: '2026-03-31T13:00:00.000Z',
                },
                {
                    name: 'March 31 back to February 28',
                    from: '2026-03-31T13:00:00.000Z',
                    amount: -1,
                    to: '2026-02-28T13:00:00.000Z',
                },
                {
                    name: 'May 31 to June 30',
                    from: '2026-05-31T00:00:00.000Z',
                    amount: 1,
                    to: '2026-06-30T00:00:00.000Z',
                },
                {
                    name: 'December 31 into January 31 of the next year',
                    from: '2025-12-31T23:59:59.999Z',
                    amount: 1,
                    to: '2026-01-31T23:59:59.999Z',
                },
                {
                    name: 'January 15 back into December of the year before',
                    from: '2026-01-15T13:00:00.000Z',
                    amount: -1,
                    to: '2025-12-15T13:00:00.000Z',
                },
                {
                    name: 'the last millisecond of January to the last of February',
                    from: '2026-01-31T23:59:59.999Z',
                    amount: 1,
                    to: '2026-02-28T23:59:59.999Z',
                },
                {
                    name: 'February 28 to March 28, since the day it had is the day it keeps',
                    from: '2026-02-28T13:00:00.000Z',
                    amount: 1,
                    to: '2026-03-28T13:00:00.000Z',
                },
                { name: 'no months', from: '2026-01-31T08:30:00.000Z', amount: 0, to: '2026-01-31T08:30:00.000Z' },
            ],
            function(testContext, row) {
                Assert.equal(addMonths(at(row.from), row.amount, { timeZone: 'UTC' }).toISOString(), row.to);
                Assert.equal(
                    addMonths(at(row.from), row.amount, {
                        timeZone: 'UTC',
                        whenDayIsMissing: 'UseLastDay',
                    }).toISOString(),
                    row.to,
                    'UseLastDay is the default',
                );
            },
        );

        Test.table(
            'addMonths rolls the missing days into the next month when told to',
            [
                {
                    name: 'January 31 to March 3',
                    from: '2026-01-31T13:00:00.000Z',
                    amount: 1,
                    to: '2026-03-03T13:00:00.000Z',
                },
                {
                    name: 'January 31 to March 2 in a leap year',
                    from: '2024-01-31T13:00:00.000Z',
                    amount: 1,
                    to: '2024-03-02T13:00:00.000Z',
                },
                {
                    name: 'March 31 back to March 3',
                    from: '2026-03-31T13:00:00.000Z',
                    amount: -1,
                    to: '2026-03-03T13:00:00.000Z',
                },
                {
                    name: 'May 31 to July 1',
                    from: '2026-05-31T00:00:00.000Z',
                    amount: 1,
                    to: '2026-07-01T00:00:00.000Z',
                },
                {
                    name: 'January 15, which needs no rolling, to February 15',
                    from: '2026-01-15T13:00:00.000Z',
                    amount: 1,
                    to: '2026-02-15T13:00:00.000Z',
                },
            ],
            function(testContext, row) {
                Assert.equal(
                    addMonths(at(row.from), row.amount, {
                        timeZone: 'UTC',
                        whenDayIsMissing: 'RollOver',
                    }).toISOString(),
                    row.to,
                );
            },
        );

        Test.case('subtracting months is adding the negation, either way a day goes missing', function() {
            const date = at('2026-03-31T13:00:00.000Z');
            Assert.equal(subtractMonths(date, 1, { timeZone: 'UTC' }), addMonths(date, -1, { timeZone: 'UTC' }));
            Assert.equal(
                subtractMonths(date, 1, { timeZone: 'UTC', whenDayIsMissing: 'RollOver' }),
                addMonths(date, -1, { timeZone: 'UTC', whenDayIsMissing: 'RollOver' }),
            );
        });

        Test.case('addQuarters takes a missing day the same way addMonths does', function() {
            const date = at('2026-01-31T13:00:00.000Z');
            Assert.equal(addQuarters(date, 1, { timeZone: 'UTC' }).toISOString(), '2026-04-30T13:00:00.000Z');
            Assert.equal(
                addQuarters(date, 1, { timeZone: 'UTC', whenDayIsMissing: 'RollOver' }).toISOString(),
                '2026-05-01T13:00:00.000Z',
            );
        });

        Test.case('addYears takes February 29 to February 28 by default', function() {
            Assert.equal(
                addYears(at('2024-02-29T13:00:00.000Z'), 1, { timeZone: 'UTC' }).toISOString(),
                '2025-02-28T13:00:00.000Z',
            );
        });

        Test.case('addYears takes February 29 to March 1 when rolling over, as setUTCFullYear does', function() {
            const leapDay = at('2024-02-29T13:00:00.000Z');
            const byHand = new Date(leapDay);
            byHand.setUTCFullYear(byHand.getUTCFullYear() + 1);

            Assert.equal(
                addYears(leapDay, 1, { timeZone: 'UTC', whenDayIsMissing: 'RollOver' }).toISOString(),
                '2025-03-01T13:00:00.000Z',
            );
            Assert.equal(addYears(leapDay, 1, { timeZone: 'UTC', whenDayIsMissing: 'RollOver' }), byHand);
        });

        Test.case('addYears takes February 29 to February 29 four years on', function() {
            Assert.equal(
                addYears(at('2024-02-29T13:00:00.000Z'), 4, { timeZone: 'UTC' }).toISOString(),
                '2028-02-29T13:00:00.000Z',
            );
        });

        Test.case('subtracting years is adding the negation', function() {
            const leapDay = at('2024-02-29T13:00:00.000Z');
            Assert.equal(subtractYears(leapDay, 1, { timeZone: 'UTC' }), addYears(leapDay, -1, { timeZone: 'UTC' }));
        });

        Test.table(
            'endOfMonth reaches the last millisecond of the month',
            [
                {
                    name: 'February in a year without a leap day',
                    from: '2026-02-10T08:00:00.000Z',
                    to: '2026-02-28T23:59:59.999Z',
                },
                { name: 'February in a leap year', from: '2024-02-01T00:00:00.000Z', to: '2024-02-29T23:59:59.999Z' },
                { name: 'February in 2100', from: '2100-02-15T00:00:00.000Z', to: '2100-02-28T23:59:59.999Z' },
                { name: 'December', from: '2025-12-31T00:00:00.000Z', to: '2025-12-31T23:59:59.999Z' },
                { name: 'April, of 30 days', from: '2026-04-30T23:59:59.998Z', to: '2026-04-30T23:59:59.999Z' },
                {
                    name: 'a month from its own last millisecond',
                    from: '2026-01-31T23:59:59.999Z',
                    to: '2026-01-31T23:59:59.999Z',
                },
                {
                    name: 'the next month one millisecond later',
                    from: '2026-02-01T00:00:00.000Z',
                    to: '2026-02-28T23:59:59.999Z',
                },
            ],
            function(testContext, row) {
                Assert.equal(endOfMonth(at(row.from), { timeZone: 'UTC' }).toISOString(), row.to);
            },
        );

        Test.table(
            'getLastDayOfMonth reads how many days a month has',
            [
                { name: 'February 2026', from: '2026-02-28T23:59:59.999Z', lastDay: 28 },
                { name: 'February 2024', from: '2024-02-01T00:00:00.000Z', lastDay: 29 },
                { name: 'February 2000, a century leap year', from: '2000-02-01T00:00:00.000Z', lastDay: 29 },
                { name: 'February 2100', from: '2100-02-01T00:00:00.000Z', lastDay: 28 },
                { name: 'June', from: '2026-06-17T12:00:00.000Z', lastDay: 30 },
                { name: 'December', from: '2026-12-31T23:59:59.999Z', lastDay: 31 },
            ],
            function(testContext, row) {
                Assert.equal(getLastDayOfMonth(at(row.from), { timeZone: 'UTC' }), row.lastDay);
            },
        );

        Test.case('reads a year below 100 as itself, not as one in the 1900s', function() {
            // Date.UTC reads a year below 100 as 1900 more, so the answers must stay in year 4, a leap year.
            const yearFour = new Date(0);
            yearFour.setUTCFullYear(4, 1, 10);
            Assert.equal(getLastDayOfMonth(yearFour, { timeZone: 'UTC' }), 29);
            Assert.equal(endOfMonth(yearFour, { timeZone: 'UTC' }).getUTCFullYear(), 4);
            Assert.equal(addMonths(yearFour, 1, { timeZone: 'UTC' }).getUTCFullYear(), 4);
        });

        Test.case('startOfDay and endOfDay bound the day', function() {
            const moment = at('2026-06-17T21:45:30.500Z');
            Assert.equal(startOfDay(moment, { timeZone: 'UTC' }).toISOString(), '2026-06-17T00:00:00.000Z');
            Assert.equal(endOfDay(moment, { timeZone: 'UTC' }).toISOString(), '2026-06-17T23:59:59.999Z');
        });

        Test.case('atTimeOfDay moves the time and keeps the day', function() {
            Assert.equal(
                atTimeOfDay(at('2026-06-17T23:59:59.999Z'), { hours: 13 }, { timeZone: 'UTC' }).toISOString(),
                '2026-06-17T13:00:00.000Z',
            );
            Assert.equal(
                atTimeOfDay(
                    at('2026-06-17T00:00:00.000Z'),
                    { hours: 12, minutes: 55, seconds: 30, milliseconds: 250 },
                    { timeZone: 'UTC' },
                ).toISOString(),
                '2026-06-17T12:55:30.250Z',
            );
        });

        Test.table(
            'differenceInDays and isSameDay count the calendar days between, whatever the time of day',
            [
                {
                    name: 'one millisecond across midnight',
                    later: '2026-06-18T00:00:00.000Z',
                    earlier: '2026-06-17T23:59:59.999Z',
                    days: 1,
                },
                {
                    name: 'nearly a whole day within one day',
                    later: '2026-06-17T23:59:59.999Z',
                    earlier: '2026-06-17T00:00:00.000Z',
                    days: 0,
                },
                {
                    name: 'across February 29',
                    later: '2024-03-01T00:00:00.000Z',
                    earlier: '2024-02-28T23:00:00.000Z',
                    days: 2,
                },
                {
                    name: 'across February 28 in a year without',
                    later: '2026-03-01T00:00:00.000Z',
                    earlier: '2026-02-28T23:00:00.000Z',
                    days: 1,
                },
                {
                    name: 'across December 31',
                    later: '2026-01-01T13:00:00.000Z',
                    earlier: '2025-12-31T13:00:00.000Z',
                    days: 1,
                },
                {
                    name: 'a whole leap year',
                    later: '2025-01-01T00:00:00.000Z',
                    earlier: '2024-01-01T23:59:59.999Z',
                    days: 366,
                },
                { name: 'backwards', later: '2026-06-17T00:00:00.000Z', earlier: '2026-06-20T23:00:00.000Z', days: -3 },
            ],
            function(testContext, row) {
                Assert.equal(differenceInDays(at(row.later), at(row.earlier), { timeZone: 'UTC' }), row.days);
                Assert.equal(isSameDay(at(row.later), at(row.earlier), { timeZone: 'UTC' }), row.days === 0);
            },
        );
    });

    Test.group('in the zone in effect', function() {
        Test.case('reads the calendar of the zone the work runs under', function() {
            // 03:00 UTC on January 15 is still the evening of January 14 in Denver.
            const moment = at('2025-01-15T03:00:00.000Z');
            const answered = inZone('America/Denver', function() {
                return {
                    startOfDay: startOfDay(moment).toISOString(),
                    endOfDay: endOfDay(moment).toISOString(),
                    isSameDayAsNoonOnTheFourteenth: isSameDay(moment, at('2025-01-14T19:00:00.000Z')),
                    daysSinceNoonOnTheFourteenth: differenceInDays(moment, at('2025-01-14T19:00:00.000Z')),
                };
            });
            Assert.equal(answered, {
                startOfDay: '2025-01-14T07:00:00.000Z',
                endOfDay: '2025-01-15T06:59:59.999Z',
                isSameDayAsNoonOnTheFourteenth: true,
                daysSinceNoonOnTheFourteenth: 0,
            });
        });

        Test.case('a zone the options name beats the zone in effect', function() {
            const moment = at('2025-01-15T03:00:00.000Z');
            const answered = inZone('America/Denver', function() {
                return {
                    startOfDay: startOfDay(moment, { timeZone: 'UTC' }).toISOString(),
                    differenceInDays: differenceInDays(moment, at('2025-01-14T19:00:00.000Z'), { timeZone: 'UTC' }),
                    tokyoStartOfDay: startOfDay(moment, { timeZone: 'Asia/Tokyo' }).toISOString(),
                };
            });
            Assert.equal(answered, {
                startOfDay: '2025-01-15T00:00:00.000Z',
                differenceInDays: 1,
                tokyoStartOfDay: '2025-01-14T15:00:00.000Z',
            });
        });

        Test.case('a zone the options name answers what that zone in effect answers', function() {
            const moments = sweptMoments(2026, 2026);
            const named = moments.map(function(moment) {
                return [
                    startOfWeek(moment, { timeZone: 'America/Denver' }).getTime(),
                    addMonths(moment, 1, { timeZone: 'America/Denver' }).getTime(),
                    endOfMonth(moment, { timeZone: 'America/Denver' }).getTime(),
                    getWeek(moment, { timeZone: 'America/Denver' }),
                ];
            });
            const inEffect = inZone('America/Denver', function() {
                return moments.map(function(moment) {
                    return [
                        startOfWeek(moment).getTime(),
                        addMonths(moment, 1).getTime(),
                        endOfMonth(moment).getTime(),
                        getWeek(moment),
                    ];
                });
            });
            Assert.equal(named, inEffect);
        });

        Test.table(
            'answers on the zone calendar where it differs from UTC',
            [
                {
                    // Saturday evening June 13 in Denver is already Sunday June 14 in UTC.
                    name: 'the start of a week',
                    call: () => startOfWeek(at('2026-06-14T03:00:00.000Z')).toISOString(),
                    inDenver: '2026-06-07T06:00:00.000Z',
                    inUtc: '2026-06-14T00:00:00.000Z',
                },
                {
                    // Sunday December 28 in Denver closes 2025's week 52; Monday December 29 in UTC opens 2026's week 1.
                    name: 'the ISO week',
                    call: () => getWeek(at('2025-12-29T03:00:00.000Z')),
                    inDenver: 52,
                    inUtc: 1,
                },
                {
                    // February 28 in Denver plus a month is March 28; March 1 in UTC plus a month is April 1.
                    name: 'a month on',
                    call: () => addMonths(at('2026-03-01T03:00:00.000Z'), 1).toISOString(),
                    inDenver: '2026-03-29T02:00:00.000Z',
                    inUtc: '2026-04-01T03:00:00.000Z',
                },
                {
                    name: 'the end of the month',
                    call: () => endOfMonth(at('2026-03-01T03:00:00.000Z')).toISOString(),
                    inDenver: '2026-03-01T06:59:59.999Z',
                    inUtc: '2026-03-31T23:59:59.999Z',
                },
                {
                    name: 'whether it is the last day of its month',
                    call: () => isLastDayOfMonth(at('2026-03-01T03:00:00.000Z')),
                    inDenver: true,
                    inUtc: false,
                },
                {
                    // Kolkata is 5:30 ahead, so its hours start at half past in UTC.
                    name: 'the start of an hour, in Kolkata',
                    call: () => startOfHour(at('2026-06-17T08:10:00.000Z'), { timeZone: 'Asia/Kolkata' }).toISOString(),
                    inDenver: '2026-06-17T07:30:00.000Z',
                    inUtc: '2026-06-17T07:30:00.000Z',
                },
            ],
            function(testContext, row) {
                Assert.equal(inZone<unknown>('America/Denver', row.call), row.inDenver);
                Assert.equal(row.call(), row.inUtc, 'the test environment runs in UTC');
            },
        );

        Test.case('startOfToday and endOfToday read today in the zone from the clock in effect', function(testContext) {
            testContext.clock.startAt(at('2025-01-15T03:00:00.000Z').getTime());
            const answered = runWithClock(testContext.clock, function() {
                return inZone('America/Denver', function() {
                    return [startOfToday().toISOString(), endOfToday().toISOString()];
                });
            });
            Assert.equal(answered, ['2025-01-14T07:00:00.000Z', '2025-01-15T06:59:59.999Z']);
        });
    });

    Test.group('across daylight saving time', function() {
        Test.case('a wall time Denver skips in March moves forward past the gap', function() {
            // Denver springs forward at 02:00 MST on March 8 2026, to 03:00 MDT, so 02:30 never happens.
            const midnight = at('2026-03-08T07:00:00.000Z');
            const answered = inZone('America/Denver', function() {
                return {
                    halfPastTwo: atTimeOfDay(midnight, { hours: 2, minutes: 30 }).toISOString(),
                    dayAfterHalfPastTwo: addDays(at('2026-03-07T09:30:00.000Z'), 1).toISOString(),
                };
            });
            Assert.equal(answered, {
                // 03:30 MDT, as far past the gap as 02:30 was into it.
                halfPastTwo: '2026-03-08T09:30:00.000Z',
                dayAfterHalfPastTwo: '2026-03-08T09:30:00.000Z',
            });
        });

        Test.case('a wall time Denver repeats in November takes the earlier moment', function() {
            // Denver falls back at 02:00 MDT on November 1 2026, to 01:00 MST, so 01:30 happens twice.
            const midnight = at('2026-11-01T06:00:00.000Z');
            const answered = inZone('America/Denver', function() {
                return {
                    halfPastOne: atTimeOfDay(midnight, { hours: 1, minutes: 30 }).toISOString(),
                    dayAfterHalfPastOne: addDays(at('2026-10-31T07:30:00.000Z'), 1).toISOString(),
                };
            });
            Assert.equal(answered, {
                // 01:30 MDT, an hour before 01:30 MST.
                halfPastOne: '2026-11-01T07:30:00.000Z',
                dayAfterHalfPastOne: '2026-11-01T07:30:00.000Z',
            });
        });

        Test.case('a day across a change is 23 or 25 hours long, and counts as one', function() {
            const answered = inZone('America/Denver', function() {
                const springStart = startOfDay(at('2026-03-08T18:00:00.000Z'));
                const springEnd = endOfDay(at('2026-03-08T18:00:00.000Z'));
                const autumnStart = startOfDay(at('2026-11-01T18:00:00.000Z'));
                const autumnEnd = endOfDay(at('2026-11-01T18:00:00.000Z'));
                return {
                    springHours: (springEnd.getTime() + 1 - springStart.getTime()) / 3_600_000,
                    autumnHours: (autumnEnd.getTime() + 1 - autumnStart.getTime()) / 3_600_000,
                    springDays: differenceInDays(at('2026-03-09T05:00:00.000Z'), at('2026-03-08T06:00:00.000Z')),
                    autumnDays: differenceInDays(at('2026-11-02T06:00:00.000Z'), at('2026-11-01T05:00:00.000Z')),
                    weekAcrossSpring: addWeeks(at('2026-03-04T19:00:00.000Z'), 1).toISOString(),
                };
            });
            Assert.equal(answered, {
                springHours: 23,
                autumnHours: 25,
                springDays: 1,
                autumnDays: 1,
                // Noon MST a week on is noon MDT, an hour earlier in UTC.
                weekAcrossSpring: '2026-03-11T18:00:00.000Z',
            });
        });

        Test.case('the start and end of an hour Denver repeats belong to that hour, not the first one', function() {
            const answered = inZone('America/Denver', function() {
                return {
                    firstStart: startOfHour(at('2026-11-01T07:30:00.000Z')).toISOString(),
                    firstEnd: endOfHour(at('2026-11-01T07:30:00.000Z')).toISOString(),
                    secondStart: startOfHour(at('2026-11-01T08:30:00.000Z')).toISOString(),
                    secondEnd: endOfHour(at('2026-11-01T08:30:00.000Z')).toISOString(),
                    secondMinute: startOfMinute(at('2026-11-01T08:30:45.000Z')).toISOString(),
                    secondNoDays: addDays(at('2026-11-01T08:30:00.000Z'), 0).toISOString(),
                };
            });
            Assert.equal(answered, {
                firstStart: '2026-11-01T07:00:00.000Z',
                firstEnd: '2026-11-01T07:59:59.999Z',
                secondStart: '2026-11-01T08:00:00.000Z',
                secondEnd: '2026-11-01T08:59:59.999Z',
                secondMinute: '2026-11-01T08:30:00.000Z',
                secondNoDays: '2026-11-01T08:30:00.000Z',
            });
        });

        Test.case('a half hour Lord Howe skips in October moves forward past the gap', function() {
            // Lord Howe springs forward at 02:00 on October 4 2026, from 10:30 ahead of UTC to 11 ahead, to 02:30.
            const midnight = at('2026-10-03T13:30:00.000Z');
            const answered = inZone('Australia/Lord_Howe', function() {
                return {
                    quarterPastTwo: atTimeOfDay(midnight, { hours: 2, minutes: 15 }).toISOString(),
                    dayHours: (endOfDay(midnight).getTime() + 1 - startOfDay(midnight).getTime()) / 3_600_000,
                };
            });
            Assert.equal(answered, {
                // 02:45, as far past the gap as 02:15 was into it.
                quarterPastTwo: '2026-10-03T15:45:00.000Z',
                dayHours: 23.5,
            });
        });

        Test.case('a half hour Lord Howe repeats in April takes the earlier moment', function() {
            // Lord Howe falls back at 02:00 on April 5 2026, from 11 ahead of UTC to 10:30 ahead, to 01:30.
            const midnight = at('2026-04-04T13:00:00.000Z');
            const answered = inZone('Australia/Lord_Howe', function() {
                return {
                    quarterToTwo: atTimeOfDay(midnight, { hours: 1, minutes: 45 }).toISOString(),
                    dayHours: (endOfDay(midnight).getTime() + 1 - startOfDay(midnight).getTime()) / 3_600_000,
                    secondEndOfHour: endOfHour(at('2026-04-04T15:15:00.000Z')).toISOString(),
                };
            });
            Assert.equal(answered, {
                // 01:45 at 11 ahead, half an hour before 01:45 at 10:30 ahead.
                quarterToTwo: '2026-04-04T14:45:00.000Z',
                dayHours: 24.5,
                // The second 01:45 ends its hour at 01:59:59.999 at 10:30 ahead.
                secondEndOfHour: '2026-04-04T15:29:59.999Z',
            });
        });
    });

    Test.group('every billing site', function() {
        Test.case('answers what the hand-written code answers, for every moment swept', function() {
            // Eight years, two of them leap years, each day at its edges and either side of the billing hour.
            const moments = sweptMoments(2023, 2030);
            for(const site of UtcBillingSites) {
                Assert.equal(moments.map(site.reproduced), moments.map(site.handWritten), site.name);
            }
        });

        Test.case('answers what the zone in effect answers when it is UTC, as here', function() {
            const anchor = at('2026-06-17T13:00:00.000Z');
            for(const moment of sweptMoments(2023, 2030)) {
                Assert.equal(addMonths(moment, 1, { timeZone: 'UTC' }), addMonths(moment, 1));
                Assert.equal(addMonths(moment, -13, { timeZone: 'UTC' }), addMonths(moment, -13));
                Assert.equal(endOfMonth(moment, { timeZone: 'UTC' }), endOfMonth(moment));
                Assert.equal(differenceInDays(moment, anchor, { timeZone: 'UTC' }), differenceInDays(moment, anchor));
            }
        });

        Test.case('answers alike with UTC named, whatever zone the work runs under', function() {
            const inUtc = utcAnswersInZone(childFirstYear, childLastYear);
            const inDenver = inZone('America/Denver', function() {
                return utcAnswersInZone(childFirstYear, childLastYear);
            });
            Assert.equal(inDenver, inUtc);
        });
    });

    Test.group('in a machine zone other than UTC', function() {
        Test.case('this process runs in UTC, so the children are the ones in another zone', function() {
            const inUtc = utcAnswersInZone(childFirstYear, childLastYear);
            Assert.equal(inUtc.offsetsInMinutes, [0, 0]);
            Assert.equal(inUtc.localSitesThatDisagree, []);
        });

        Test.table(
            'answers as it does in UTC, where the hand-written code reading the local calendar does not',
            zones,
            function(testContext, zone) {
                const script =
                    `import { utcAnswersInZone } from ${encodeJson(utcBillingSitesModule)};\n` +
                    'process.stdout.write(JSON.stringify(' +
                    `utcAnswersInZone(${String(childFirstYear)}, ${String(childLastYear)})));\n`;
                const result = Program.run(
                    Process.runtimePath(),
                    ['--import', 'tsx', '--input-type=module', '--eval', script],
                    {
                        environmentChanges: { TZ: zone.name },
                        timeoutInMilliseconds: 60_000,
                        // Two years of answers for every site run past the default bound of 1 MiB.
                        maximumOutputBytes: Infinity,
                    },
                );

                Assert.succeeded(result);
                Assert.equal(decodeJsonOrThrow(result.standardOutput, `the answers in ${zone.name}`), {
                    // What this process, in UTC, answers, against which the child's answers are held.
                    ...utcAnswersInZone(childFirstYear, childLastYear),
                    offsetsInMinutes: zone.offsetsInMinutes,
                    // The sites written with local setters give another answer here, which is what makes them
                    // right only in a Worker, and is why the reproduced answers above are the ones to move to.
                    localSitesThatDisagree: UtcBillingSites.filter(function(site) {
                        return site.readsLocalZone;
                    }).map(function(site) {
                        return site.name;
                    }),
                });
            },
        );
    });

    Test.group('defects', function() {
        Test.table(
            'throws a RangeError naming the function',
            [
                {
                    name: 'an invalid Date',
                    call: () => addDays(new Date(Number.NaN), 1),
                    message: /addDays takes a valid Date/u,
                },
                {
                    name: 'an invalid Date in a zone other than UTC',
                    call: () => startOfDay(new Date(Number.NaN), { timeZone: 'America/Denver' }),
                    message: /startOfDay takes a valid Date/u,
                },
                {
                    name: 'a fraction of a day',
                    call: () => addDays(at('2026-01-31T13:00:00.000Z'), 1.5),
                    message: /addDays takes a whole number amount, and was handed 1.5/u,
                },
                {
                    name: 'a fraction of a week',
                    call: () => addWeeks(at('2026-01-31T13:00:00.000Z'), 0.5),
                    message: /addWeeks takes a whole number amount/u,
                },
                {
                    name: 'a fraction of a month',
                    call: () => addMonths(at('2026-01-31T13:00:00.000Z'), 0.5),
                    message: /addMonths takes a whole number amount/u,
                },
                {
                    name: 'an infinite number of years',
                    call: () => addYears(at('2026-01-31T13:00:00.000Z'), Infinity),
                    message: /addYears takes a whole number amount/u,
                },
                {
                    name: 'an hour past the day',
                    call: () => atTimeOfDay(at('2026-01-31T13:00:00.000Z'), { hours: 24 }),
                    message: /atTimeOfDay takes hours as a whole number from 0 to 23/u,
                },
                {
                    name: 'a negative minute',
                    call: () => atTimeOfDay(at('2026-01-31T13:00:00.000Z'), { hours: 13, minutes: -1 }),
                    message: /atTimeOfDay takes minutes/u,
                },
                {
                    name: 'a week starting on no weekday',
                    call: () => startOfWeek(at('2026-01-31T13:00:00.000Z'), { weekStartsOn: 7 }),
                    message: /startOfWeek takes weekStartsOn as a whole number from 0 to 6/u,
                },
                {
                    name: 'an invalid Date to end a month',
                    call: () => endOfMonth(new Date(Number.NaN)),
                    message: /endOfMonth takes a valid Date/u,
                },
                {
                    name: 'an invalid Date to count days from',
                    call: () => differenceInDays(at('2026-01-31T13:00:00.000Z'), new Date(Number.NaN)),
                    message: /differenceInDays takes a valid Date/u,
                },
            ],
            function(testContext, row) {
                Assert.throws(row.call, { name: 'RangeError', message: row.message });
            },
        );
    });

    Test.case('loads nothing built into Node beyond what the environment loads, so a Worker loads it', function() {
        const environmentReaches = builtinImportsReachedFrom(nexusRoot, 'source/environment/Environment.ts').map(
            builtinImportText,
        );
        const timeMathReaches = builtinImportsReachedFrom(nexusRoot, 'source/time/TimeMath.ts').map(builtinImportText);
        Assert.empty(
            timeMathReaches.filter(function(reached) {
                return !environmentReaches.includes(reached);
            }),
            'TimeMath.ts is date arithmetic for a Worker too, so it may load only what the environment itself loads',
        );
    });
});
