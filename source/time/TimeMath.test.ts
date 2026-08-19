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
describe('TimeMath', function () {
    describe('immutability', function () {
        /*
         * One case per family rather than per function, since within a family they delegate:
         * subtract negates and calls add, and the end-of helpers build on the start-of ones.
         */
        const cases: [string, (date: Date) => Date][] = [
            ['addMilliseconds', (date) => addMilliseconds(date, 5)],
            ['addMinutes', (date) => addMinutes(date, 5)],
            ['addHours', (date) => addHours(date, 5)],
            ['addDays', (date) => addDays(date, 5)],
            ['addWeeks', (date) => addWeeks(date, 5)],
            ['addMonths', (date) => addMonths(date, 5)],
            ['addQuarters', (date) => addQuarters(date, 5)],
            ['addYears', (date) => addYears(date, 5)],
            ['subtractDays', (date) => subtractDays(date, 5)],
            ['subtractMonths', (date) => subtractMonths(date, 5)],
            ['startOfDay', (date) => startOfDay(date)],
            ['startOfWeek', (date) => startOfWeek(date)],
            ['startOfMonth', (date) => startOfMonth(date)],
            ['endOfDay', (date) => endOfDay(date)],
            ['endOfMonth', (date) => endOfMonth(date)],
        ];

        it.each(cases)('%s leaves its input alone', function (_name, operation) {
            const original = new Date(2026, 2, 15, 13, 45, 30, 500);
            const before = original.getTime();

            operation(original);

            expect(original.getTime()).toBe(before);
        });

        it('returns a new Date rather than the one passed in', function () {
            const original = new Date(2026, 2, 15);
            expect(addDays(original, 0)).not.toBe(original);
            expect(startOfDay(original)).not.toBe(original);
        });
    });

    describe('addMonths', function () {
        it('clamps to the last day when the target month is shorter', function () {
            // The case setMonth gets wrong on its own: it would roll to March 3.
            expect(addMonths(new Date(2026, 0, 31), 1)).toEqual(new Date(2026, 1, 28));
        });

        it('clamps to February 29 in a leap year', function () {
            expect(addMonths(new Date(2024, 0, 31), 1)).toEqual(new Date(2024, 1, 29));
        });

        it('keeps the day when the target month is long enough', function () {
            expect(addMonths(new Date(2026, 0, 15), 1)).toEqual(new Date(2026, 1, 15));
        });

        it('crosses a year boundary', function () {
            expect(addMonths(new Date(2026, 11, 15), 1)).toEqual(new Date(2027, 0, 15));
        });

        it('returns an equal date for an amount of zero', function () {
            const date = new Date(2026, 0, 31, 9, 30);
            expect(addMonths(date, 0)).toEqual(date);
        });

        it('clamps going backwards too', function () {
            expect(addMonths(new Date(2026, 2, 31), -1)).toEqual(new Date(2026, 1, 28));
        });
    });

    describe('subtract mirrors add', function () {
        const date = new Date(2026, 5, 15, 12, 0, 0);

        it.each([
            ['milliseconds', addMilliseconds, subtractMilliseconds],
            ['minutes', addMinutes, subtractMinutes],
            ['hours', addHours, subtractHours],
            ['days', addDays, subtractDays],
            ['weeks', addWeeks, subtractWeeks],
            ['months', addMonths, subtractMonths],
            ['quarters', addQuarters, subtractQuarters],
            ['years', addYears, subtractYears],
        ] as [string, (date: Date, amount: number) => Date, (date: Date, amount: number) => Date][])(
            'subtracting %s equals adding the negation',
            function (_unit, add, subtract) {
                expect(subtract(date, 3)).toEqual(add(date, -3));
            },
        );
    });

    describe('addWeeks and addQuarters compose', function () {
        it('a week is seven days', function () {
            const date = new Date(2026, 5, 15);
            expect(addWeeks(date, 2)).toEqual(addDays(date, 14));
        });

        it('a quarter is three months', function () {
            const date = new Date(2026, 0, 15);
            expect(addQuarters(date, 2)).toEqual(addMonths(date, 6));
        });
    });

    describe('startOf', function () {
        const date = new Date(2026, 5, 17, 13, 45, 30, 500);

        it('startOfMinute zeroes seconds and milliseconds', function () {
            expect(startOfMinute(date)).toEqual(new Date(2026, 5, 17, 13, 45, 0, 0));
        });

        it('startOfHour zeroes minutes downward', function () {
            expect(startOfHour(date)).toEqual(new Date(2026, 5, 17, 13, 0, 0, 0));
        });

        it('startOfDay zeroes the whole time', function () {
            expect(startOfDay(date)).toEqual(new Date(2026, 5, 17, 0, 0, 0, 0));
        });

        it('startOfMonth goes to the first', function () {
            expect(startOfMonth(date)).toEqual(new Date(2026, 5, 1, 0, 0, 0, 0));
        });

        it('startOfQuarter goes to the quarter s first month', function () {
            // June sits in the second quarter, which begins in April.
            expect(startOfQuarter(date)).toEqual(new Date(2026, 3, 1, 0, 0, 0, 0));
        });

        it('startOfYear goes to January first', function () {
            expect(startOfYear(date)).toEqual(new Date(2026, 0, 1, 0, 0, 0, 0));
        });
    });

    describe('startOfWeek', function () {
        // 2026-06-17 is a Wednesday.
        const wednesday = new Date(2026, 5, 17, 13, 45);

        it('defaults to Sunday', function () {
            expect(startOfWeek(wednesday)).toEqual(new Date(2026, 5, 14, 0, 0, 0, 0));
        });

        it('honours a Monday start', function () {
            expect(startOfWeek(wednesday, 1)).toEqual(new Date(2026, 5, 15, 0, 0, 0, 0));
        });

        it('wraps backwards when the day sits before the start of its week', function () {
            // Sunday with a Monday-start week belongs to the week that began six days earlier,
            // which is the branch the `day < weekStartsOn` term exists for.
            const sunday = new Date(2026, 5, 14);
            expect(startOfWeek(sunday, 1)).toEqual(new Date(2026, 5, 8, 0, 0, 0, 0));
        });

        it('is idempotent', function () {
            const once = startOfWeek(wednesday);
            expect(startOfWeek(once)).toEqual(once);
        });
    });

    describe('endOf', function () {
        const date = new Date(2026, 5, 17, 13, 45, 30, 500);

        it('endOfMinute reaches the last millisecond', function () {
            expect(endOfMinute(date)).toEqual(new Date(2026, 5, 17, 13, 45, 59, 999));
        });

        it('endOfHour reaches the last millisecond', function () {
            expect(endOfHour(date)).toEqual(new Date(2026, 5, 17, 13, 59, 59, 999));
        });

        it('endOfDay reaches the last millisecond', function () {
            expect(endOfDay(date)).toEqual(new Date(2026, 5, 17, 23, 59, 59, 999));
        });

        it('endOfMonth lands on the real last day', function () {
            expect(endOfMonth(new Date(2026, 1, 10))).toEqual(new Date(2026, 1, 28, 23, 59, 59, 999));
        });

        it('endOfMonth knows about leap years', function () {
            expect(endOfMonth(new Date(2024, 1, 10))).toEqual(new Date(2024, 1, 29, 23, 59, 59, 999));
        });

        it('endOfQuarter lands on the quarter s last day', function () {
            expect(endOfQuarter(date)).toEqual(new Date(2026, 5, 30, 23, 59, 59, 999));
        });

        it('endOfYear lands on December 31', function () {
            expect(endOfYear(date)).toEqual(new Date(2026, 11, 31, 23, 59, 59, 999));
        });

        it('endOfWeek is six days after startOfWeek', function () {
            expect(endOfWeek(date)).toEqual(new Date(2026, 5, 20, 23, 59, 59, 999));
        });
    });

    describe('difference', function () {
        it('counts seconds', function () {
            expect(differenceInSeconds(new Date(2026, 0, 1, 0, 0, 30), new Date(2026, 0, 1, 0, 0, 0))).toBe(30);
        });

        it('counts minutes', function () {
            expect(differenceInMinutes(new Date(2026, 0, 1, 0, 30), new Date(2026, 0, 1, 0, 0))).toBe(30);
        });

        it('counts hours', function () {
            expect(differenceInHours(new Date(2026, 0, 1, 12), new Date(2026, 0, 1, 0))).toBe(12);
        });

        it('counts days', function () {
            expect(differenceInDays(new Date(2026, 0, 11), new Date(2026, 0, 1))).toBe(10);
        });

        it('counts weeks', function () {
            expect(differenceInWeeks(new Date(2026, 0, 15), new Date(2026, 0, 1))).toBe(2);
        });

        it('counts months', function () {
            expect(differenceInMonths(new Date(2026, 6, 1), new Date(2026, 0, 1))).toBe(6);
        });

        it('counts quarters', function () {
            expect(differenceInQuarters(new Date(2026, 6, 1), new Date(2026, 0, 1))).toBe(2);
        });

        it('counts years', function () {
            expect(differenceInYears(new Date(2029, 0, 1), new Date(2026, 0, 1))).toBe(3);
        });

        it('goes negative when the later date comes second', function () {
            expect(differenceInDays(new Date(2026, 0, 1), new Date(2026, 0, 11))).toBe(-10);
        });

        it('reads zero for the same instant', function () {
            const date = new Date(2026, 0, 1, 12, 30);
            expect(differenceInSeconds(date, date)).toBe(0);
        });
    });

    describe('isSameDay', function () {
        it('is true across different times on one day', function () {
            expect(isSameDay(new Date(2026, 5, 17, 0, 0), new Date(2026, 5, 17, 23, 59))).toBe(true);
        });

        it('is false one millisecond into the next day', function () {
            expect(isSameDay(new Date(2026, 5, 17, 23, 59, 59, 999), new Date(2026, 5, 18, 0, 0, 0, 0))).toBe(false);
        });

        it('is false for the same day number in different months', function () {
            expect(isSameDay(new Date(2026, 5, 17), new Date(2026, 6, 17))).toBe(false);
        });

        it('is false for the same day in different years', function () {
            expect(isSameDay(new Date(2026, 5, 17), new Date(2027, 5, 17))).toBe(false);
        });
    });

    describe('getLastDayOfMonth and isLastDayOfMonth', function () {
        it.each([
            [0, 31],
            [1, 28],
            [3, 30],
            [11, 31],
        ])('month index %i has %i days in 2026', function (month, expected) {
            expect(getLastDayOfMonth(new Date(2026, month, 1))).toBe(expected);
        });

        it('reports 29 for February in a leap year', function () {
            expect(getLastDayOfMonth(new Date(2024, 1, 1))).toBe(29);
        });

        it('reports 28 for a century year that is not a leap year', function () {
            // 1900 is divisible by 100 but not 400, so it is not a leap year.
            expect(getLastDayOfMonth(new Date(1900, 1, 1))).toBe(28);
        });

        it('reports 29 for a year divisible by 400', function () {
            expect(getLastDayOfMonth(new Date(2000, 1, 1))).toBe(29);
        });

        it('isLastDayOfMonth agrees with getLastDayOfMonth', function () {
            expect(isLastDayOfMonth(new Date(2026, 1, 28))).toBe(true);
            expect(isLastDayOfMonth(new Date(2026, 1, 27))).toBe(false);
            expect(isLastDayOfMonth(new Date(2024, 1, 29))).toBe(true);
        });
    });

    describe('getWeek', function () {
        it('reads week 1 for January 4, which is always in week 1', function () {
            expect(getWeek(new Date(2026, 0, 4))).toBe(1);
        });

        it('counts forward through the year', function () {
            expect(getWeek(new Date(2026, 0, 11))).toBe(2);
        });

        it('is stable across a single week', function () {
            // The Monday and the Sunday of one ISO week read the same number.
            const monday = startOfWeek(new Date(2026, 5, 17), 1);
            const sunday = addDays(monday, 6);
            expect(getWeek(sunday)).toBe(getWeek(monday));
        });

        it('rolls a late-December day into the previous year s last week when it belongs there', function () {
            // January 1 2026 is a Thursday, so 2025-12-29 starts an ISO week that
            // already belongs to 2026 rather than to the tail of 2025.
            expect(getWeek(new Date(2025, 11, 29))).toBe(1);
        });
    });
});
