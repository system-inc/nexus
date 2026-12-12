// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { LanguageCodeUs } from '@nexus/source/localization/LocaleOptions';
import type { LocaleOptions } from '@nexus/source/localization/LocaleOptions';
import { Test } from '@nexus/source/testing/Test';
import { runWithClock } from '@nexus/source/time/Clock';
import {
    dateFull,
    dateIso8601,
    dateTimeAtTime,
    dateTimeIso8601,
    dateToISOStringWithTimezone,
    formatDate,
    formatDateLong,
    formatDateMonth,
    formatDateMonthYear,
    formatDateShort,
    formatDateTimestamp,
    getContextualDay,
    timeDuration,
    timeDurationInWords,
    timeFromNowCasual,
    timeOnly,
} from '@nexus/source/time/FormatTime';
import { runWithTimeZone } from '@nexus/source/time/TimeZone';
import { timeZoneFixedAdapter } from '@nexus/source/time/time-zone/TimeZoneFixedAdapter';

// Fixed test date for consistent testing across timezones
const testDate = new Date('2025-01-15T14:30:45.123Z'); // Wednesday, January 15, 2025 at 2:30:45 PM UTC

Test.group('FormatDate', function() {
    Test.group('formatDateShort', function() {
        Test.case('formats date in short format with default US locale', function() {
            const result = formatDateShort(testDate);
            // Should be in `M/D/YYYY` format for `en-US`
            Assert.matches(result, /^\d{1,2}\/\d{1,2}\/\d{4}$/);
            Assert.contains(result, '2025');
        });

        Test.case('formats date in short format with explicit en-US locale', function() {
            const options: LocaleOptions = { languageCode: LanguageCodeUs };
            const result = formatDateShort(testDate, options);
            Assert.matches(result, /^\d{1,2}\/\d{1,2}\/\d{4}$/);
            Assert.contains(result, '2025');
        });

        Test.case('formats date with different language codes', function() {
            const frenchOptions: LocaleOptions = { languageCode: 'fr-FR' };
            const result = formatDateShort(testDate, frenchOptions);
            // French format is typically `DD/MM/YYYY`
            Assert.contains(result, '2025');
            Assert.equal(typeof result, 'string');
            Assert.true(result.length > 0);
        });

        Test.case('formats date with German locale', function() {
            const germanOptions: LocaleOptions = { languageCode: 'de-DE' };
            const result = formatDateShort(testDate, germanOptions);
            Assert.contains(result, '2025');
            Assert.equal(typeof result, 'string');
        });

        Test.case('handles timezone option', function() {
            const options: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'America/New_York',
            };
            const result = formatDateShort(testDate, options);
            Assert.matches(result, /^\d{1,2}\/\d{1,2}\/\d{4}$/);
            Assert.contains(result, '2025');
        });

        Test.case('handles different timezone formats', function() {
            const utcOptions: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'UTC',
            };
            const pstOptions: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'America/Los_Angeles',
            };

            const utcResult = formatDateShort(testDate, utcOptions);
            const pstResult = formatDateShort(testDate, pstOptions);

            Assert.contains(utcResult, '2025');
            Assert.contains(pstResult, '2025');
            // Both should be valid dates (might be different due to timezone)
            Assert.equal(typeof utcResult, 'string');
            Assert.equal(typeof pstResult, 'string');
        });

        Test.case('handles edge case dates', function() {
            const newYear = new Date('2025-01-01T12:00:00.000Z'); // Use noon to avoid timezone issues
            const result = formatDateShort(newYear);
            Assert.contains(result, '2025');
            Assert.contains(result, '1');
        });

        Test.case('handles leap year dates', function() {
            const leapYearDate = new Date('2024-02-29T12:00:00.000Z');
            const result = formatDateShort(leapYearDate);
            Assert.contains(result, '2024');
            Assert.contains(result, '29');
        });
    });

    Test.group('formatDateLong', function() {
        Test.case('formats date in long format with default US locale', function() {
            const result = formatDateLong(testDate);
            // Should contain day name, month name, day, and year
            Assert.contains(result, '2025');
            Assert.contains(result, 'January');
            Assert.contains(result, 'Wednesday');
            Assert.contains(result, '15');
        });

        Test.case('formats date in long format with explicit en-US locale', function() {
            const options: LocaleOptions = { languageCode: LanguageCodeUs };
            const result = formatDateLong(testDate, options);
            Assert.contains(result, '2025');
            Assert.contains(result, 'January');
            Assert.contains(result, 'Wednesday');
        });

        Test.case('formats date with French locale', function() {
            const frenchOptions: LocaleOptions = { languageCode: 'fr-FR' };
            const result = formatDateLong(testDate, frenchOptions);
            Assert.contains(result, '2025');
            // French month names
            Assert.contains(result, 'janvier');
            Assert.equal(typeof result, 'string');
        });

        Test.case('formats date with Spanish locale', function() {
            const spanishOptions: LocaleOptions = { languageCode: 'es-ES' };
            const result = formatDateLong(testDate, spanishOptions);
            Assert.contains(result, '2025');
            Assert.contains(result, 'enero'); // Spanish for January
            Assert.equal(typeof result, 'string');
        });

        Test.case('handles timezone in long format', function() {
            const options: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'Europe/London',
            };
            const result = formatDateLong(testDate, options);
            Assert.contains(result, '2025');
            Assert.equal(typeof result, 'string');
        });

        Test.case('handles different weekdays', function() {
            const monday = new Date('2025-01-13T12:00:00.000Z'); // Monday
            const friday = new Date('2025-01-17T12:00:00.000Z'); // Friday

            const mondayResult = formatDateLong(monday);
            const fridayResult = formatDateLong(friday);

            Assert.contains(mondayResult, 'Monday');
            Assert.contains(fridayResult, 'Friday');
        });
    });

    Test.group('formatDateMonth', function() {
        Test.case('formats date showing only month and year with default locale', function() {
            const result = formatDateMonth(testDate);
            Assert.contains(result, 'January');
            Assert.contains(result, '2025');
            Assert.doesNotContain(result, '15'); // Should not include day
            Assert.doesNotContain(result, 'Wednesday'); // Should not include weekday
        });

        Test.case('formats month with explicit en-US locale', function() {
            const options: LocaleOptions = { languageCode: LanguageCodeUs };
            const result = formatDateMonth(testDate, options);
            Assert.contains(result, 'January');
            Assert.contains(result, '2025');
        });

        Test.case('formats month with different locales', function() {
            const frenchOptions: LocaleOptions = { languageCode: 'fr-FR' };
            const germanOptions: LocaleOptions = { languageCode: 'de-DE' };

            const frenchResult = formatDateMonth(testDate, frenchOptions);
            const germanResult = formatDateMonth(testDate, germanOptions);

            Assert.contains(frenchResult, 'janvier');
            Assert.contains(frenchResult, '2025');
            Assert.contains(germanResult, 'Januar');
            Assert.contains(germanResult, '2025');
        });

        Test.case('handles timezone for month formatting', function() {
            const options: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'Asia/Tokyo',
            };
            const result = formatDateMonth(testDate, options);
            Assert.contains(result, '2025');
            Assert.equal(typeof result, 'string');
        });

        Test.case('handles different months', function() {
            const december = new Date('2024-12-25T12:00:00.000Z');
            const june = new Date('2025-06-15T12:00:00.000Z');

            const decResult = formatDateMonth(december);
            const juneResult = formatDateMonth(june);

            Assert.contains(decResult, 'December');
            Assert.contains(decResult, '2024');
            Assert.contains(juneResult, 'June');
            Assert.contains(juneResult, '2025');
        });
    });

    Test.group('formatDateTimestamp', function() {
        Test.case('formats complete timestamp with default US locale', function() {
            const result = formatDateTimestamp(testDate);
            Assert.contains(result, '2025');
            Assert.contains(result, 'January');
            Assert.contains(result, 'Wednesday');
            Assert.contains(result, '15');
            // Should contain time information
            Assert.matches(result, /\d{1,2}:\d{2}/); // Hour:Minute format
        });

        Test.case('formats timestamp with explicit en-US locale', function() {
            const options: LocaleOptions = { languageCode: LanguageCodeUs };
            const result = formatDateTimestamp(testDate, options);
            Assert.contains(result, '2025');
            Assert.contains(result, 'January');
            Assert.matches(result, /\d{1,2}:\d{2}/);
        });

        Test.case('formats timestamp with different locales', function() {
            const frenchOptions: LocaleOptions = { languageCode: 'fr-FR' };
            const result = formatDateTimestamp(testDate, frenchOptions);
            Assert.contains(result, '2025');
            Assert.contains(result, 'janvier');
            Assert.equal(typeof result, 'string');
        });

        Test.case('includes timezone information in timestamp', function() {
            const options: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'America/New_York',
            };
            const result = formatDateTimestamp(testDate, options);
            Assert.contains(result, '2025');
            // Should contain timezone abbreviation
            Assert.matches(result, /[A-Z]{3,4}/); // Timezone abbreviation like EST, EDT, UTC
        });

        Test.case('handles different timezones correctly', function() {
            const utcOptions: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'UTC',
            };
            const jstOptions: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'Asia/Tokyo',
            };

            const utcResult = formatDateTimestamp(testDate, utcOptions);
            const jstResult = formatDateTimestamp(testDate, jstOptions);

            Assert.contains(utcResult, 'UTC');
            Assert.matches(jstResult, /JST|GMT\+9/);
            Assert.contains(utcResult, '2025');
            Assert.contains(jstResult, '2025');
        });

        Test.case('handles midnight and noon times', function() {
            const midnight = new Date('2025-01-15T00:00:00.000Z');
            const noon = new Date('2025-01-15T12:00:00.000Z');

            const midnightResult = formatDateTimestamp(midnight);
            const noonResult = formatDateTimestamp(noon);

            Assert.contains(midnightResult, '2025');
            Assert.contains(noonResult, '2025');
            Assert.equal(typeof midnightResult, 'string');
            Assert.equal(typeof noonResult, 'string');
        });
    });

    Test.group('formatDateMonthYear', function() {
        Test.case('formats date in MM/YY format with default locale', function() {
            const result = formatDateMonthYear(testDate);
            // Should be in MM/YY format (2-digit month, 2-digit year)
            Assert.matches(result, /^\d{2}\/\d{2}$/);
            Assert.equal(result, '01/25'); // January 2025 -> 01/25
        });

        Test.case('formats month/year with explicit en-US locale', function() {
            const options: LocaleOptions = { languageCode: LanguageCodeUs };
            const result = formatDateMonthYear(testDate, options);
            Assert.equal(result, '01/25');
        });

        Test.case('formats month/year with different locales', function() {
            const frenchOptions: LocaleOptions = { languageCode: 'fr-FR' };
            const result = formatDateMonthYear(testDate, frenchOptions);
            // French format might be different but should still contain month/year info
            Assert.matches(result, /\d{2}/);
            Assert.equal(typeof result, 'string');
        });

        Test.case('handles different months correctly', function() {
            const december = new Date('2024-12-01T12:00:00.000Z');
            const march = new Date('2025-03-01T12:00:00.000Z');
            const november = new Date('2025-11-01T12:00:00.000Z');

            const decResult = formatDateMonthYear(december);
            const marResult = formatDateMonthYear(march);
            const novResult = formatDateMonthYear(november);

            Assert.equal(decResult, '12/24');
            Assert.equal(marResult, '03/25');
            Assert.equal(novResult, '11/25');
        });

        Test.case('handles timezone for month/year formatting', function() {
            const options: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'Pacific/Auckland',
            };
            const result = formatDateMonthYear(testDate, options);
            Assert.matches(result, /^\d{2}\/\d{2}$/);
            Assert.equal(typeof result, 'string');
        });

        Test.case('handles year boundaries', function() {
            const newYear = new Date('2025-01-01T12:00:00.000Z'); // Use noon to avoid timezone issues
            const endYear = new Date('2025-12-31T12:00:00.000Z'); // Use noon to avoid timezone issues

            const newYearResult = formatDateMonthYear(newYear);
            const endYearResult = formatDateMonthYear(endYear);

            Assert.equal(newYearResult, '01/25');
            Assert.equal(endYearResult, '12/25');
        });
    });

    Test.group('edge cases and error scenarios', function() {
        Test.case('handles invalid date objects gracefully', function() {
            const invalidDate = new Date('invalid-date');

            // All functions should handle invalid dates without throwing
            formatDateShort(invalidDate);
            formatDateLong(invalidDate);
            formatDateMonth(invalidDate);
            formatDateTimestamp(invalidDate);
            formatDateMonthYear(invalidDate);
        });

        Test.case('handles very old dates', function() {
            const oldDate = new Date('1900-01-01T12:00:00.000Z'); // Use noon to avoid timezone issues

            const shortResult = formatDateShort(oldDate);
            const longResult = formatDateLong(oldDate);

            Assert.contains(shortResult, '1900');
            Assert.contains(longResult, '1900');
        });

        Test.case('handles very future dates', function() {
            const futureDate = new Date('2099-12-31T12:00:00.999Z'); // Use noon to avoid timezone issues

            const shortResult = formatDateShort(futureDate);
            const monthResult = formatDateMonth(futureDate);

            Assert.contains(shortResult, '2099');
            Assert.contains(monthResult, '2099');
        });

        Test.case('handles Date object created from timestamp', function() {
            const timestamp = 1673779845123; // January 15, 2023
            const dateFromTimestamp = new Date(timestamp);

            const result = formatDateShort(dateFromTimestamp);
            Assert.contains(result, '2023');
            Assert.equal(typeof result, 'string');
        });

        Test.case('handles empty LocaleOptions object', function() {
            const emptyOptions: LocaleOptions = {};

            const result = formatDateShort(testDate, emptyOptions);
            Assert.contains(result, '2025');
            Assert.equal(typeof result, 'string');
        });

        Test.case('handles undefined options gracefully', function() {
            const result = formatDateLong(testDate, undefined);
            Assert.contains(result, '2025');
            Assert.contains(result, 'January');
        });

        Test.case('handles invalid timezone strings', function() {
            const invalidTimezoneOptions: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'Invalid/Timezone',
            };

            // Should throw RangeError for invalid timezone
            Assert.throws(() => formatDateTimestamp(testDate, invalidTimezoneOptions), { name: 'RangeError' });
        });

        Test.case('handles invalid language codes', function() {
            const invalidLanguageOptions: LocaleOptions = {
                languageCode: 'invalid-locale',
            };

            // Should not throw but may fall back to default locale
            formatDateLong(testDate, invalidLanguageOptions);
        });
    });

    Test.group('consistency and behavior', function() {
        Test.case('returns consistent results for same input', function() {
            const result1 = formatDateShort(testDate);
            const result2 = formatDateShort(testDate);

            Assert.equal(result1, result2);
        });

        Test.case('creates new Date object internally (not mutate input)', function() {
            const originalDate = new Date('2025-01-15T14:30:45.123Z');
            const originalTime = originalDate.getTime();

            formatDateLong(originalDate);

            // Original date should not be modified
            Assert.equal(originalDate.getTime(), originalTime);
        });

        Test.case('handles DST transitions correctly', function() {
            // Date during DST transition
            const springForward = new Date('2025-03-09T08:00:00.000Z'); // United States daylight saving time starts
            const fallBack = new Date('2025-11-02T08:00:00.000Z'); // United States daylight saving time ends

            const springOptions: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'America/New_York',
            };

            const springResult = formatDateTimestamp(springForward, springOptions);
            const fallResult = formatDateTimestamp(fallBack, springOptions);

            Assert.contains(springResult, '2025');
            Assert.contains(fallResult, '2025');
            Assert.equal(typeof springResult, 'string');
            Assert.equal(typeof fallResult, 'string');
        });

        Test.case('handles same date in different timezones', function() {
            const utcOptions: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'UTC',
            };
            const sydneyOptions: LocaleOptions = {
                languageCode: LanguageCodeUs,
                timezone: 'Australia/Sydney',
            };

            const utcShort = formatDateShort(testDate, utcOptions);
            const sydneyShort = formatDateShort(testDate, sydneyOptions);

            // Both should be valid dates, might be different due to timezone offset
            Assert.matches(utcShort, /^\d{1,2}\/\d{1,2}\/\d{4}$/);
            Assert.matches(sydneyShort, /^\d{1,2}\/\d{1,2}\/\d{4}$/);
        });
    });
});

