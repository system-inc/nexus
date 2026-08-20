// Dependencies - Nexus
import { TimeIntervalKind, type TimeIntervalKindType } from '@nexus/source/time/TimeInterval';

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
});
