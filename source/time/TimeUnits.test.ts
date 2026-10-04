// Dependencies - Nexus
import {
    DateIntervalKind,
    dateToISOStringWithTimezone,
    dateToUnixTime,
    dateWithInterval,
    MillisecondsPerDay,
    MillisecondsPerHour,
    MillisecondsPerMinute,
    MillisecondsPerSecond,
    millisecondsToDayDisplay,
    millisecondsToMinutes,
    unixTimeToDate,
} from '@nexus/source/time/TimeUnits';

describe('Time', function() {
    describe('Constants', function() {
        test('should have correct time constants', function() {
            expect(MillisecondsPerSecond).toBe(1000);
            expect(MillisecondsPerMinute).toBe(60 * 1000);
            expect(MillisecondsPerHour).toBe(60 * 60 * 1000);
            expect(MillisecondsPerDay).toBe(24 * 60 * 60 * 1000);
        });
    });

    describe('dateToUnixTime', function() {
        test('should convert Date to Unix timestamp', function() {
            const date = new Date('2023-01-01T00:00:00.000Z');
            const unixTime = dateToUnixTime(date);
            expect(unixTime).toBe(1672531200); // Unix timestamp for 2023-01-01T00:00:00.000Z
        });

        test('should handle dates with milliseconds correctly', function() {
            const date = new Date('2023-01-01T00:00:00.500Z');
            const unixTime = dateToUnixTime(date);
            expect(unixTime).toBe(1672531200); // Should floor the milliseconds
        });

        test('should handle different dates', function() {
            const date1 = new Date('1970-01-01T00:00:00.000Z');
            const date2 = new Date('2000-01-01T00:00:00.000Z');

            expect(dateToUnixTime(date1)).toBe(0);
            expect(dateToUnixTime(date2)).toBe(946684800);
        });
    });

    describe('unixTimeToDate', function() {
        test('should convert Unix timestamp to Date', function() {
            const unixTime = 1672531200; // 2023-01-01T00:00:00.000Z
            const date = unixTimeToDate(unixTime);
            expect(date).toEqual(new Date('2023-01-01T00:00:00.000Z'));
        });

        test('should return null for null input', function() {
            expect(unixTimeToDate(null)).toBeNull();
        });

        test('should return null for undefined input', function() {
            expect(unixTimeToDate(undefined)).toBeNull();
        });

        test('should return null for zero', function() {
            expect(unixTimeToDate(0)).toBeNull();
        });

        test('should handle negative Unix timestamps', function() {
            const unixTime = -86400; // One day before epoch
            const date = unixTimeToDate(unixTime);
            expect(date).toEqual(new Date('1969-12-31T00:00:00.000Z'));
        });

        test('should handle large Unix timestamps', function() {
            const unixTime = 2147483647; // Max 32-bit signed integer
            const date = unixTimeToDate(unixTime);
            expect(date).toEqual(new Date('2038-01-19T03:14:07.000Z'));
        });
    });

    describe('DateInterval enum', function() {
        test('should have correct enum values', function() {
            expect(DateIntervalKind.Second).toBe('Second');
            expect(DateIntervalKind.Minute).toBe('Minute');
            expect(DateIntervalKind.Hour).toBe('Hour');
            expect(DateIntervalKind.Day).toBe('Day');
            expect(DateIntervalKind.Week).toBe('Week');
            expect(DateIntervalKind.Month).toBe('Month');
            expect(DateIntervalKind.Year).toBe('Year');
        });
    });

    describe('dateWithInterval', function() {
        const baseDate = new Date('2023-06-15T12:30:45.123Z');

        test.each([
            DateIntervalKind.Second,
            DateIntervalKind.Minute,
            DateIntervalKind.Hour,
            DateIntervalKind.Day,
            DateIntervalKind.Week,
            DateIntervalKind.Month,
            DateIntervalKind.Quarter,
            DateIntervalKind.Year,
        ])('does not mutate the input date for %s', function(interval) {
            const input = new Date('2023-01-15T00:00:00.000Z');
            const before = input.getTime();
            const result = dateWithInterval(interval, 1, input);
            expect(input.getTime()).toBe(before);
            // The returned date is a distinct, advanced instant
            expect(result.getTime()).toBeGreaterThan(before);
            expect(result).not.toBe(input);
        });

        test('should add seconds correctly', function() {
            const result = dateWithInterval(DateIntervalKind.Second, 30, baseDate);
            expect(result.getTime()).toBe(baseDate.getTime() + 30 * MillisecondsPerSecond);
        });

        test('should add minutes correctly', function() {
            const result = dateWithInterval(DateIntervalKind.Minute, 15, baseDate);
            expect(result.getTime()).toBe(baseDate.getTime() + 15 * MillisecondsPerMinute);
        });

        test('should add hours correctly', function() {
            const result = dateWithInterval(DateIntervalKind.Hour, 3, baseDate);
            expect(result.getTime()).toBe(baseDate.getTime() + 3 * MillisecondsPerHour);
        });

        test('should add days correctly', function() {
            const result = dateWithInterval(DateIntervalKind.Day, 7, baseDate);
            expect(result.getTime()).toBe(baseDate.getTime() + 7 * MillisecondsPerDay);
        });

        test('should add weeks correctly', function() {
            const result = dateWithInterval(DateIntervalKind.Week, 2, baseDate);
            expect(result.getTime()).toBe(baseDate.getTime() + 2 * 7 * MillisecondsPerDay);
        });

        test('should add months correctly', function() {
            const testDate = new Date('2023-01-15T12:00:00.000Z');
            const result = dateWithInterval(DateIntervalKind.Month, 2, testDate);
            expect(result.getMonth()).toBe(2); // March (0-indexed)
            expect(result.getFullYear()).toBe(2023);
        });

        test('should handle month overflow to next year', function() {
            const testDate = new Date('2023-11-15T12:00:00.000Z');
            const result = dateWithInterval(DateIntervalKind.Month, 3, testDate);
            expect(result.getMonth()).toBe(1); // February (0-indexed)
            expect(result.getFullYear()).toBe(2024);
        });

        test('should add years correctly', function() {
            const testDate = new Date('2020-02-29T12:00:00.000Z'); // Leap year
            const result = dateWithInterval(DateIntervalKind.Year, 3, testDate);
            expect(result.getFullYear()).toBe(2023);
        });

        test('should handle negative values', function() {
            const result = dateWithInterval(DateIntervalKind.Day, -5, baseDate);
            expect(result.getTime()).toBe(baseDate.getTime() - 5 * MillisecondsPerDay);
        });

        test('should use current date when no date provided', function() {
            const beforeCall = new Date();
            const result = dateWithInterval(DateIntervalKind.Second, 10);
            const afterCall = new Date();

            // The result should be approximately 10 seconds after the current time
            expect(result.getTime()).toBeGreaterThanOrEqual(beforeCall.getTime() + 10 * MillisecondsPerSecond);
            expect(result.getTime()).toBeLessThanOrEqual(afterCall.getTime() + 10 * MillisecondsPerSecond);
        });
    });

    describe('millisecondsToMinutes', function() {
        test('should convert milliseconds to minutes', function() {
            expect(millisecondsToMinutes(60000)).toBe(1);
            expect(millisecondsToMinutes(120000)).toBe(2);
            expect(millisecondsToMinutes(30000)).toBe(0.5);
        });

        test('should handle zero', function() {
            expect(millisecondsToMinutes(0)).toBe(0);
        });

        test('should handle fractional results', function() {
            expect(millisecondsToMinutes(90000)).toBe(1.5);
            expect(millisecondsToMinutes(45000)).toBe(0.75);
        });

        test('should handle large values', function() {
            expect(millisecondsToMinutes(3600000)).toBe(60); // 1 hour
            expect(millisecondsToMinutes(86400000)).toBe(1440); // 1 day
        });
    });

    describe('millisecondsToDayDisplay', function() {
        test('should return "less than a minute" for small values', function() {
            expect(millisecondsToDayDisplay(0)).toBe('less than a minute');
            expect(millisecondsToDayDisplay(30000)).toBe('less than a minute');
            expect(millisecondsToDayDisplay(59999)).toBe('less than a minute');
        });

        test('should display minutes only', function() {
            expect(millisecondsToDayDisplay(60000)).toBe('1 minutes');
            expect(millisecondsToDayDisplay(300000)).toBe('5 minutes');
            expect(millisecondsToDayDisplay(3540000)).toBe('59 minutes');
        });

        test('should display hours and minutes', function() {
            expect(millisecondsToDayDisplay(3600000)).toBe('1 hours');
            expect(millisecondsToDayDisplay(3660000)).toBe('1 hours, 1 minutes');
            expect(millisecondsToDayDisplay(7320000)).toBe('2 hours, 2 minutes');
        });

        test('should display days, hours, and minutes', function() {
            expect(millisecondsToDayDisplay(86400000)).toBe('1 days');
            expect(millisecondsToDayDisplay(90000000)).toBe('1 days, 1 hours');
            expect(millisecondsToDayDisplay(90060000)).toBe('1 days, 1 hours, 1 minutes');
        });

        test('should handle multiple days', function() {
            expect(millisecondsToDayDisplay(172800000)).toBe('2 days');
            expect(millisecondsToDayDisplay(176460000)).toBe('2 days, 1 hours, 1 minutes');
        });

        test('should handle large values', function() {
            const sevenDays = 7 * MillisecondsPerDay + 2 * MillisecondsPerHour + 30 * MillisecondsPerMinute;
            expect(millisecondsToDayDisplay(sevenDays)).toBe('7 days, 2 hours, 30 minutes');
        });

        test('should floor partial units', function() {
            const almostTwoDays = 2 * MillisecondsPerDay - 1;
            expect(millisecondsToDayDisplay(almostTwoDays)).toBe('1 days, 23 hours, 59 minutes');
        });
    });

    describe('dateToISOStringWithTimezone', function() {
        test('should format date with current timezone offset', function() {
            const date = new Date('2023-06-15T14:30:45.123Z');
            const result = dateToISOStringWithTimezone(date);

            // The result should be in ISO format with timezone
            expect(result).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);

            // Should contain the correct date components (in local time)
            expect(result).toContain('2023-06-15');
            expect(result).toContain('.123');
        });

        test('should handle different millisecond values correctly', function() {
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
                expect(result).toContain(`.${expected}`);
            });
        });

        test('should produce consistent format structure', function() {
            const date = new Date('2023-01-05T09:05:05.005Z');
            const result = dateToISOStringWithTimezone(date);

            // Check overall format
            expect(result).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);

            // Check specific padding
            const parts = result.split('T');
            expect(parts[0]).toBe('2023-01-05'); // Date part should be correctly padded

            const timeParts = parts[1];
            expect(timeParts).toMatch(/^\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);
        });

        test('should handle timezone offset calculation correctly', function() {
            const date = new Date('2023-06-15T12:00:00.000Z');
            const result = dateToISOStringWithTimezone(date);

            // Extract timezone offset from result. The captures are asserted rather
            // than tested with `if`, so a result that fails to match fails the test
            // instead of skipping the three expectations below.
            const [, sign, hoursText, minutesText] = (/([+-])(\d{2}):(\d{2})$/.exec(result)) ?? [];
            expect(sign).toBeDefined();
            expect(hoursText).toBeDefined();
            expect(minutesText).toBeDefined();

            const hours = parseInt(hoursText ?? '', 10);
            const minutes = parseInt(minutesText ?? '', 10);

            // Verify it matches the actual timezone offset
            const actualOffset = -date.getTimezoneOffset();
            const expectedHours = Math.floor(Math.abs(actualOffset) / 60);
            const expectedMinutes = Math.abs(actualOffset) % 60;
            const expectedSign = actualOffset >= 0 ? '+' : '-';

            expect(sign).toBe(expectedSign);
            expect(hours).toBe(expectedHours);
            expect(minutes).toBe(expectedMinutes);
        });

        test('should handle dates in different months and years', function() {
            const dates = [
                new Date('2020-02-29T12:00:00.000Z'), // Leap year
                new Date('2023-12-31T23:59:59.999Z'), // End of year
                new Date('2024-01-01T00:00:00.000Z'), // Start of year
            ];

            dates.forEach(function(date) {
                const result = dateToISOStringWithTimezone(date);
                expect(result).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);
            });
        });
    });

    describe('Integration tests', function() {
        test('should convert Date to Unix time and back', function() {
            const originalDate = new Date('2023-06-15T12:30:45.000Z');
            const unixTime = dateToUnixTime(originalDate);
            const convertedDate = unixTimeToDate(unixTime);

            expect(convertedDate?.getTime()).toBe(originalDate.getTime());
        });

        test('should work with dateWithInterval and other functions', function() {
            const baseDate = new Date('2023-01-01T00:00:00.000Z');
            const futureDate = dateWithInterval(DateIntervalKind.Day, 5, baseDate);
            const timeDiff = futureDate.getTime() - baseDate.getTime();

            expect(millisecondsToDayDisplay(timeDiff)).toBe('5 days');
            expect(millisecondsToMinutes(timeDiff)).toBe(7200); // 5 days * 24 hours * 60 minutes
        });
    });
});