// Seconds per unit, so each case reads as the duration it names
const minute = 60;
const hour = 60 * minute;
const day = 24 * hour;

Test.group('timeDuration', function() {
    Test.case('reads m:ss under an hour', function() {
        Assert.equal(timeDuration(5 * 1000), '0:05');
        Assert.equal(timeDuration((12 * minute + 34) * 1000), '12:34');
    });

    Test.case('pads every unit after the first under a day', function() {
        Assert.equal(timeDuration((hour + minute + 1) * 1000), '1:01:01');
        Assert.equal(timeDuration((hour + 2 * minute + 15) * 1000), '1:02:15');
    });

    Test.case('labels days and keeps the clock at h:mm:ss', function() {
        Assert.equal(timeDuration((3 * day + 4 * hour + 2 * minute + 5) * 1000), '3d 4:02:05');
    });

    Test.case('keeps a zero hour once days are present, so the duration cannot read as hours', function() {
        Assert.equal(timeDuration((3 * day + 2 * minute + 5) * 1000), '3d 0:02:05');
        Assert.equal(timeDuration(3 * day * 1000), '3d 0:00:00');
    });

    Test.case('labels years and months, and leaves out a labeled unit that is zero', function() {
        // 400 days: one 365-day year, one 30-day month, five days
        Assert.equal(timeDuration(400 * day * 1000), '1y 1mo 5d 0:00:00');
        Assert.equal(timeDuration((365 * day + hour) * 1000), '1y 1:00:00');
    });
});

