// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { TimeIntervalKind, type TimeIntervalKindType, timeIntervalToDateFormat } from '@nexus/source/time/TimeInterval';

Test.group('TimeInterval', function() {
    Test.group('TimeInterval enum', function() {
        Test.case('has correct enum values', function() {
            Assert.equal(TimeIntervalKind.Minute, 'Minute');
            Assert.equal(TimeIntervalKind.Hour, 'Hour');
            Assert.equal(TimeIntervalKind.HourOfDay, 'HourOfDay');
            Assert.equal(TimeIntervalKind.Day, 'Day');
            Assert.equal(TimeIntervalKind.DayOfWeek, 'DayOfWeek');
            Assert.equal(TimeIntervalKind.Week, 'Week');
            Assert.equal(TimeIntervalKind.WeekOfYear, 'WeekOfYear');
            Assert.equal(TimeIntervalKind.DayOfMonth, 'DayOfMonth');
            Assert.equal(TimeIntervalKind.Month, 'Month');
            Assert.equal(TimeIntervalKind.MonthOfYear, 'MonthOfYear');
            Assert.equal(TimeIntervalKind.Quarter, 'Quarter');
            Assert.equal(TimeIntervalKind.Year, 'Year');
        });

        Test.case('has all expected enum keys', function() {
            const enumKeys = Object.keys(TimeIntervalKind);
            const expectedKeys = [
                'Minute',
                'Hour',
                'HourOfDay',
                'Day',
                'DayOfWeek',
                'Week',
                'WeekOfYear',
                'DayOfMonth',
                'Month',
                'MonthOfYear',
                'Quarter',
                'Year',
            ];

            /*
             * Compared as sets rather than as lists. Which intervals exist is the contract;
             * the order `Object.keys` happens to return them in is not, and asserting on it
             * made the test fail when the vocabulary moved to Nexus with `DayOfMonth`
             * declared one line earlier. Same twelve members, same twelve values.
             */
            Assert.equal([...enumKeys].sort(), [...expectedKeys].sort());
            Assert.count(enumKeys, 12);
        });

        Test.case('has string values for all enum members', function() {
            Object.values(TimeIntervalKind).forEach(function(value) {
                Assert.equal(typeof value, 'string');
            });
        });

        Test.case('is usable in switch statements', function() {
            function getIntervalDescription(interval: TimeIntervalKindType): string {
                switch(interval) {
                    case TimeIntervalKind.Hour:
                        return 'hour';
                    case TimeIntervalKind.Day:
                        return 'day';
                    case TimeIntervalKind.Month:
                        return 'month';
                    case TimeIntervalKind.Minute:
                    case TimeIntervalKind.HourOfDay:
                    case TimeIntervalKind.DayOfWeek:
                    case TimeIntervalKind.Week:
                    case TimeIntervalKind.WeekOfYear:
                    case TimeIntervalKind.DayOfMonth:
                    case TimeIntervalKind.MonthOfYear:
                    case TimeIntervalKind.Quarter:
                    case TimeIntervalKind.Year:
                        return 'other';
                }
            }

            Assert.equal(getIntervalDescription(TimeIntervalKind.Day), 'day');
            Assert.equal(getIntervalDescription(TimeIntervalKind.Hour), 'hour');
            Assert.equal(getIntervalDescription(TimeIntervalKind.Month), 'month');
        });
    });

    Test.group('timeIntervalToDateFormat function', function() {
        Test.case('returns correct format for Minute interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Minute);
            Assert.equal(result, '%Y-%m-%dT%H:%M:00Z');
        });

        Test.case('returns correct format for Hour interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Hour);
            Assert.equal(result, '%Y-%m-%dT%H:00:00Z');
        });

        Test.case('returns correct format for HourOfDay interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.HourOfDay);
            Assert.equal(result, '%H');
        });

        Test.case('returns correct format for Day interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Day);
            Assert.equal(result, '%Y-%m-%d');
        });

        Test.case('returns correct format for DayOfWeek interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.DayOfWeek);
            Assert.equal(result, '%w');
        });

        Test.case('returns correct format for Week interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Week);
            Assert.equal(result, '%Y-%v');
        });

        Test.case('returns correct format for WeekOfYear interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.WeekOfYear);
            Assert.equal(result, '%v');
        });

        Test.case('returns correct format for DayOfMonth interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.DayOfMonth);
            Assert.equal(result, '%d');
        });

        Test.case('returns correct format for Month interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Month);
            Assert.equal(result, '%Y-%m');
        });

        Test.case('returns correct format for MonthOfYear interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.MonthOfYear);
            Assert.equal(result, '%m');
        });

        Test.case('returns correct format for Quarter interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Quarter);
            Assert.equal(result, '%Y-%M');
        });

        Test.case('returns correct format for Year interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Year);
            Assert.equal(result, '%Y');
        });

        Test.case('handles all enum values in a loop', function() {
            const expectedFormats: Record<TimeIntervalKindType, string> = {
                [TimeIntervalKind.Minute]: '%Y-%m-%dT%H:%M:00Z',
                [TimeIntervalKind.Hour]: '%Y-%m-%dT%H:00:00Z',
                [TimeIntervalKind.HourOfDay]: '%H',
                [TimeIntervalKind.Day]: '%Y-%m-%d',
                [TimeIntervalKind.DayOfWeek]: '%w',
                [TimeIntervalKind.Week]: '%Y-%v',
                [TimeIntervalKind.WeekOfYear]: '%v',
                [TimeIntervalKind.DayOfMonth]: '%d',
                [TimeIntervalKind.Month]: '%Y-%m',
                [TimeIntervalKind.MonthOfYear]: '%m',
                [TimeIntervalKind.Quarter]: '%Y-%M',
                [TimeIntervalKind.Year]: '%Y',
            };

            Object.values(TimeIntervalKind).forEach(function(interval) {
                const result = timeIntervalToDateFormat(interval);
                Assert.equal(result, expectedFormats[interval]);
            });
        });

        Test.case('returns string values for all inputs', function() {
            Object.values(TimeIntervalKind).forEach(function(interval) {
                const result = timeIntervalToDateFormat(interval);
                Assert.equal(typeof result, 'string');
                Assert.true(result.length > 0);
            });
        });
    });

    Test.group('date format patterns', function() {
        Test.case('uses ISO date format for Day interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Day);
            Assert.equal(result, '%Y-%m-%d');
            Assert.matches(result, /^%Y-%m-%d$/);
        });

        Test.case('includes minute formatting for Minute interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Minute);
            Assert.equal(result, '%Y-%m-%dT%H:%M:00Z');
            Assert.contains(result, '%H');
            Assert.contains(result, '%M');
            Assert.contains(result, '%Y-%m-%d');
        });

        Test.case('includes hour formatting for Hour interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Hour);
            Assert.equal(result, '%Y-%m-%dT%H:00:00Z');
            Assert.contains(result, '%H');
            Assert.contains(result, '%Y-%m-%d');
        });

        Test.case('uses only hour for HourOfDay interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.HourOfDay);
            Assert.equal(result, '%H');
            Assert.doesNotContain(result, '%Y');
            Assert.doesNotContain(result, '%m');
            Assert.doesNotContain(result, '%d');
        });

        Test.case('uses only day number for DayOfMonth interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.DayOfMonth);
            Assert.equal(result, '%d');
            Assert.doesNotContain(result, '%Y');
            Assert.doesNotContain(result, '%m');
        });

        Test.case('uses day of week for DayOfWeek interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.DayOfWeek);
            Assert.equal(result, '%w');
            Assert.doesNotContain(result, '%Y');
            Assert.doesNotContain(result, '%m');
            Assert.doesNotContain(result, '%d');
        });

        Test.case('uses year-month format for Month interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Month);
            Assert.equal(result, '%Y-%m');
            Assert.contains(result, '%Y');
            Assert.contains(result, '%m');
            Assert.doesNotContain(result, '%d');
        });

        Test.case('uses only month number for MonthOfYear interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.MonthOfYear);
            Assert.equal(result, '%m');
            Assert.doesNotContain(result, '%Y');
            Assert.doesNotContain(result, '%d');
        });

        Test.case('uses year format for Year interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Year);
            Assert.equal(result, '%Y');
            Assert.doesNotContain(result, '%m');
            Assert.doesNotContain(result, '%d');
        });

        Test.case('uses special format for Quarter interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Quarter);
            Assert.equal(result, '%Y-%M');
            Assert.contains(result, '%Y');
            Assert.contains(result, '%M'); // Note: capital M for quarter
        });
    });

    Test.group('format string validation', function() {
        Test.case('returns valid strftime format strings', function() {
            Object.values(TimeIntervalKind).forEach(function(interval) {
                const result = timeIntervalToDateFormat(interval);

                // Should start with % (strftime format indicator)
                Assert.matches(result, /%/);

                // Should not contain invalid characters for strftime (including T and Z for ISO-8601)
                Assert.false(/[^%YmdHwMvTZ:\-\s0]/.test(result));
            });
        });

        Test.case('returns non-empty strings', function() {
            Object.values(TimeIntervalKind).forEach(function(interval) {
                const result = timeIntervalToDateFormat(interval);
                Assert.true(Boolean(result));
                Assert.true(result.length > 0);
            });
        });

        Test.case('returns consistent results', function() {
            // Test that calling the function multiple times returns the same result
            Object.values(TimeIntervalKind).forEach(function(interval) {
                const result1 = timeIntervalToDateFormat(interval);
                const result2 = timeIntervalToDateFormat(interval);
                Assert.equal(result1, result2);
            });
        });
    });

    Test.group('edge cases and type safety', function() {
        Test.case('handles invalid enum values gracefully', function() {
            // This tests the default case behavior
            const invalidInterval = 'InvalidInterval' as TimeIntervalKindType;
            const result = timeIntervalToDateFormat(invalidInterval);
            Assert.equal(result, '%Y-%m-%d'); // Should return default format
        });

        Test.case('is type-safe with TypeScript', function() {
            // This test ensures the function accepts only TimeInterval enum values
            const validInterval: TimeIntervalKindType = TimeIntervalKind.Hour;
            const result = timeIntervalToDateFormat(validInterval);
            Assert.equal(typeof result, 'string');
        });

        Test.case('works with enum destructuring', function() {
            const { Hour, Day, Month } = TimeIntervalKind;

            Assert.equal(timeIntervalToDateFormat(Hour), '%Y-%m-%dT%H:00:00Z');
            Assert.equal(timeIntervalToDateFormat(Day), '%Y-%m-%d');
            Assert.equal(timeIntervalToDateFormat(Month), '%Y-%m');
        });

        Test.case('works with array iteration', function() {
            const intervals = [
                TimeIntervalKind.Hour,
                TimeIntervalKind.Day,
                TimeIntervalKind.Month,
                TimeIntervalKind.Year,
            ];

            const results = intervals.map(timeIntervalToDateFormat);

            Assert.count(results, 4);
            Assert.equal(results[0], '%Y-%m-%dT%H:00:00Z');
            Assert.equal(results[1], '%Y-%m-%d');
            Assert.equal(results[2], '%Y-%m');
            Assert.equal(results[3], '%Y');
        });
    });

    Test.group('practical usage scenarios', function() {
        Test.case('supports time series grouping use cases', function() {
            // Scenario: Daily analytics dashboard
            const dailyFormat = timeIntervalToDateFormat(TimeIntervalKind.Day);
            Assert.equal(dailyFormat, '%Y-%m-%d');

            // Scenario: Hourly metrics tracking
            const hourlyFormat = timeIntervalToDateFormat(TimeIntervalKind.Hour);
            Assert.equal(hourlyFormat, '%Y-%m-%dT%H:00:00Z');

            // Scenario: Monthly reports
            const monthlyFormat = timeIntervalToDateFormat(TimeIntervalKind.Month);
            Assert.equal(monthlyFormat, '%Y-%m');

            // Scenario: Yearly summaries
            const yearlyFormat = timeIntervalToDateFormat(TimeIntervalKind.Year);
            Assert.equal(yearlyFormat, '%Y');
        });

        Test.case('supports relative time analysis', function() {
            // Scenario: Day of week patterns (Monday=1, Sunday=0)
            const dayOfWeekFormat = timeIntervalToDateFormat(TimeIntervalKind.DayOfWeek);
            Assert.equal(dayOfWeekFormat, '%w');

            // Scenario: Hour of day patterns (0-23)
            const hourOfDayFormat = timeIntervalToDateFormat(TimeIntervalKind.HourOfDay);
            Assert.equal(hourOfDayFormat, '%H');

            // Scenario: Day of month patterns (1-31)
            const dayOfMonthFormat = timeIntervalToDateFormat(TimeIntervalKind.DayOfMonth);
            Assert.equal(dayOfMonthFormat, '%d');

            // Scenario: Month of year patterns (1-12)
            const monthOfYearFormat = timeIntervalToDateFormat(TimeIntervalKind.MonthOfYear);
            Assert.equal(monthOfYearFormat, '%m');
        });

        Test.case('supports quarterly business reporting', function() {
            // Scenario: Quarterly business reports
            const quarterFormat = timeIntervalToDateFormat(TimeIntervalKind.Quarter);
            Assert.equal(quarterFormat, '%Y-%M');

            // Verify it includes year for quarterly tracking across years
            Assert.contains(quarterFormat, '%Y');
        });

        Test.case('generates formats suitable for SQL date functions', function() {
            // These formats should be compatible with SQL DATE_FORMAT function
            const formats = Object.values(TimeIntervalKind).map(timeIntervalToDateFormat);

            formats.forEach(function(format) {
                Assert.matches(format, /^%[YmdHwMv]/); // Should start with % followed by format specifier
                Assert.doesNotContain(format, 'undefined');
                Assert.doesNotContain(format, 'null');
            });
        });
    });
});
