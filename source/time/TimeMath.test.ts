// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import {
    addDays,
    addHours,
    addMilliseconds,
    addMinutes,
    addMonths,
    addQuarters,
    addWeeks,
    addYears,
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
    endOfWeek,
    endOfYear,
    getLastDayOfMonth,
    getWeek,
    isLastDayOfMonth,
    isSameDay,
    startOfDay,
    startOfHour,
    startOfMinute,
    startOfMonth,
    startOfQuarter,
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
            ],
            function(testContext, row) {
                const original = new Date(2026, 2, 15, 13, 45, 30, 500);
                const before = original.getTime();

                row.operation(original);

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
            Assert.equal(startOfWeek(wednesday, 1), new Date(2026, 5, 15, 0, 0, 0, 0));
        });

        Test.case('wraps backwards when the day sits before the start of its week', function() {
            // Sunday with a Monday-start week belongs to the week that began six days earlier,
            // which is the branch the `day < weekStartsOn` term exists for.
            const sunday = new Date(2026, 5, 14);
            Assert.equal(startOfWeek(sunday, 1), new Date(2026, 5, 8, 0, 0, 0, 0));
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
            const monday = startOfWeek(new Date(2026, 5, 17), 1);
            const sunday = addDays(monday, 6);
            Assert.equal(getWeek(sunday), getWeek(monday));
        });

        Test.case('rolls a late-December day into the previous year s last week when it belongs there', function() {
            // January 1 2026 is a Thursday, so 2025-12-29 starts an ISO week that
            // already belongs to 2026 rather than to the tail of 2025.
            Assert.equal(getWeek(new Date(2025, 11, 29)), 1);
        });
    });
});