Test.group('timeDurationInWords', function() {
    Test.case('reads less than a minute under one', function() {
        Assert.equal(timeDurationInWords(0), 'less than a minute');
        Assert.equal(timeDurationInWords(30 * 1000), 'less than a minute');
        Assert.equal(timeDurationInWords(minute * 1000 - 1), 'less than a minute');
    });

    Test.table(
        'names each unit that is not zero, largest first',
        [
            { name: 'one minute', seconds: minute, words: '1 minutes' },
            { name: 'fifty nine minutes', seconds: 59 * minute, words: '59 minutes' },
            { name: 'one hour', seconds: hour, words: '1 hours' },
            { name: 'two hours and two minutes', seconds: 2 * hour + 2 * minute, words: '2 hours, 2 minutes' },
            { name: 'one day', seconds: day, words: '1 days' },
            { name: 'a day and an hour', seconds: day + hour, words: '1 days, 1 hours' },
            { name: 'a day, an hour and a minute', seconds: day + hour + minute, words: '1 days, 1 hours, 1 minutes' },
            { name: 'two days and a minute', seconds: 2 * day + minute, words: '2 days, 1 minutes' },
            {
                name: 'seven days, two hours and thirty minutes',
                seconds: 7 * day + 2 * hour + 30 * minute,
                words: '7 days, 2 hours, 30 minutes',
            },
        ],
        function(testContext, row) {
            Assert.equal(timeDurationInWords(row.seconds * 1000), row.words);
        },
    );

    Test.case('floors partial units', function() {
        Assert.equal(timeDurationInWords(2 * day * 1000 - 1), '1 days, 23 hours, 59 minutes');
    });
});

