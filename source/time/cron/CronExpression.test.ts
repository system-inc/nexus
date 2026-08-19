import * as CronExpression from '@nexus/source/time/cron/CronExpression';
import { cronExpressionIsValid, dateFromCronExpression } from '@nexus/source/time/cron/CronExpression';

describe('CronExpression', function () {
    describe('cronExpressionIsValid', function () {
        test('accepts the L / LW / nL / n#m special tokens', function () {
            expect(cronExpressionIsValid('0 0 L * *')).toBe(true); // last day
            expect(cronExpressionIsValid('0 0 LW * *')).toBe(true); // last weekday
            expect(cronExpressionIsValid('0 0 15W * *')).toBe(true); // nearest weekday
            expect(cronExpressionIsValid('0 0 * * 5L')).toBe(true); // last Friday
            expect(cronExpressionIsValid('0 0 * * 1#1')).toBe(true); // first Monday
        });

        test('still rejects malformed special tokens', function () {
            expect(cronExpressionIsValid('0 0 * * 9#1')).toBe(false); // weekday > 7
            expect(cronExpressionIsValid('0 0 * * 1#6')).toBe(false); // nth > 5
            expect(cronExpressionIsValid('0 0 32W * *')).toBe(false); // day > 31
        });

        test('every exported CRON_* constant validates', function () {
            for(const [name, value] of Object.entries(CronExpression)) {
                if(name.startsWith('CRON_')) {
                    expect([name, cronExpressionIsValid(value as string)]).toEqual([name, true]);
                }
            }
        });

        test('should return true for valid basic cron expressions', function () {
            expect(cronExpressionIsValid('* * * * *')).toBe(true);
            expect(cronExpressionIsValid('0 0 * * *')).toBe(true);
            expect(cronExpressionIsValid('30 14 * * *')).toBe(true);
            expect(cronExpressionIsValid('0 9 * * 1-5')).toBe(true);
            expect(cronExpressionIsValid('*/5 * * * *')).toBe(true);
        });

        test('should return true for valid minute values', function () {
            expect(cronExpressionIsValid('0 * * * *')).toBe(true);
            expect(cronExpressionIsValid('59 * * * *')).toBe(true);
            expect(cronExpressionIsValid('*/15 * * * *')).toBe(true);
            expect(cronExpressionIsValid('0,15,30,45 * * * *')).toBe(true);
            expect(cronExpressionIsValid('0-30 * * * *')).toBe(true);
        });

        test('should return true for valid hour values', function () {
            expect(cronExpressionIsValid('* 0 * * *')).toBe(true);
            expect(cronExpressionIsValid('* 23 * * *')).toBe(true);
            expect(cronExpressionIsValid('* */6 * * *')).toBe(true);
            expect(cronExpressionIsValid('* 9,12,15 * * *')).toBe(true);
            expect(cronExpressionIsValid('* 9-17 * * *')).toBe(true);
        });

        test('should return true for valid day of month values', function () {
            expect(cronExpressionIsValid('* * 1 * *')).toBe(true);
            expect(cronExpressionIsValid('* * 31 * *')).toBe(true);
            expect(cronExpressionIsValid('* * */7 * *')).toBe(true);
            expect(cronExpressionIsValid('* * 1,15 * *')).toBe(true);
            expect(cronExpressionIsValid('* * 1-15 * *')).toBe(true);
        });

        test('should return true for valid month values', function () {
            expect(cronExpressionIsValid('* * * 1 *')).toBe(true);
            expect(cronExpressionIsValid('* * * 12 *')).toBe(true);
            expect(cronExpressionIsValid('* * * */3 *')).toBe(true);
            expect(cronExpressionIsValid('* * * 1,6,12 *')).toBe(true);
            expect(cronExpressionIsValid('* * * 3-9 *')).toBe(true);
        });

        test('should return true for valid day of week values', function () {
            expect(cronExpressionIsValid('* * * * 0')).toBe(true); // Sunday
            expect(cronExpressionIsValid('* * * * 7')).toBe(true); // Sunday (alternative)
            expect(cronExpressionIsValid('* * * * 1-5')).toBe(true); // Monday to Friday
            expect(cronExpressionIsValid('* * * * 1,3,5')).toBe(true); // Mon, Wed, Fri
            expect(cronExpressionIsValid('* * * * */2')).toBe(true);
        });

        test('should return true for complex valid expressions', function () {
            expect(cronExpressionIsValid('0 9-17/2 * * 1-5')).toBe(true);
            expect(cronExpressionIsValid('*/10 8-18 1,15 * *')).toBe(true);
            expect(cronExpressionIsValid('0 0 1 1,4,7,10 *')).toBe(true);
            expect(cronExpressionIsValid('30 6-18/3 * * 1-5')).toBe(true);
        });

        test('should return false for invalid number of fields', function () {
            expect(cronExpressionIsValid('')).toBe(false);
            expect(cronExpressionIsValid('* * * *')).toBe(false); // Only 4 fields
            expect(cronExpressionIsValid('* * * * * *')).toBe(false); // 6 fields
            expect(cronExpressionIsValid('*')).toBe(false);
        });

        test('should return false for invalid minute values', function () {
            expect(cronExpressionIsValid('-1 * * * *')).toBe(false);
            expect(cronExpressionIsValid('60 * * * *')).toBe(false);
            expect(cronExpressionIsValid('abc * * * *')).toBe(false);
            expect(cronExpressionIsValid('0-60 * * * *')).toBe(false);
        });

        test('should return false for invalid hour values', function () {
            expect(cronExpressionIsValid('* -1 * * *')).toBe(false);
            expect(cronExpressionIsValid('* 24 * * *')).toBe(false);
            expect(cronExpressionIsValid('* xyz * * *')).toBe(false);
            expect(cronExpressionIsValid('* 0-24 * * *')).toBe(false);
        });

        test('should return false for invalid day of month values', function () {
            expect(cronExpressionIsValid('* * 0 * *')).toBe(false);
            expect(cronExpressionIsValid('* * 32 * *')).toBe(false);
            expect(cronExpressionIsValid('* * day * *')).toBe(false);
            expect(cronExpressionIsValid('* * 1-32 * *')).toBe(false);
        });

        test('should return false for invalid month values', function () {
            expect(cronExpressionIsValid('* * * 0 *')).toBe(false);
            expect(cronExpressionIsValid('* * * 13 *')).toBe(false);
            expect(cronExpressionIsValid('* * * jan *')).toBe(false);
            expect(cronExpressionIsValid('* * * 1-13 *')).toBe(false);
        });

        test('should return false for invalid day of week values', function () {
            expect(cronExpressionIsValid('* * * * -1')).toBe(false);
            expect(cronExpressionIsValid('* * * * 8')).toBe(false);
            expect(cronExpressionIsValid('* * * * mon')).toBe(false);
            expect(cronExpressionIsValid('* * * * 0-8')).toBe(false);
        });

        test('should return false for invalid range syntax', function () {
            expect(cronExpressionIsValid('5-2 * * * *')).toBe(false); // start > end
            expect(cronExpressionIsValid('* 10-5 * * *')).toBe(false); // start > end
            expect(cronExpressionIsValid('* * 15-10 * *')).toBe(false); // start > end
            expect(cronExpressionIsValid('1-2-3 * * * *')).toBe(false); // multiple dashes
        });

        test('should return false for invalid step syntax', function () {
            expect(cronExpressionIsValid('*/0 * * * *')).toBe(false); // step cannot be 0
            expect(cronExpressionIsValid('*/-5 * * * *')).toBe(false); // negative step
            expect(cronExpressionIsValid('*/abc * * * *')).toBe(false); // non-numeric step
            expect(cronExpressionIsValid('*/60 * * * *')).toBe(false); // step out of range
        });

        test('should return false for malformed expressions', function () {
            expect(cronExpressionIsValid('* * * * *,')).toBe(false);
            expect(cronExpressionIsValid(',* * * * *')).toBe(false);
            expect(cronExpressionIsValid('* * * * */')).toBe(false);
            expect(cronExpressionIsValid('/* * * * *')).toBe(false);
            expect(cronExpressionIsValid('* * * * *-')).toBe(false);
            expect(cronExpressionIsValid('-* * * * *')).toBe(false);
        });

        test('should handle whitespace correctly', function () {
            expect(cronExpressionIsValid('  * * * * *  ')).toBe(true); // Leading/trailing spaces
            expect(cronExpressionIsValid('*  *  *  *  *')).toBe(true); // Multiple spaces between fields
            expect(cronExpressionIsValid('* \t * \t * \t * \t *')).toBe(true); // Tabs between fields
        });

        test('should return false for missing fields', function () {
            expect(cronExpressionIsValid('* * * * ')).toBe(false); // Missing last field
            expect(cronExpressionIsValid(' * * * *')).toBe(false); // Missing first field after trim + split
        });

        test('should validate comma-separated values correctly', function () {
            expect(cronExpressionIsValid('1,2,3 * * * *')).toBe(true);
            expect(cronExpressionIsValid('0,15,30,45 * * * *')).toBe(true);
            expect(cronExpressionIsValid('1,2,60 * * * *')).toBe(false); // One invalid value in list
            expect(cronExpressionIsValid('1,abc,3 * * * *')).toBe(false); // Non-numeric in list
            expect(cronExpressionIsValid('1,,3 * * * *')).toBe(false); // Empty value in list
        });

        test('should validate complex step expressions', function () {
            expect(cronExpressionIsValid('0-30/5 * * * *')).toBe(true);
            expect(cronExpressionIsValid('*/15 9-17/2 * * *')).toBe(true);
            expect(cronExpressionIsValid('0-60/5 * * * *')).toBe(false); // Range exceeds max
            expect(cronExpressionIsValid('0-30/0 * * * *')).toBe(false); // Step cannot be 0
        });
    });

    describe('dateFromCronExpression', function () {
        const fixedDate = new Date('2023-06-15T14:30:25.000Z'); // Thursday
        const fixedTimestamp = fixedDate.getTime();

        test('should parse every minute cron expression', function () {
            const result = dateFromCronExpression('* * * * *', fixedDate);
            expect(result).toEqual(new Date('2023-06-15T14:31:00.000Z'));
        });

        test('should parse specific minute cron expression', function () {
            const result = dateFromCronExpression('45 * * * *', fixedDate);
            expect(result).toEqual(new Date('2023-06-15T14:45:00.000Z'));
        });

        test('should parse daily at specific time cron expression', function () {
            const result = dateFromCronExpression('30 9 * * *', fixedDate);
            expect(result).toEqual(new Date('2023-06-16T09:30:00.000Z'));
        });

        test('should parse weekly cron expression (every Monday)', function () {
            const result = dateFromCronExpression('0 9 * * 1', fixedDate);
            expect(result).toEqual(new Date('2023-06-19T09:00:00.000Z'));
        });

        test('should parse monthly cron expression (1st of every month)', function () {
            const result = dateFromCronExpression('0 0 1 * *', fixedDate);
            expect(result).toEqual(new Date('2023-07-01T00:00:00.000Z'));
        });

        test('should handle cron expression with specific month', function () {
            const result = dateFromCronExpression('0 12 15 12 *', fixedDate);
            expect(result).toEqual(new Date('2023-12-15T12:00:00.000Z'));
        });

        test('should accept timestamp as now parameter', function () {
            const result = dateFromCronExpression('* * * * *', fixedTimestamp);
            expect(result).toEqual(new Date('2023-06-15T14:31:00.000Z'));
        });

        test('should handle timezone parameter', function () {
            const result = dateFromCronExpression('0 9 * * *', fixedDate, 'America/New_York');
            // 9am eastern daylight time is 13:00 UTC
            expect(result).toEqual(new Date('2023-06-16T13:00:00.000Z'));
            expect(result.getTime()).toBeGreaterThan(fixedDate.getTime());
        });

        test('should default to UTC timezone when not specified', function () {
            const result1 = dateFromCronExpression('0 15 * * *', fixedDate);
            const result2 = dateFromCronExpression('0 15 * * *', fixedDate, 'UTC');
            expect(result1).toEqual(result2);
            expect(result1).toEqual(new Date('2023-06-15T15:00:00.000Z'));
        });

        test('should handle complex cron with ranges and lists', function () {
            // Every 15 minutes between 9-17 on weekdays
            const result = dateFromCronExpression('0,15,30,45 9-17 * * 1-5', fixedDate);
            expect(result).toEqual(new Date('2023-06-15T14:45:00.000Z'));
            expect(result.getTime()).toBeGreaterThan(fixedDate.getTime());
        });

        test('should handle range with step', function () {
            const result = dateFromCronExpression('0 9-17/2 * * 1-5', fixedDate);
            expect(result).toEqual(new Date('2023-06-15T15:00:00.000Z'));
        });

        test('should handle step values', function () {
            const result = dateFromCronExpression('*/5 * * * *', fixedDate);
            expect(result).toEqual(new Date('2023-06-15T14:35:00.000Z'));
        });

        test('should handle last day of month', function () {
            const result = dateFromCronExpression('0 12 L * *', fixedDate);
            expect(result).toEqual(new Date('2023-06-30T12:00:00.000Z'));
        });

        test('should handle last day of a leap February', function () {
            expect(dateFromCronExpression('0 0 L * *', new Date('2024-02-01T00:00:00.000Z'))).toEqual(
                new Date('2024-02-29T00:00:00.000Z'),
            );
            expect(dateFromCronExpression('0 0 L * *', new Date('2023-02-01T00:00:00.000Z'))).toEqual(
                new Date('2023-02-28T00:00:00.000Z'),
            );
        });

        test('should handle weekday specifiers', function () {
            // The last Friday of June 2023 is the 30th
            const result = dateFromCronExpression('0 12 * * 5L', fixedDate);
            expect(result).toEqual(new Date('2023-06-30T12:00:00.000Z'));
            expect(result.getTime()).toBeGreaterThan(fixedDate.getTime());
        });

        test('should roll a last-weekday specifier into the next month', function () {
            // The last Friday of January 2024 is the 26th
            expect(dateFromCronExpression('0 0 * * 5L', new Date('2023-12-30T00:00:00.000Z'))).toEqual(
                new Date('2024-01-26T00:00:00.000Z'),
            );
        });

        test('should handle a last-Sunday specifier written as 7L', function () {
            expect(dateFromCronExpression('0 0 * * 7L', new Date('2023-06-15T00:00:00.000Z'))).toEqual(
                new Date('2023-06-25T00:00:00.000Z'),
            );
        });

        test('should handle nth weekday of month', function () {
            // The 2nd Tuesday of July 2023 is the 11th
            const result = dateFromCronExpression('0 12 * * 2#2', fixedDate);
            expect(result).toEqual(new Date('2023-07-11T12:00:00.000Z'));
            expect(result.getTime()).toBeGreaterThan(fixedDate.getTime());
        });

        test('should handle first weekday of month', function () {
            expect(dateFromCronExpression('0 0 * * 1#1', new Date('2023-06-15T00:00:00.000Z'))).toEqual(
                new Date('2023-07-03T00:00:00.000Z'),
            );
            expect(dateFromCronExpression('0 0 * * 0#1', new Date('2023-06-15T00:00:00.000Z'))).toEqual(
                new Date('2023-07-02T00:00:00.000Z'),
            );
        });

        test('should skip months without a 5th occurrence of a weekday', function () {
            // June 2023 has five Fridays, the last on the 30th
            expect(dateFromCronExpression('0 0 * * 5#5', new Date('2023-06-15T00:00:00.000Z'))).toEqual(
                new Date('2023-06-30T00:00:00.000Z'),
            );
        });

        test('should return next occurrence when current time matches', function () {
            const exactTime = new Date('2023-06-15T14:30:00.000Z');
            const result = dateFromCronExpression('30 14 * * *', exactTime);
            expect(result).toEqual(new Date('2023-06-16T14:30:00.000Z'));
        });

        test('should handle yearly cron expression', function () {
            const result = dateFromCronExpression('0 0 1 1 *', fixedDate);
            expect(result).toEqual(new Date('2024-01-01T00:00:00.000Z'));
        });

        test('should handle different timezone formats', function () {
            const result1 = dateFromCronExpression('0 9 * * *', fixedDate, 'Europe/London');
            const result2 = dateFromCronExpression('0 9 * * *', fixedDate, 'GMT');

            // London is on British Summer Time in June, so 9am local is 08:00 UTC
            expect(result1).toEqual(new Date('2023-06-16T08:00:00.000Z'));
            expect(result2).toEqual(new Date('2023-06-16T09:00:00.000Z'));
            expect(result1.getTime()).toBeGreaterThan(fixedDate.getTime());
            expect(result2.getTime()).toBeGreaterThan(fixedDate.getTime());
        });

        test('should throw error for invalid cron expression', function () {
            expect(function () {
                return dateFromCronExpression('invalid', fixedDate);
            }).toThrow();
        });

        test('should treat an empty cron expression as every minute', function () {
            const result = dateFromCronExpression('', fixedDate);
            expect(result).toEqual(new Date('2023-06-15T14:31:00.000Z'));
        });

        test('should throw error for malformed cron expression', function () {
            expect(function () {
                return dateFromCronExpression('60 * * * *', fixedDate);
            }).toThrow();
        });

        test('should throw for the wrong number of fields', function () {
            expect(function () {
                return dateFromCronExpression('* * * *', fixedDate);
            }).toThrow();
            expect(function () {
                return dateFromCronExpression('* * * * * *', fixedDate);
            }).toThrow();
        });

        test('should throw for an invalid time zone', function () {
            expect(function () {
                return dateFromCronExpression('0 9 * * *', fixedDate, 'Not/AZone');
            }).toThrow();
        });

        test('should handle edge case of February 29th in leap year', function () {
            const leapYearDate = new Date('2024-02-28T12:00:00.000Z');
            const result = dateFromCronExpression('0 12 29 2 *', leapYearDate);
            expect(result).toEqual(new Date('2024-02-29T12:00:00.000Z'));
        });

        test('should walk years forward to reach the next leap day', function () {
            expect(dateFromCronExpression('0 12 29 2 *', new Date('2023-06-15T00:00:00.000Z'))).toEqual(
                new Date('2024-02-29T12:00:00.000Z'),
            );
        });

        test('should handle different Date constructor scenarios', function () {
            const dateObject = new Date(2023, 5, 15, 14, 30, 25); // Month is 0-indexed
            const result = dateFromCronExpression('* * * * *', dateObject);
            expect(result).toBeInstanceOf(Date);
            expect(result.getTime()).toBeGreaterThan(dateObject.getTime());
        });

        test('should handle midnight crossover correctly', function () {
            const lateNight = new Date('2023-06-15T23:55:00.000Z');
            const result = dateFromCronExpression('0 0 * * *', lateNight);
            expect(result).toEqual(new Date('2023-06-16T00:00:00.000Z'));
        });

        test('should ignore sub-minute precision in the start time', function () {
            expect(dateFromCronExpression('* * * * *', new Date('2023-06-15T14:30:00.500Z'))).toEqual(
                new Date('2023-06-15T14:31:00.000Z'),
            );
            expect(dateFromCronExpression('* * * * *', new Date('2023-06-15T14:30:00.000Z'))).toEqual(
                new Date('2023-06-15T14:31:00.000Z'),
            );
        });

        test('should treat Sunday as both 0 and 7', function () {
            const asZero = dateFromCronExpression('0 0 * * 0', fixedDate);
            const asSeven = dateFromCronExpression('0 0 * * 7', fixedDate);
            expect(asZero).toEqual(new Date('2023-06-18T00:00:00.000Z'));
            expect(asSeven).toEqual(asZero);
        });

        test('should union day of month and day of week when both are restricted', function () {
            // Standard cron unions a restricted day of month with a restricted day of week, so the 13th and
            // every Friday both match, and Friday the 16th is the nearer of the two
            expect(dateFromCronExpression('0 0 13 * 5', fixedDate)).toEqual(new Date('2023-06-16T00:00:00.000Z'));
        });

        test('should skip months that lack the requested day of month', function () {
            // June has 30 days, so the next 31st is in July
            expect(dateFromCronExpression('0 0 31 * *', new Date('2023-06-15T00:00:00.000Z'))).toEqual(
                new Date('2023-07-31T00:00:00.000Z'),
            );
        });

        test('should handle step values in the day of month field', function () {
            expect(dateFromCronExpression('0 0 */7 * *', new Date('2023-06-15T00:00:00.000Z'))).toEqual(
                new Date('2023-06-22T00:00:00.000Z'),
            );
        });

        test('should handle a range with a step in the minute field', function () {
            expect(dateFromCronExpression('0-30/5 * * * *', new Date('2023-06-15T14:32:00.000Z'))).toEqual(
                new Date('2023-06-15T15:00:00.000Z'),
            );
        });

        test('should tolerate surrounding whitespace', function () {
            expect(dateFromCronExpression('  0 0 * * *  ', new Date('2023-06-15T00:00:00.000Z'))).toEqual(
                new Date('2023-06-16T00:00:00.000Z'),
            );
        });

        test('should reject the LW and nW day of month tokens', function () {
            // cron-parser rejected both, so the scheduler never depended on them
            expect(function () {
                return dateFromCronExpression('0 0 LW * *', fixedDate);
            }).toThrow();
            expect(function () {
                return dateFromCronExpression('0 0 15W * *', fixedDate);
            }).toThrow();
        });

        test('should reject a standalone L in the day of week field', function () {
            expect(function () {
                return dateFromCronExpression('0 0 * * L', fixedDate);
            }).toThrow();
        });

        test('should throw for a day of month that never occurs in the given month', function () {
            expect(function () {
                return dateFromCronExpression('0 0 30 2 *', fixedDate);
            }).toThrow();
        });
    });

    describe('dateFromCronExpression daylight saving time', function () {
        test('rolls a nonexistent wall-clock time forward on spring forward', function () {
            /*
             * America/New_York jumps 02:00 to 03:00 on 2023-03-12, so a 02:30 daily job has no
             * 02:30 to fire at. The clock reads 03:30 at 07:30 UTC, which is where it lands.
             */
            const result = dateFromCronExpression(
                '30 2 * * *',
                new Date('2023-03-12T06:00:00.000Z'),
                'America/New_York',
            );
            expect(result).toEqual(new Date('2023-03-12T07:30:00.000Z'));
        });

        test('keeps a daily job at the same wall-clock time across spring forward', function () {
            const beforeTransition = dateFromCronExpression(
                '30 2 * * *',
                new Date('2023-03-10T12:00:00.000Z'),
                'America/New_York',
            );
            // 02:30 EST is 07:30 UTC
            expect(beforeTransition).toEqual(new Date('2023-03-11T07:30:00.000Z'));

            const afterTransition = dateFromCronExpression(
                '30 2 * * *',
                new Date('2023-03-12T08:00:00.000Z'),
                'America/New_York',
            );
            // 02:30 EDT is 06:30 UTC
            expect(afterTransition).toEqual(new Date('2023-03-13T06:30:00.000Z'));
        });

        test('fires an ambiguous wall-clock time once on fall back', function () {
            /*
             * America/New_York repeats 01:00 to 02:00 on 2023-11-05, so 01:30 happens twice.
             * The first (EDT, 05:30 UTC) wins, and the next occurrence is the following day.
             */
            const firstOccurrence = dateFromCronExpression(
                '30 1 * * *',
                new Date('2023-11-05T04:00:00.000Z'),
                'America/New_York',
            );
            expect(firstOccurrence).toEqual(new Date('2023-11-05T05:30:00.000Z'));

            const afterFirstOccurrence = dateFromCronExpression('30 1 * * *', firstOccurrence, 'America/New_York');
            // The repeated 01:30 EST (06:30 UTC) is skipped, so this is the next day
            expect(afterFirstOccurrence).toEqual(new Date('2023-11-06T06:30:00.000Z'));
        });

        test('fires a wildcard-hour job on both passes of the repeated hour', function () {
            /*
             * A wildcard hour field means every hour on the real timeline, so the repeated
             * 01:00 fires twice, at 05:00 UTC (EDT) and again at 06:00 UTC (EST).
             */
            let cursor = new Date('2023-11-05T04:00:00.000Z');
            const occurrences: string[] = [];
            for(let index = 0; index < 5; index = index + 1) {
                cursor = dateFromCronExpression('0 * * * *', cursor, 'America/New_York');
                occurrences.push(cursor.toISOString());
            }
            expect(occurrences).toEqual([
                '2023-11-05T05:00:00.000Z',
                '2023-11-05T06:00:00.000Z',
                '2023-11-05T07:00:00.000Z',
                '2023-11-05T08:00:00.000Z',
                '2023-11-05T09:00:00.000Z',
            ]);
        });

        test('fires a restricted-hour job once through the repeated hour', function () {
            // Pinning the hour to 1 makes the second pass of 01:15 through 01:45 a repeat, so it is skipped
            let cursor = new Date('2023-11-05T04:00:00.000Z');
            const occurrences: string[] = [];
            for(let index = 0; index < 6; index = index + 1) {
                cursor = dateFromCronExpression('*/15 1 * * *', cursor, 'America/New_York');
                occurrences.push(cursor.toISOString());
            }
            expect(occurrences).toEqual([
                '2023-11-05T05:00:00.000Z',
                '2023-11-05T05:15:00.000Z',
                '2023-11-05T05:30:00.000Z',
                '2023-11-05T05:45:00.000Z',
                '2023-11-06T06:00:00.000Z',
                '2023-11-06T06:15:00.000Z',
            ]);
        });

        test('walks every-minute jobs continuously through the repeated hour', function () {
            let cursor = new Date('2023-11-05T05:57:00.000Z');
            const occurrences: string[] = [];
            for(let index = 0; index < 4; index = index + 1) {
                cursor = dateFromCronExpression('* * * * *', cursor, 'America/New_York');
                occurrences.push(cursor.toISOString());
            }
            // No minute is skipped and none is repeated, because the absolute timeline is continuous
            expect(occurrences).toEqual([
                '2023-11-05T05:58:00.000Z',
                '2023-11-05T05:59:00.000Z',
                '2023-11-05T06:00:00.000Z',
                '2023-11-05T06:01:00.000Z',
            ]);
        });

        test('walks half-hourly jobs through the skipped hour on spring forward', function () {
            let cursor = new Date('2023-03-12T06:45:00.000Z');
            const occurrences: string[] = [];
            for(let index = 0; index < 4; index = index + 1) {
                cursor = dateFromCronExpression('*/30 * * * *', cursor, 'America/New_York');
                occurrences.push(cursor.toISOString());
            }
            expect(occurrences).toEqual([
                '2023-03-12T07:00:00.000Z',
                '2023-03-12T07:30:00.000Z',
                '2023-03-12T08:00:00.000Z',
                '2023-03-12T08:30:00.000Z',
            ]);
        });

        test('handles a southern hemisphere transition', function () {
            // Australia/Sydney falls back 03:00 to 02:00 on 2023-04-02
            let cursor = new Date('2023-03-31T12:00:00.000Z');
            const occurrences: string[] = [];
            for(let index = 0; index < 4; index = index + 1) {
                cursor = dateFromCronExpression('30 2 * * *', cursor, 'Australia/Sydney');
                occurrences.push(cursor.toISOString());
            }
            expect(occurrences).toEqual([
                '2023-03-31T15:30:00.000Z',
                '2023-04-01T15:30:00.000Z',
                '2023-04-02T16:30:00.000Z',
                '2023-04-03T16:30:00.000Z',
            ]);
        });

        test('keeps a fixed-offset zone stable year round', function () {
            // Asia/Kolkata never observes daylight saving time and sits at UTC+05:30
            expect(dateFromCronExpression('0 9 * * *', new Date('2023-06-15T00:00:00.000Z'), 'Asia/Kolkata')).toEqual(
                new Date('2023-06-15T03:30:00.000Z'),
            );
            expect(dateFromCronExpression('0 9 * * *', new Date('2023-12-15T00:00:00.000Z'), 'Asia/Kolkata')).toEqual(
                new Date('2023-12-15T03:30:00.000Z'),
            );
        });

        test('resolves a monthly job in a zone west of UTC across a month boundary', function () {
            // Midnight on the 1st in Los Angeles is 07:00 UTC during daylight saving time
            expect(
                dateFromCronExpression('0 0 1 * *', new Date('2023-06-15T00:00:00.000Z'), 'America/Los_Angeles'),
            ).toEqual(new Date('2023-07-01T07:00:00.000Z'));
        });
    });
});
