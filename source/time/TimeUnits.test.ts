// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';
import {
    atInSecondsFromDate,
    dateFromAtInSeconds,
    DateIntervalKind,
    dateToISOStringWithTimezone,
    dateWithInterval,
    MillisecondsPerDay,
    MillisecondsPerHour,
    MillisecondsPerMinute,
    MillisecondsPerSecond,
    millisecondsToDayDisplay,
    millisecondsToMinutes,
} from '@nexus/source/time/TimeUnits';

const intervalBaseDate = new Date('2023-06-15T12:30:45.123Z');

Test.group('Time', function() {
    Test.group('Constants', function() {
        Test.case('has correct time constants', function() {
            Assert.equal(MillisecondsPerSecond, 1000);
            Assert.equal(MillisecondsPerMinute, 60 * 1000);
            Assert.equal(MillisecondsPerHour, 60 * 60 * 1000);
            Assert.equal(MillisecondsPerDay, 24 * 60 * 60 * 1000);
        });
    });

    Test.group('atInSecondsFromDate', function() {
        Test.case('converts Date to Unix timestamp', function() {
            const date = new Date('2023-01-01T00:00:00.000Z');
            const atInSeconds = atInSecondsFromDate(date);
            Assert.equal(atInSeconds, 1672531200); // Unix timestamp for 2023-01-01T00:00:00.000Z
        });

        Test.case('handles dates with milliseconds correctly', function() {
            const date = new Date('2023-01-01T00:00:00.500Z');
            const atInSeconds = atInSecondsFromDate(date);
            Assert.equal(atInSeconds, 1672531200); // Should floor the milliseconds
        });

        Test.case('handles different dates', function() {
            const date1 = new Date('1970-01-01T00:00:00.000Z');
            const date2 = new Date('2000-01-01T00:00:00.000Z');

            Assert.equal(atInSecondsFromDate(date1), 0);
            Assert.equal(atInSecondsFromDate(date2), 946684800);
        });
    });

    Test.group('dateFromAtInSeconds', function() {
        Test.case('converts Unix timestamp to Date', function() {
            const atInSeconds = 1672531200; // 2023-01-01T00:00:00.000Z
            const date = dateFromAtInSeconds(atInSeconds);
            Assert.equal(date, new Date('2023-01-01T00:00:00.000Z'));
        });

        Test.case('returns null for null input', function() {
            Assert.equal(dateFromAtInSeconds(null), null);
        });

        Test.case('returns null for undefined input', function() {
            Assert.equal(dateFromAtInSeconds(undefined), null);
        });

        Test.case('returns null for zero', function() {
            Assert.equal(dateFromAtInSeconds(0), null);
        });

        Test.case('handles negative Unix timestamps', function() {
            const atInSeconds = -86400; // One day before epoch
            const date = dateFromAtInSeconds(atInSeconds);
            Assert.equal(date, new Date('1969-12-31T00:00:00.000Z'));
        });

        Test.case('handles large Unix timestamps', function() {
            const atInSeconds = 2147483647; // Max 32-bit signed integer
            const date = dateFromAtInSeconds(atInSeconds);
            Assert.equal(date, new Date('2038-01-19T03:14:07.000Z'));
        });
    });

    Test.group('DateInterval enum', function() {
        Test.case('has correct enum values', function() {
            Assert.equal(DateIntervalKind.Second, 'Second');
            Assert.equal(DateIntervalKind.Minute, 'Minute');
            Assert.equal(DateIntervalKind.Hour, 'Hour');
            Assert.equal(DateIntervalKind.Day, 'Day');
            Assert.equal(DateIntervalKind.Week, 'Week');
            Assert.equal(DateIntervalKind.Month, 'Month');
            Assert.equal(DateIntervalKind.Year, 'Year');
        });
    });

    Test.group('dateWithInterval', function() {
        Test.table(
            'does not mutate the input date',
            [
                { name: 'Second', interval: DateIntervalKind.Second },
                { name: 'Minute', interval: DateIntervalKind.Minute },
                { name: 'Hour', interval: DateIntervalKind.Hour },
                { name: 'Day', interval: DateIntervalKind.Day },
                { name: 'Week', interval: DateIntervalKind.Week },
                { name: 'Month', interval: DateIntervalKind.Month },
                { name: 'Quarter', interval: DateIntervalKind.Quarter },
                { name: 'Year', interval: DateIntervalKind.Year },
            ],
            function(testContext, row) {
                const input = new Date('2023-01-15T00:00:00.000Z');
                const before = input.getTime();
                const result = dateWithInterval(row.interval, 1, input);
                Assert.equal(input.getTime(), before);
                // The returned date is a distinct, advanced instant
                Assert.true(result.getTime() > before);
                Assert.notSame(result, input);
            },
        );

        Test.case('adds seconds correctly', function() {
            const result = dateWithInterval(DateIntervalKind.Second, 30, intervalBaseDate);
            Assert.equal(result.getTime(), intervalBaseDate.getTime() + 30 * MillisecondsPerSecond);
        });

        Test.case('adds minutes correctly', function() {
            const result = dateWithInterval(DateIntervalKind.Minute, 15, intervalBaseDate);
            Assert.equal(result.getTime(), intervalBaseDate.getTime() + 15 * MillisecondsPerMinute);
        });

        Test.case('adds hours correctly', function() {
            const result = dateWithInterval(DateIntervalKind.Hour, 3, intervalBaseDate);
            Assert.equal(result.getTime(), intervalBaseDate.getTime() + 3 * MillisecondsPerHour);
        });

        Test.case('adds days correctly', function() {
            const result = dateWithInterval(DateIntervalKind.Day, 7, intervalBaseDate);
            Assert.equal(result.getTime(), intervalBaseDate.getTime() + 7 * MillisecondsPerDay);
        });

        Test.case('adds weeks correctly', function() {
            const result = dateWithInterval(DateIntervalKind.Week, 2, intervalBaseDate);
            Assert.equal(result.getTime(), intervalBaseDate.getTime() + 2 * 7 * MillisecondsPerDay);
        });

        Test.case('adds months correctly', function() {
            const testDate = new Date('2023-01-15T12:00:00.000Z');
            const result = dateWithInterval(DateIntervalKind.Month, 2, testDate);
            Assert.equal(result.getMonth(), 2); // March (0-indexed)
            Assert.equal(result.getFullYear(), 2023);
        });

        Test.case('handles month overflow to next year', function() {
            const testDate = new Date('2023-11-15T12:00:00.000Z');
            const result = dateWithInterval(DateIntervalKind.Month, 3, testDate);
            Assert.equal(result.getMonth(), 1); // February (0-indexed)
            Assert.equal(result.getFullYear(), 2024);
        });

        Test.case('adds years correctly', function() {
            const testDate = new Date('2020-02-29T12:00:00.000Z'); // Leap year
            const result = dateWithInterval(DateIntervalKind.Year, 3, testDate);
            Assert.equal(result.getFullYear(), 2023);
        });

        Test.case('handles negative values', function() {
            const result = dateWithInterval(DateIntervalKind.Day, -5, intervalBaseDate);
            Assert.equal(result.getTime(), intervalBaseDate.getTime() - 5 * MillisecondsPerDay);
        });

        Test.case('uses current date when no date provided', function() {
            const beforeCall = Clock.nowAsDate();
            const result = dateWithInterval(DateIntervalKind.Second, 10);
            const afterCall = Clock.nowAsDate();

            // The result should be approximately 10 seconds after the current time
            Assert.atLeast(result.getTime(), beforeCall.getTime() + 10 * MillisecondsPerSecond);
            Assert.atMost(result.getTime(), afterCall.getTime() + 10 * MillisecondsPerSecond);
        });
    });

    Test.group('millisecondsToMinutes', function() {
        Test.case('converts milliseconds to minutes', function() {
            Assert.equal(millisecondsToMinutes(60000), 1);
            Assert.equal(millisecondsToMinutes(120000), 2);
            Assert.equal(millisecondsToMinutes(30000), 0.5);
        });

        Test.case('handles zero', function() {
            Assert.equal(millisecondsToMinutes(0), 0);
        });

        Test.case('handles fractional results', function() {
            Assert.equal(millisecondsToMinutes(90000), 1.5);
            Assert.equal(millisecondsToMinutes(45000), 0.75);
        });

        Test.case('handles large values', function() {
            Assert.equal(millisecondsToMinutes(3600000), 60); // 1 hour
            Assert.equal(millisecondsToMinutes(86400000), 1440); // 1 day
        });
    });

    Test.group('millisecondsToDayDisplay', function() {
        Test.case('returns "less than a minute" for small values', function() {
            Assert.equal(millisecondsToDayDisplay(0), 'less than a minute');
            Assert.equal(millisecondsToDayDisplay(30000), 'less than a minute');
            Assert.equal(millisecondsToDayDisplay(59999), 'less than a minute');
        });

        Test.case('displays minutes only', function() {
            Assert.equal(millisecondsToDayDisplay(60000), '1 minutes');
            Assert.equal(millisecondsToDayDisplay(300000), '5 minutes');
            Assert.equal(millisecondsToDayDisplay(3540000), '59 minutes');
        });

        Test.case('displays hours and minutes', function() {
            Assert.equal(millisecondsToDayDisplay(3600000), '1 hours');
            Assert.equal(millisecondsToDayDisplay(3660000), '1 hours, 1 minutes');
            Assert.equal(millisecondsToDayDisplay(7320000), '2 hours, 2 minutes');
        });

        Test.case('displays days, hours, and minutes', function() {
            Assert.equal(millisecondsToDayDisplay(86400000), '1 days');
            Assert.equal(millisecondsToDayDisplay(90000000), '1 days, 1 hours');
            Assert.equal(millisecondsToDayDisplay(90060000), '1 days, 1 hours, 1 minutes');
        });

        Test.case('handles multiple days', function() {
            Assert.equal(millisecondsToDayDisplay(172800000), '2 days');
            Assert.equal(millisecondsToDayDisplay(176460000), '2 days, 1 hours, 1 minutes');
        });

        Test.case('handles large values', function() {
            const sevenDays = 7 * MillisecondsPerDay + 2 * MillisecondsPerHour + 30 * MillisecondsPerMinute;
            Assert.equal(millisecondsToDayDisplay(sevenDays), '7 days, 2 hours, 30 minutes');
        });

        Test.case('floors partial units', function() {
            const almostTwoDays = 2 * MillisecondsPerDay - 1;
            Assert.equal(millisecondsToDayDisplay(almostTwoDays), '1 days, 23 hours, 59 minutes');
        });
    });

    Test.group('dateToISOStringWithTimezone', function() {
        Test.case('formats date with current timezone offset', function() {
            const date = new Date('2023-06-15T14:30:45.123Z');
            const result = dateToISOStringWithTimezone(date);

            // The result should be in ISO format with timezone
            Assert.matches(result, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);

            // Should contain the correct date components (in local time)
            Assert.contains(result, '2023-06-15');
            Assert.contains(result, '.123');
        });

        Test.case('handles different millisecond values correctly', function() {
            const testCases = [
                { milliseconds: 0, expected: '000' },
                { milliseconds: 5, expected: '005' },
                { milliseconds: 50, expected: '050' },
                { milliseconds: 500, expected: '500' },
                { milliseconds: 999, expected: '999' },
            ];

            testCases.forEach(function({ milliseconds, expected }) {
                const date = new Date(`2023-01-01T12:00:00.${milliseconds.toString().padStart(3, '0')}Z`);
                const result = dateToISOStringWithTimezone(date);
                Assert.contains(result, `.${expected}`);
            });
        });

        Test.case('produces consistent format structure', function() {
            const date = new Date('2023-01-05T09:05:05.005Z');
            const result = dateToISOStringWithTimezone(date);

            // Check overall format
            Assert.matches(result, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);

            // Check specific padding
            const parts = result.split('T');
            Assert.equal(parts[0], '2023-01-05'); // Date part should be correctly padded

            const timeParts = Assert.exists(parts[1]);
            Assert.matches(timeParts, /^\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);
        });

        Test.case('handles timezone offset calculation correctly', function() {
            const date = new Date('2023-06-15T12:00:00.000Z');
            const result = dateToISOStringWithTimezone(date);

            // Extract timezone offset from result. The captures are asserted rather
            // than tested with `if`, so a result that fails to match fails the test
            // instead of skipping the three expectations below.
            const [, sign, hoursText, minutesText] = /([+-])(\d{2}):(\d{2})$/.exec(result) ?? [];
            Assert.notEqual(sign, undefined);
            Assert.notEqual(hoursText, undefined);
            Assert.notEqual(minutesText, undefined);

            const hours = parseInt(hoursText ?? '', 10);
            const minutes = parseInt(minutesText ?? '', 10);

            // Verify it matches the actual timezone offset
            const actualOffset = -date.getTimezoneOffset();
            const expectedHours = Math.floor(Math.abs(actualOffset) / 60);
            const expectedMinutes = Math.abs(actualOffset) % 60;
            const expectedSign = actualOffset >= 0 ? '+' : '-';

            Assert.equal(sign, expectedSign);
            Assert.equal(hours, expectedHours);
            Assert.equal(minutes, expectedMinutes);
        });

        Test.case('handles dates in different months and years', function() {
            const dates = [
                new Date('2020-02-29T12:00:00.000Z'), // Leap year
                new Date('2023-12-31T23:59:59.999Z'), // End of year
                new Date('2024-01-01T00:00:00.000Z'), // Start of year
            ];

            dates.forEach(function(date) {
                const result = dateToISOStringWithTimezone(date);
                Assert.matches(result, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);
            });
        });
    });

    Test.group('Integration tests', function() {
        Test.case('converts Date to Unix time and back', function() {
            const originalDate = new Date('2023-06-15T12:30:45.000Z');
            const atInSeconds = atInSecondsFromDate(originalDate);
            const convertedDate = dateFromAtInSeconds(atInSeconds);

            Assert.equal(convertedDate?.getTime(), originalDate.getTime());
        });

        Test.case('works with dateWithInterval and other functions', function() {
            const baseDate = new Date('2023-01-01T00:00:00.000Z');
            const futureDate = dateWithInterval(DateIntervalKind.Day, 5, baseDate);
            const timeDiff = futureDate.getTime() - baseDate.getTime();

            Assert.equal(millisecondsToDayDisplay(timeDiff), '5 days');
            Assert.equal(millisecondsToMinutes(timeDiff), 7200); // 5 days * 24 hours * 60 minutes
        });
    });
});