// 20:00 UTC on the 15th is already the morning of the 16th in Tokyo.
const evening = new Date('2025-01-15T20:00:00Z');

Test.group('the zone a formatter writes for', function() {
    Test.case(
        "writes the zone in effect's date when handed no zone, and the test environment's UTC outside",
        function() {
            Assert.equal(dateFull(evening), 'January 15, 2025');
            runWithTimeZone(timeZoneFixedAdapter('Asia/Tokyo'), function() {
                Assert.equal(dateFull(evening), 'January 16, 2025');
                Assert.equal(timeOnly(evening), '5:00 AM');
                Assert.equal(formatDate(evening, 'DateIso8601', 'en'), '2025-01-16');
                Assert.equal(formatDate(evening, 'DateTimeIso8601', 'en'), '2025-01-16 5:00 AM');
                Assert.equal(formatDate(evening, 'TimeHourCompact', 'en'), '5am');
                Assert.equal(formatDateShort(evening), '1/16/2025');
            });
        },
    );

    Test.case('writes a zone handed in over the zone in effect', function() {
        runWithTimeZone(timeZoneFixedAdapter('Asia/Tokyo'), function() {
            Assert.equal(dateFull(evening, 'en', 'America/Denver'), 'January 15, 2025');
        });
    });

    Test.case('writes every format of formatDate in a zone handed in, where no run holds one', function() {
        Assert.equal(formatDate(evening, 'DateFull', 'en', 'Asia/Tokyo'), 'January 16, 2025');
        Assert.equal(formatDate(evening, 'DateIso8601', 'en', 'Asia/Tokyo'), '2025-01-16');
        Assert.equal(formatDate(evening, 'DateTimeCompact', 'en', 'Asia/Tokyo'), 'Jan 16, 2025, 5:00 AM');
        Assert.equal(formatDate(evening, 'TimeOnly', 'en', 'Asia/Tokyo'), '5:00 AM');
        Assert.equal(formatDate(evening, 'TimeHourCompact', 'en', 'Asia/Tokyo'), '5am');
        Assert.equal(formatDate(evening, 'DateFull', 'en'), 'January 15, 2025');
    });

    Test.case('keeps the machine formats in UTC unless handed a zone', function() {
        runWithTimeZone(timeZoneFixedAdapter('Asia/Tokyo'), function() {
            Assert.equal(dateIso8601(evening), '2025-01-15');
            Assert.equal(dateTimeIso8601(evening), '2025-01-15 8:00 PM');
            Assert.equal(dateIso8601(evening, 'Asia/Tokyo'), '2025-01-16');
            Assert.equal(dateTimeIso8601(evening, 'en', 'America/Denver'), '2025-01-15 1:00 PM');
        });
    });
});

