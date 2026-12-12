// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import {
    dateFromIsoText,
    dateFromSecondsSinceEpoch,
    DateIntervalKind,
    MillisecondsPerDay,
    MillisecondsPerHour,
    MillisecondsPerMinute,
    MillisecondsPerSecond,
    millisecondsToMinutes,
    secondsSinceEpochOf,
} from '@nexus/source/time/TimeUnits';

Test.group('Time', function() {
    Test.group('Constants', function() {
        Test.case('has correct time constants', function() {
            Assert.equal(MillisecondsPerSecond, 1000);
            Assert.equal(MillisecondsPerMinute, 60 * 1000);
            Assert.equal(MillisecondsPerHour, 60 * 60 * 1000);
            Assert.equal(MillisecondsPerDay, 24 * 60 * 60 * 1000);
        });
    });

    Test.group('secondsSinceEpochOf', function() {
        Test.case('converts Date to Unix timestamp', function() {
            const date = new Date('2023-01-01T00:00:00.000Z');
            Assert.equal(secondsSinceEpochOf(date), 1672531200); // Unix timestamp for 2023-01-01T00:00:00.000Z
        });

        Test.case('handles dates with milliseconds correctly', function() {
            const date = new Date('2023-01-01T00:00:00.500Z');
            Assert.equal(secondsSinceEpochOf(date), 1672531200); // Should floor the milliseconds
        });

        Test.case('handles different dates', function() {
            const date1 = new Date('1970-01-01T00:00:00.000Z');
            const date2 = new Date('2000-01-01T00:00:00.000Z');

            Assert.equal(secondsSinceEpochOf(date1), 0);
            Assert.equal(secondsSinceEpochOf(date2), 946684800);
        });
    });

    Test.group('dateFromSecondsSinceEpoch', function() {
        Test.case('converts Unix timestamp to Date', function() {
            const secondsSinceEpoch = 1672531200; // 2023-01-01T00:00:00.000Z
            const date = dateFromSecondsSinceEpoch(secondsSinceEpoch);
            Assert.equal(date, new Date('2023-01-01T00:00:00.000Z'));
        });

        Test.case('returns null for null input', function() {
            Assert.equal(dateFromSecondsSinceEpoch(null), null);
        });

        Test.case('returns null for undefined input', function() {
            Assert.equal(dateFromSecondsSinceEpoch(undefined), null);
        });

        Test.case('returns null for zero', function() {
            Assert.equal(dateFromSecondsSinceEpoch(0), null);
        });

        Test.case('handles negative Unix timestamps', function() {
            const secondsSinceEpoch = -86400; // One day before epoch
            const date = dateFromSecondsSinceEpoch(secondsSinceEpoch);
            Assert.equal(date, new Date('1969-12-31T00:00:00.000Z'));
        });

        Test.case('handles large Unix timestamps', function() {
            const secondsSinceEpoch = 2147483647; // Max 32-bit signed integer
            const date = dateFromSecondsSinceEpoch(secondsSinceEpoch);
            Assert.equal(date, new Date('2038-01-19T03:14:07.000Z'));
        });
    });

    Test.group('dateFromIsoText', function() {
        Test.case('reads ISO 8601 text as the moment it names', function() {
            Assert.equal(dateFromIsoText('2023-01-01T12:30:00.000Z'), new Date('2023-01-01T12:30:00.000Z'));
        });

        Test.case('answers null when there is no text', function() {
            Assert.equal(dateFromIsoText(null), null);
            Assert.equal(dateFromIsoText(undefined), null);
            Assert.equal(dateFromIsoText(''), null);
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

    Test.group('Integration tests', function() {
        Test.case('converts Date to Unix time and back', function() {
            const originalDate = new Date('2023-06-15T12:30:45.000Z');
            const convertedDate = dateFromSecondsSinceEpoch(secondsSinceEpochOf(originalDate));

            Assert.equal(convertedDate?.getTime(), originalDate.getTime());
        });

        Test.case('counts five days of milliseconds as minutes', function() {
            Assert.equal(millisecondsToMinutes(5 * MillisecondsPerDay), 7200); // 5 days * 24 hours * 60 minutes
        });
    });
});
