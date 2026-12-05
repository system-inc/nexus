// Dependencies - Nexus
import { TimeIntervalKind, type TimeIntervalKindType, timeIntervalToDateFormat } from '@nexus/source/time/TimeInterval';

describe('TimeInterval', function() {
    describe('TimeInterval enum', function() {
        it('should have correct enum values', function() {
            expect(TimeIntervalKind.Minute).toBe('Minute');
            expect(TimeIntervalKind.Hour).toBe('Hour');
            expect(TimeIntervalKind.HourOfDay).toBe('HourOfDay');
            expect(TimeIntervalKind.Day).toBe('Day');
            expect(TimeIntervalKind.DayOfWeek).toBe('DayOfWeek');
            expect(TimeIntervalKind.Week).toBe('Week');
            expect(TimeIntervalKind.WeekOfYear).toBe('WeekOfYear');
            expect(TimeIntervalKind.DayOfMonth).toBe('DayOfMonth');
            expect(TimeIntervalKind.Month).toBe('Month');
            expect(TimeIntervalKind.MonthOfYear).toBe('MonthOfYear');
            expect(TimeIntervalKind.Quarter).toBe('Quarter');
            expect(TimeIntervalKind.Year).toBe('Year');
        });

        it('should have all expected enum keys', function() {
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
            expect([...enumKeys].sort()).toEqual([...expectedKeys].sort());
            expect(enumKeys).toHaveLength(12);
        });

        it('should have string values for all enum members', function() {
            Object.values(TimeIntervalKind).forEach(function(value) {
                expect(typeof value).toBe('string');
            });
        });

        it('should be usable in switch statements', function() {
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

            expect(getIntervalDescription(TimeIntervalKind.Day)).toBe('day');
            expect(getIntervalDescription(TimeIntervalKind.Hour)).toBe('hour');
            expect(getIntervalDescription(TimeIntervalKind.Month)).toBe('month');
        });
    });

    describe('timeIntervalToDateFormat function', function() {
        it('should return correct format for Minute interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Minute);
            expect(result).toBe('%Y-%m-%dT%H:%M:00Z');
        });

        it('should return correct format for Hour interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Hour);
            expect(result).toBe('%Y-%m-%dT%H:00:00Z');
        });

        it('should return correct format for HourOfDay interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.HourOfDay);
            expect(result).toBe('%H');
        });

        it('should return correct format for Day interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Day);
            expect(result).toBe('%Y-%m-%d');
        });

        it('should return correct format for DayOfWeek interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.DayOfWeek);
            expect(result).toBe('%w');
        });

        it('should return correct format for Week interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Week);
            expect(result).toBe('%Y-%v');
        });

        it('should return correct format for WeekOfYear interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.WeekOfYear);
            expect(result).toBe('%v');
        });

        it('should return correct format for DayOfMonth interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.DayOfMonth);
            expect(result).toBe('%d');
        });

        it('should return correct format for Month interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Month);
            expect(result).toBe('%Y-%m');
        });

        it('should return correct format for MonthOfYear interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.MonthOfYear);
            expect(result).toBe('%m');
        });

        it('should return correct format for Quarter interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Quarter);
            expect(result).toBe('%Y-%M');
        });

        it('should return correct format for Year interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Year);
            expect(result).toBe('%Y');
        });

        it('should handle all enum values in a loop', function() {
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
                expect(result).toBe(expectedFormats[interval]);
            });
        });

        it('should return string values for all inputs', function() {
            Object.values(TimeIntervalKind).forEach(function(interval) {
                const result = timeIntervalToDateFormat(interval);
                expect(typeof result).toBe('string');
                expect(result.length).toBeGreaterThan(0);
            });
        });
    });

    describe('date format patterns', function() {
        it('should use ISO date format for Day interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Day);
            expect(result).toBe('%Y-%m-%d');
            expect(result).toMatch(/^%Y-%m-%d$/);
        });

        it('should include minute formatting for Minute interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Minute);
            expect(result).toBe('%Y-%m-%dT%H:%M:00Z');
            expect(result).toContain('%H');
            expect(result).toContain('%M');
            expect(result).toContain('%Y-%m-%d');
        });

        it('should include hour formatting for Hour interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Hour);
            expect(result).toBe('%Y-%m-%dT%H:00:00Z');
            expect(result).toContain('%H');
            expect(result).toContain('%Y-%m-%d');
        });

        it('should use only hour for HourOfDay interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.HourOfDay);
            expect(result).toBe('%H');
            expect(result).not.toContain('%Y');
            expect(result).not.toContain('%m');
            expect(result).not.toContain('%d');
        });

        it('should use only day number for DayOfMonth interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.DayOfMonth);
            expect(result).toBe('%d');
            expect(result).not.toContain('%Y');
            expect(result).not.toContain('%m');
        });

        it('should use day of week for DayOfWeek interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.DayOfWeek);
            expect(result).toBe('%w');
            expect(result).not.toContain('%Y');
            expect(result).not.toContain('%m');
            expect(result).not.toContain('%d');
        });

        it('should use year-month format for Month interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Month);
            expect(result).toBe('%Y-%m');
            expect(result).toContain('%Y');
            expect(result).toContain('%m');
            expect(result).not.toContain('%d');
        });

        it('should use only month number for MonthOfYear interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.MonthOfYear);
            expect(result).toBe('%m');
            expect(result).not.toContain('%Y');
            expect(result).not.toContain('%d');
        });

        it('should use year format for Year interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Year);
            expect(result).toBe('%Y');
            expect(result).not.toContain('%m');
            expect(result).not.toContain('%d');
        });

        it('should use special format for Quarter interval', function() {
            const result = timeIntervalToDateFormat(TimeIntervalKind.Quarter);
            expect(result).toBe('%Y-%M');
            expect(result).toContain('%Y');
            expect(result).toContain('%M'); // Note: capital M for quarter
        });
    });

    describe('format string validation', function() {
        it('should return valid strftime format strings', function() {
            Object.values(TimeIntervalKind).forEach(function(interval) {
                const result = timeIntervalToDateFormat(interval);

                // Should start with % (strftime format indicator)
                expect(result).toMatch(/%/);

                // Should not contain invalid characters for strftime (including T and Z for ISO-8601)
                expect(result).not.toMatch(/[^%YmdHwMvTZ:\-\s0]/);
            });
        });

        it('should return non-empty strings', function() {
            Object.values(TimeIntervalKind).forEach(function(interval) {
                const result = timeIntervalToDateFormat(interval);
                expect(result).toBeTruthy();
                expect(result.length).toBeGreaterThan(0);
            });
        });

        it('should return consistent results', function() {
            // Test that calling the function multiple times returns the same result
            Object.values(TimeIntervalKind).forEach(function(interval) {
                const result1 = timeIntervalToDateFormat(interval);
                const result2 = timeIntervalToDateFormat(interval);
                expect(result1).toBe(result2);
            });
        });
    });

    describe('edge cases and type safety', function() {
        it('should handle invalid enum values gracefully', function() {
            // This tests the default case behavior
            const invalidInterval = 'InvalidInterval' as TimeIntervalKindType;
            const result = timeIntervalToDateFormat(invalidInterval);
            expect(result).toBe('%Y-%m-%d'); // Should return default format
        });

        it('should be type-safe with TypeScript', function() {
            // This test ensures the function accepts only TimeInterval enum values
            const validInterval: TimeIntervalKindType = TimeIntervalKind.Hour;
            const result = timeIntervalToDateFormat(validInterval);
            expect(typeof result).toBe('string');
        });

        it('should work with enum destructuring', function() {
            const { Hour, Day, Month } = TimeIntervalKind;

            expect(timeIntervalToDateFormat(Hour)).toBe('%Y-%m-%dT%H:00:00Z');
            expect(timeIntervalToDateFormat(Day)).toBe('%Y-%m-%d');
            expect(timeIntervalToDateFormat(Month)).toBe('%Y-%m');
        });

        it('should work with array iteration', function() {
            const intervals = [
                TimeIntervalKind.Hour,
                TimeIntervalKind.Day,
                TimeIntervalKind.Month,
                TimeIntervalKind.Year,
            ];

            const results = intervals.map(timeIntervalToDateFormat);

            expect(results).toHaveLength(4);
            expect(results[0]).toBe('%Y-%m-%dT%H:00:00Z');
            expect(results[1]).toBe('%Y-%m-%d');
            expect(results[2]).toBe('%Y-%m');
            expect(results[3]).toBe('%Y');
        });
    });

    describe('practical usage scenarios', function() {
        it('should support time series grouping use cases', function() {
            // Scenario: Daily analytics dashboard
            const dailyFormat = timeIntervalToDateFormat(TimeIntervalKind.Day);
            expect(dailyFormat).toBe('%Y-%m-%d');

            // Scenario: Hourly metrics tracking
            const hourlyFormat = timeIntervalToDateFormat(TimeIntervalKind.Hour);
            expect(hourlyFormat).toBe('%Y-%m-%dT%H:00:00Z');

            // Scenario: Monthly reports
            const monthlyFormat = timeIntervalToDateFormat(TimeIntervalKind.Month);
            expect(monthlyFormat).toBe('%Y-%m');

            // Scenario: Yearly summaries
            const yearlyFormat = timeIntervalToDateFormat(TimeIntervalKind.Year);
            expect(yearlyFormat).toBe('%Y');
        });

        it('should support relative time analysis', function() {
            // Scenario: Day of week patterns (Monday=1, Sunday=0)
            const dayOfWeekFormat = timeIntervalToDateFormat(TimeIntervalKind.DayOfWeek);
            expect(dayOfWeekFormat).toBe('%w');

            // Scenario: Hour of day patterns (0-23)
            const hourOfDayFormat = timeIntervalToDateFormat(TimeIntervalKind.HourOfDay);
            expect(hourOfDayFormat).toBe('%H');

            // Scenario: Day of month patterns (1-31)
            const dayOfMonthFormat = timeIntervalToDateFormat(TimeIntervalKind.DayOfMonth);
            expect(dayOfMonthFormat).toBe('%d');

            // Scenario: Month of year patterns (1-12)
            const monthOfYearFormat = timeIntervalToDateFormat(TimeIntervalKind.MonthOfYear);
            expect(monthOfYearFormat).toBe('%m');
        });

        it('should support quarterly business reporting', function() {
            // Scenario: Quarterly business reports
            const quarterFormat = timeIntervalToDateFormat(TimeIntervalKind.Quarter);
            expect(quarterFormat).toBe('%Y-%M');

            // Verify it includes year for quarterly tracking across years
            expect(quarterFormat).toContain('%Y');
        });

        it('should generate formats suitable for SQL date functions', function() {
            // These formats should be compatible with SQL DATE_FORMAT function
            const formats = Object.values(TimeIntervalKind).map(timeIntervalToDateFormat);

            formats.forEach(function(format) {
                expect(format).toMatch(/^%[YmdHwMv]/); // Should start with % followed by format specifier
                expect(format).not.toContain('undefined');
                expect(format).not.toContain('null');
            });
        });
    });
});