// Now is 03:00 UTC on the 15th: the 15th in UTC and Tokyo, still the evening of the 14th in Denver.
const now = Date.parse('2025-01-15T03:00:00Z');
// 20:00 UTC on the 14th: the 14th in UTC and Denver, the morning of the 15th in Tokyo.
const moment = new Date('2025-01-14T20:00:00Z');

Test.group('getContextualDay', function() {
    Test.case(
        'answers Today and Yesterday as calendar dates in the zone, on each side of a day boundary',
        function(testContext) {
            testContext.clock.startAt(now);
            runWithClock(testContext.clock, function() {
                Assert.equal(getContextualDay(moment, 'UTC'), 'Yesterday');
                Assert.equal(getContextualDay(moment, 'America/Denver'), 'Today');
                Assert.equal(getContextualDay(moment, 'Asia/Tokyo'), 'Today');
                Assert.equal(getContextualDay(new Date('2025-01-13T20:00:00Z'), 'UTC'), null);
                Assert.equal(getContextualDay(new Date('2025-01-13T20:00:00Z'), 'America/Denver'), 'Yesterday');
            });
        },
    );

    Test.case('reads the zone in effect when handed none, as the contextual formats do', function(testContext) {
        testContext.clock.startAt(now);
        runWithClock(testContext.clock, function() {
            Assert.equal(getContextualDay(moment), 'Yesterday');
            Assert.equal(dateTimeAtTime(moment), 'Yesterday at 8:00 PM');
            runWithTimeZone(timeZoneFixedAdapter('America/Denver'), function() {
                Assert.equal(getContextualDay(moment), 'Today');
                Assert.equal(dateTimeAtTime(moment), 'Today at 1:00 PM');
            });
        });
    });

    Test.case('counts calendar days in the zone for timeFromNowCasual', function(testContext) {
        testContext.clock.startAt(now);
        runWithClock(testContext.clock, function() {
            // 23:00 UTC on the 15th falls on the 15th in both zones: today in UTC, and tomorrow in Denver, where now
            // is still the 14th.
            const lateEvening = new Date('2025-01-15T23:00:00Z');
            Assert.equal(timeFromNowCasual(lateEvening, 'UTC'), '');
            Assert.equal(timeFromNowCasual(lateEvening, 'America/Denver'), 'tomorrow');
        });
    });
});

Test.group('dateToISOStringWithTimezone', function() {
    Test.case('writes the zone in effect, UTC in the test environment, with its offset', function() {
        Assert.equal(
            dateToISOStringWithTimezone(new Date('2023-06-15T14:30:45.123Z')),
            '2023-06-15T14:30:45.123+00:00',
        );
    });

    Test.case('writes the wall clock and offset of a zone in effect other than UTC', function() {
        runWithTimeZone(timeZoneFixedAdapter('America/Denver'), function() {
            Assert.equal(
                dateToISOStringWithTimezone(new Date('2023-01-05T09:05:05.005Z')),
                '2023-01-05T02:05:05.005-07:00',
            );
            Assert.equal(
                dateToISOStringWithTimezone(new Date('2023-06-15T03:00:00.000Z')),
                '2023-06-14T21:00:00.000-06:00',
            );
        });
    });

    Test.case('writes the zone named over the zone in effect, a half-hour offset whole', function() {
        runWithTimeZone(timeZoneFixedAdapter('America/Denver'), function() {
            Assert.equal(
                dateToISOStringWithTimezone(new Date('2023-12-31T23:59:59.999Z'), 'Asia/Kolkata'),
                '2024-01-01T05:29:59.999+05:30',
            );
            Assert.equal(
                dateToISOStringWithTimezone(new Date('2023-01-01T12:00:00.050Z'), 'America/St_Johns'),
                '2023-01-01T08:30:00.050-03:30',
            );
        });
    });

    Test.table(
        'pads milliseconds to three digits',
        [
            { name: 'none', milliseconds: '000' },
            { name: 'five', milliseconds: '005' },
            { name: 'fifty', milliseconds: '050' },
            { name: 'nine hundred ninety nine', milliseconds: '999' },
        ],
        function(testContext, row) {
            const date = new Date(`2023-01-01T12:00:00.${row.milliseconds}Z`);
            Assert.equal(dateToISOStringWithTimezone(date, 'UTC'), `2023-01-01T12:00:00.${row.milliseconds}+00:00`);
        },
    );
});
