// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import * as Cron from '@nexus/source/time/cron/Cron';
import {
    cronExpressionIsValid,
    dateFromCronExpression,
    getNextCronOccurrences,
    parseCronExpression,
} from '@nexus/source/time/cron/Cron';

const fixedDate = new Date('2023-06-15T14:30:25.000Z'); // Thursday
const fixedTimestamp = fixedDate.getTime();

Test.group('Cron', function() {
    Test.case('reads a fixed schedule from the same validated fields used for its next date', function() {
        const expression = '57 8 * * 1';
        Assert.equal(parseCronExpression(`  ${expression}  `), {
            minute: 57,
            hour: 8,
            dayOfMonth: '*',
            month: '*',
            dayOfWeek: 1,
            raw: expression,
        });
        const start = new Date('2024-01-01T08:57:00Z');
        const end = new Date('2024-01-08T08:57:00Z');
        Assert.equal(getNextCronOccurrences(expression, start, end), [start, end]);
        Assert.equal(dateFromCronExpression(expression, start), end);
    });

    Test.case('checks the scheduled minute before flooring an inclusive occurrence and applying the cap', function() {
        const start = new Date('2024-01-01T08:57:00.001Z');
        const end = new Date('2024-01-04T08:57:00Z');
        Assert.equal(getNextCronOccurrences('57 8 * * *', start, end, { floorToHour: true, maximumOccurrences: 2 }), [
            new Date('2024-01-02T08:00:00Z'),
            new Date('2024-01-03T08:00:00Z'),
        ]);
        Assert.empty(getNextCronOccurrences('57 8 * * *', start, end, { maximumOccurrences: 0 }));
    });

    Test.case('keeps the bounded monthly series UTC rollover for a missing day of the month', function() {
        Assert.equal(
            getNextCronOccurrences('0 12 31 * *', new Date('2023-02-01T00:00:00Z'), new Date('2023-03-31T23:59:00Z')),
            [new Date('2023-03-03T12:00:00Z')],
        );
    });

    Test.case('refuses malformed numeric fields before they can become a fixed schedule', function() {
        const expression = '12junk 8 * * *';
        Assert.equal(cronExpressionIsValid(expression), false);
        Assert.equal(parseCronExpression(expression), null);
        Assert.empty(getNextCronOccurrences(expression, fixedDate, fixedDate));
        Assert.throws(() => dateFromCronExpression(expression, fixedDate), { message: /not a number/ });
    });

    Test.group('cronExpressionIsValid', function() {
        Test.case('accepts the L / LW / nL / n#m special tokens', function() {
            Assert.equal(cronExpressionIsValid('0 0 L * *'), true); // last day
            Assert.equal(cronExpressionIsValid('0 0 LW * *'), true); // last weekday
            Assert.equal(cronExpressionIsValid('0 0 15W * *'), true); // nearest weekday
            Assert.equal(cronExpressionIsValid('0 0 * * 5L'), true); // last Friday
            Assert.equal(cronExpressionIsValid('0 0 * * 1#1'), true); // first Monday
        });

        Test.case('still rejects malformed special tokens', function() {
            Assert.equal(cronExpressionIsValid('0 0 * * 9#1'), false); // weekday > 7
            Assert.equal(cronExpressionIsValid('0 0 * * 1#6'), false); // nth > 5
            Assert.equal(cronExpressionIsValid('0 0 32W * *'), false); // day > 31
        });

        Test.case('every expression preset validates', function() {
            for(const preset of Cron.CronPresets) Assert.true(cronExpressionIsValid(preset.expression), preset.label);
            for(const [name, value] of Object.entries(Cron)) {
                if(name.startsWith('Cron') && typeof value === 'string') {
                    Assert.equal([name, cronExpressionIsValid(value)], [name, true]);
                }
            }
        });

        Test.case('returns true for valid basic cron expressions', function() {
            Assert.equal(cronExpressionIsValid('* * * * *'), true);
            Assert.equal(cronExpressionIsValid('0 0 * * *'), true);
            Assert.equal(cronExpressionIsValid('30 14 * * *'), true);
            Assert.equal(cronExpressionIsValid('0 9 * * 1-5'), true);
            Assert.equal(cronExpressionIsValid('*/5 * * * *'), true);
        });

        Test.case('returns true for valid minute values', function() {
            Assert.equal(cronExpressionIsValid('0 * * * *'), true);
            Assert.equal(cronExpressionIsValid('59 * * * *'), true);
            Assert.equal(cronExpressionIsValid('*/15 * * * *'), true);
            Assert.equal(cronExpressionIsValid('0,15,30,45 * * * *'), true);
            Assert.equal(cronExpressionIsValid('0-30 * * * *'), true);
        });

        Test.case('returns true for valid hour values', function() {
            Assert.equal(cronExpressionIsValid('* 0 * * *'), true);
            Assert.equal(cronExpressionIsValid('* 23 * * *'), true);
            Assert.equal(cronExpressionIsValid('* */6 * * *'), true);
            Assert.equal(cronExpressionIsValid('* 9,12,15 * * *'), true);
            Assert.equal(cronExpressionIsValid('* 9-17 * * *'), true);
        });

        Test.case('returns true for valid day of month values', function() {
            Assert.equal(cronExpressionIsValid('* * 1 * *'), true);
            Assert.equal(cronExpressionIsValid('* * 31 * *'), true);
            Assert.equal(cronExpressionIsValid('* * */7 * *'), true);
            Assert.equal(cronExpressionIsValid('* * 1,15 * *'), true);
            Assert.equal(cronExpressionIsValid('* * 1-15 * *'), true);
        });

        Test.case('returns true for valid month values', function() {
            Assert.equal(cronExpressionIsValid('* * * 1 *'), true);
            Assert.equal(cronExpressionIsValid('* * * 12 *'), true);
            Assert.equal(cronExpressionIsValid('* * * */3 *'), true);
            Assert.equal(cronExpressionIsValid('* * * 1,6,12 *'), true);
            Assert.equal(cronExpressionIsValid('* * * 3-9 *'), true);
        });

        Test.case('returns true for valid day of week values', function() {
            Assert.equal(cronExpressionIsValid('* * * * 0'), true); // Sunday
            Assert.equal(cronExpressionIsValid('* * * * 7'), true); // Sunday (alternative)
            Assert.equal(cronExpressionIsValid('* * * * 1-5'), true); // Monday to Friday
            Assert.equal(cronExpressionIsValid('* * * * 1,3,5'), true); // Mon, Wed, Fri
            Assert.equal(cronExpressionIsValid('* * * * */2'), true);
        });

        Test.case('returns true for complex valid expressions', function() {
            Assert.equal(cronExpressionIsValid('0 9-17/2 * * 1-5'), true);
            Assert.equal(cronExpressionIsValid('*/10 8-18 1,15 * *'), true);
            Assert.equal(cronExpressionIsValid('0 0 1 1,4,7,10 *'), true);
            Assert.equal(cronExpressionIsValid('30 6-18/3 * * 1-5'), true);
        });

        Test.case('returns false for invalid number of fields', function() {
            Assert.equal(cronExpressionIsValid(''), false);
            Assert.equal(cronExpressionIsValid('* * * *'), false); // Only 4 fields
            Assert.equal(cronExpressionIsValid('* * * * * *'), false); // 6 fields
            Assert.equal(cronExpressionIsValid('*'), false);
        });

        Test.case('returns false for invalid minute values', function() {
            Assert.equal(cronExpressionIsValid('-1 * * * *'), false);
            Assert.equal(cronExpressionIsValid('60 * * * *'), false);
            Assert.equal(cronExpressionIsValid('abc * * * *'), false);
            Assert.equal(cronExpressionIsValid('0-60 * * * *'), false);
        });

        Test.case('returns false for invalid hour values', function() {
            Assert.equal(cronExpressionIsValid('* -1 * * *'), false);
            Assert.equal(cronExpressionIsValid('* 24 * * *'), false);
            Assert.equal(cronExpressionIsValid('* xyz * * *'), false);
            Assert.equal(cronExpressionIsValid('* 0-24 * * *'), false);
        });

        Test.case('returns false for invalid day of month values', function() {
            Assert.equal(cronExpressionIsValid('* * 0 * *'), false);
            Assert.equal(cronExpressionIsValid('* * 32 * *'), false);
            Assert.equal(cronExpressionIsValid('* * day * *'), false);
            Assert.equal(cronExpressionIsValid('* * 1-32 * *'), false);
        });

        Test.case('returns false for invalid month values', function() {
            Assert.equal(cronExpressionIsValid('* * * 0 *'), false);
            Assert.equal(cronExpressionIsValid('* * * 13 *'), false);
            Assert.equal(cronExpressionIsValid('* * * jan *'), false);
            Assert.equal(cronExpressionIsValid('* * * 1-13 *'), false);
        });

        Test.case('returns false for invalid day of week values', function() {
            Assert.equal(cronExpressionIsValid('* * * * -1'), false);
            Assert.equal(cronExpressionIsValid('* * * * 8'), false);
            Assert.equal(cronExpressionIsValid('* * * * mon'), false);
            Assert.equal(cronExpressionIsValid('* * * * 0-8'), false);
        });

        Test.case('returns false for invalid range syntax', function() {
            Assert.equal(cronExpressionIsValid('5-2 * * * *'), false); // start > end
            Assert.equal(cronExpressionIsValid('* 10-5 * * *'), false); // start > end
            Assert.equal(cronExpressionIsValid('* * 15-10 * *'), false); // start > end
            Assert.equal(cronExpressionIsValid('1-2-3 * * * *'), false); // multiple dashes
        });

        Test.case('returns false for invalid step syntax', function() {
            Assert.equal(cronExpressionIsValid('*/0 * * * *'), false); // step cannot be 0
            Assert.equal(cronExpressionIsValid('*/-5 * * * *'), false); // negative step
            Assert.equal(cronExpressionIsValid('*/abc * * * *'), false); // non-numeric step
            Assert.equal(cronExpressionIsValid('*/60 * * * *'), false); // step out of range
        });

        Test.case('returns false for malformed expressions', function() {
            Assert.equal(cronExpressionIsValid('* * * * *,'), false);
            Assert.equal(cronExpressionIsValid(',* * * * *'), false);
            Assert.equal(cronExpressionIsValid('* * * * */'), false);
            Assert.equal(cronExpressionIsValid('/* * * * *'), false);
            Assert.equal(cronExpressionIsValid('* * * * *-'), false);
            Assert.equal(cronExpressionIsValid('-* * * * *'), false);
        });

        Test.case('handles whitespace correctly', function() {
            Assert.equal(cronExpressionIsValid('  * * * * *  '), true); // Leading/trailing spaces
            Assert.equal(cronExpressionIsValid('*  *  *  *  *'), true); // Multiple spaces between fields
            Assert.equal(cronExpressionIsValid('* \t * \t * \t * \t *'), true); // Tabs between fields
        });

        Test.case('returns false for missing fields', function() {
            Assert.equal(cronExpressionIsValid('* * * * '), false); // Missing last field
            Assert.equal(cronExpressionIsValid(' * * * *'), false); // Missing first field after trim + split
        });

        Test.case('validates comma-separated values correctly', function() {
            Assert.equal(cronExpressionIsValid('1,2,3 * * * *'), true);
            Assert.equal(cronExpressionIsValid('0,15,30,45 * * * *'), true);
            Assert.equal(cronExpressionIsValid('1,2,60 * * * *'), false); // One invalid value in list
            Assert.equal(cronExpressionIsValid('1,abc,3 * * * *'), false); // Non-numeric in list
            Assert.equal(cronExpressionIsValid('1,,3 * * * *'), false); // Empty value in list
        });

        Test.case('validates complex step expressions', function() {
            Assert.equal(cronExpressionIsValid('0-30/5 * * * *'), true);
            Assert.equal(cronExpressionIsValid('*/15 9-17/2 * * *'), true);
            Assert.equal(cronExpressionIsValid('0-60/5 * * * *'), false); // Range exceeds max
            Assert.equal(cronExpressionIsValid('0-30/0 * * * *'), false); // Step cannot be 0
        });
    });

    Test.group('dateFromCronExpression', function() {
        Test.case('parses every minute cron expression', function() {
            const result = dateFromCronExpression('* * * * *', fixedDate);
            Assert.equal(result, new Date('2023-06-15T14:31:00.000Z'));
        });

        Test.case('parses specific minute cron expression', function() {
            const result = dateFromCronExpression('45 * * * *', fixedDate);
            Assert.equal(result, new Date('2023-06-15T14:45:00.000Z'));
        });

        Test.case('parses daily at specific time cron expression', function() {
            const result = dateFromCronExpression('30 9 * * *', fixedDate);
            Assert.equal(result, new Date('2023-06-16T09:30:00.000Z'));
        });

        Test.case('parses weekly cron expression (every Monday)', function() {
            const result = dateFromCronExpression('0 9 * * 1', fixedDate);
            Assert.equal(result, new Date('2023-06-19T09:00:00.000Z'));
        });

        Test.case('parses monthly cron expression (1st of every month)', function() {
            const result = dateFromCronExpression('0 0 1 * *', fixedDate);
            Assert.equal(result, new Date('2023-07-01T00:00:00.000Z'));
        });

        Test.case('handles cron expression with specific month', function() {
            const result = dateFromCronExpression('0 12 15 12 *', fixedDate);
            Assert.equal(result, new Date('2023-12-15T12:00:00.000Z'));
        });

        Test.case('accepts timestamp as now parameter', function() {
            const result = dateFromCronExpression('* * * * *', fixedTimestamp);
            Assert.equal(result, new Date('2023-06-15T14:31:00.000Z'));
        });

        Test.case('handles timezone parameter', function() {
            const result = dateFromCronExpression('0 9 * * *', fixedDate, 'America/New_York');
            // 9am eastern daylight time is 13:00 UTC
            Assert.equal(result, new Date('2023-06-16T13:00:00.000Z'));
            Assert.true(result.getTime() > fixedDate.getTime());
        });

        Test.case('defaults to UTC timezone when not specified', function() {
            const result1 = dateFromCronExpression('0 15 * * *', fixedDate);
            const result2 = dateFromCronExpression('0 15 * * *', fixedDate, 'UTC');
            Assert.equal(result1, result2);
            Assert.equal(result1, new Date('2023-06-15T15:00:00.000Z'));
        });

        Test.case('handles complex cron with ranges and lists', function() {
            // Every 15 minutes between 9-17 on weekdays
            const result = dateFromCronExpression('0,15,30,45 9-17 * * 1-5', fixedDate);
            Assert.equal(result, new Date('2023-06-15T14:45:00.000Z'));
            Assert.true(result.getTime() > fixedDate.getTime());
        });

        Test.case('handles range with step', function() {
            const result = dateFromCronExpression('0 9-17/2 * * 1-5', fixedDate);
            Assert.equal(result, new Date('2023-06-15T15:00:00.000Z'));
        });

        Test.case('handles step values', function() {
            const result = dateFromCronExpression('*/5 * * * *', fixedDate);
            Assert.equal(result, new Date('2023-06-15T14:35:00.000Z'));
        });

        Test.case('handles last day of month', function() {
            const result = dateFromCronExpression('0 12 L * *', fixedDate);
            Assert.equal(result, new Date('2023-06-30T12:00:00.000Z'));
        });

        Test.case('handles last day of a leap February', function() {
            Assert.equal(
                dateFromCronExpression('0 0 L * *', new Date('2024-02-01T00:00:00.000Z')),
                new Date('2024-02-29T00:00:00.000Z'),
            );
            Assert.equal(
                dateFromCronExpression('0 0 L * *', new Date('2023-02-01T00:00:00.000Z')),
                new Date('2023-02-28T00:00:00.000Z'),
            );
        });

        Test.case('handles weekday specifiers', function() {
            // The last Friday of June 2023 is the 30th
            const result = dateFromCronExpression('0 12 * * 5L', fixedDate);
            Assert.equal(result, new Date('2023-06-30T12:00:00.000Z'));
            Assert.true(result.getTime() > fixedDate.getTime());
        });

        Test.case('rolls a last-weekday specifier into the next month', function() {
            // The last Friday of January 2024 is the 26th
            Assert.equal(
                dateFromCronExpression('0 0 * * 5L', new Date('2023-12-30T00:00:00.000Z')),
                new Date('2024-01-26T00:00:00.000Z'),
            );
        });

        Test.case('handles a last-Sunday specifier written as 7L', function() {
            Assert.equal(
                dateFromCronExpression('0 0 * * 7L', new Date('2023-06-15T00:00:00.000Z')),
                new Date('2023-06-25T00:00:00.000Z'),
            );
        });

        Test.case('handles nth weekday of month', function() {
            // The 2nd Tuesday of July 2023 is the 11th
            const result = dateFromCronExpression('0 12 * * 2#2', fixedDate);
            Assert.equal(result, new Date('2023-07-11T12:00:00.000Z'));
            Assert.true(result.getTime() > fixedDate.getTime());
        });

        Test.case('handles first weekday of month', function() {
            Assert.equal(
                dateFromCronExpression('0 0 * * 1#1', new Date('2023-06-15T00:00:00.000Z')),
                new Date('2023-07-03T00:00:00.000Z'),
            );
            Assert.equal(
                dateFromCronExpression('0 0 * * 0#1', new Date('2023-06-15T00:00:00.000Z')),
                new Date('2023-07-02T00:00:00.000Z'),
            );
        });

        Test.case('skips months without a 5th occurrence of a weekday', function() {
            // June 2023 has five Fridays, the last on the 30th
            Assert.equal(
                dateFromCronExpression('0 0 * * 5#5', new Date('2023-06-15T00:00:00.000Z')),
                new Date('2023-06-30T00:00:00.000Z'),
            );
        });

        Test.case('returns next occurrence when current time matches', function() {
            const exactTime = new Date('2023-06-15T14:30:00.000Z');
            const result = dateFromCronExpression('30 14 * * *', exactTime);
            Assert.equal(result, new Date('2023-06-16T14:30:00.000Z'));
        });

        Test.case('handles yearly cron expression', function() {
            const result = dateFromCronExpression('0 0 1 1 *', fixedDate);
            Assert.equal(result, new Date('2024-01-01T00:00:00.000Z'));
        });

        Test.case('handles different timezone formats', function() {
            const result1 = dateFromCronExpression('0 9 * * *', fixedDate, 'Europe/London');
            const result2 = dateFromCronExpression('0 9 * * *', fixedDate, 'GMT');

            // London is on British Summer Time in June, so 9am local is 08:00 UTC
            Assert.equal(result1, new Date('2023-06-16T08:00:00.000Z'));
            Assert.equal(result2, new Date('2023-06-16T09:00:00.000Z'));
            Assert.true(result1.getTime() > fixedDate.getTime());
            Assert.true(result2.getTime() > fixedDate.getTime());
        });

        Test.case('throws error for invalid cron expression', function() {
            Assert.throws(function() {
                return dateFromCronExpression('invalid', fixedDate);
            });
        });

        Test.case('treats an empty cron expression as every minute', function() {
            const result = dateFromCronExpression('', fixedDate);
            Assert.equal(result, new Date('2023-06-15T14:31:00.000Z'));
        });

        Test.case('throws error for malformed cron expression', function() {
            Assert.throws(function() {
                return dateFromCronExpression('60 * * * *', fixedDate);
            });
        });

        Test.case('throws for the wrong number of fields', function() {
            Assert.throws(function() {
                return dateFromCronExpression('* * * *', fixedDate);
            });
            Assert.throws(function() {
                return dateFromCronExpression('* * * * * *', fixedDate);
            });
        });

        Test.case('throws for an invalid time zone', function() {
            Assert.throws(function() {
                return dateFromCronExpression('0 9 * * *', fixedDate, 'Not/AZone');
            });
        });

        Test.case('handles edge case of February 29th in leap year', function() {
            const leapYearDate = new Date('2024-02-28T12:00:00.000Z');
            const result = dateFromCronExpression('0 12 29 2 *', leapYearDate);
            Assert.equal(result, new Date('2024-02-29T12:00:00.000Z'));
        });

        Test.case('walks years forward to reach the next leap day', function() {
            Assert.equal(
                dateFromCronExpression('0 12 29 2 *', new Date('2023-06-15T00:00:00.000Z')),
                new Date('2024-02-29T12:00:00.000Z'),
            );
        });

        Test.case('handles different Date constructor scenarios', function() {
            const dateObject = new Date(2023, 5, 15, 14, 30, 25); // Month is 0-indexed
            const result = dateFromCronExpression('* * * * *', dateObject);
            Assert.instanceOf(result, Date);
            Assert.true(result.getTime() > dateObject.getTime());
        });

        Test.case('handles midnight crossover correctly', function() {
            const lateNight = new Date('2023-06-15T23:55:00.000Z');
            const result = dateFromCronExpression('0 0 * * *', lateNight);
            Assert.equal(result, new Date('2023-06-16T00:00:00.000Z'));
        });

        Test.case('ignores sub-minute precision in the start time', function() {
            Assert.equal(
                dateFromCronExpression('* * * * *', new Date('2023-06-15T14:30:00.500Z')),
                new Date('2023-06-15T14:31:00.000Z'),
            );
            Assert.equal(
                dateFromCronExpression('* * * * *', new Date('2023-06-15T14:30:00.000Z')),
                new Date('2023-06-15T14:31:00.000Z'),
            );
        });

        Test.case('treats Sunday as both 0 and 7', function() {
            const asZero = dateFromCronExpression('0 0 * * 0', fixedDate);
            const asSeven = dateFromCronExpression('0 0 * * 7', fixedDate);
            Assert.equal(asZero, new Date('2023-06-18T00:00:00.000Z'));
            Assert.equal(asSeven, asZero);
        });

        Test.case('unions day of month and day of week when both are restricted', function() {
            // Standard cron unions a restricted day of month with a restricted day of week, so the 13th and
            // every Friday both match, and Friday the 16th is the nearer of the two
            Assert.equal(dateFromCronExpression('0 0 13 * 5', fixedDate), new Date('2023-06-16T00:00:00.000Z'));
        });

        Test.case('skips months that lack the requested day of month', function() {
            // June has 30 days, so the next 31st is in July
            Assert.equal(
                dateFromCronExpression('0 0 31 * *', new Date('2023-06-15T00:00:00.000Z')),
                new Date('2023-07-31T00:00:00.000Z'),
            );
        });

        Test.case('handles step values in the day of month field', function() {
            Assert.equal(
                dateFromCronExpression('0 0 */7 * *', new Date('2023-06-15T00:00:00.000Z')),
                new Date('2023-06-22T00:00:00.000Z'),
            );
        });

        Test.case('handles a range with a step in the minute field', function() {
            Assert.equal(
                dateFromCronExpression('0-30/5 * * * *', new Date('2023-06-15T14:32:00.000Z')),
                new Date('2023-06-15T15:00:00.000Z'),
            );
        });

        Test.case('tolerates surrounding whitespace', function() {
            Assert.equal(
                dateFromCronExpression('  0 0 * * *  ', new Date('2023-06-15T00:00:00.000Z')),
                new Date('2023-06-16T00:00:00.000Z'),
            );
        });

        Test.case('rejects the LW and nW day of month tokens', function() {
            // cron-parser rejected both, so the scheduler never depended on them
            Assert.throws(function() {
                return dateFromCronExpression('0 0 LW * *', fixedDate);
            });
            Assert.throws(function() {
                return dateFromCronExpression('0 0 15W * *', fixedDate);
            });
        });

        Test.case('rejects a standalone L in the day of week field', function() {
            Assert.throws(function() {
                return dateFromCronExpression('0 0 * * L', fixedDate);
            });
        });

        Test.case('throws for a day of month that never occurs in the given month', function() {
            Assert.throws(function() {
                return dateFromCronExpression('0 0 30 2 *', fixedDate);
            });
        });
    });

    Test.group('dateFromCronExpression daylight saving time', function() {
        Test.case('rolls a nonexistent wall-clock time forward on spring forward', function() {
            /*
             * America/New_York jumps 02:00 to 03:00 on 2023-03-12, so a 02:30 daily job has no
             * 02:30 to fire at. The clock reads 03:30 at 07:30 UTC, which is where it lands.
             */
            const result = dateFromCronExpression(
                '30 2 * * *',
                new Date('2023-03-12T06:00:00.000Z'),
                'America/New_York',
            );
            Assert.equal(result, new Date('2023-03-12T07:30:00.000Z'));
        });

        Test.case('keeps a daily job at the same wall-clock time across spring forward', function() {
            const beforeTransition = dateFromCronExpression(
                '30 2 * * *',
                new Date('2023-03-10T12:00:00.000Z'),
                'America/New_York',
            );
            // 02:30 EST is 07:30 UTC
            Assert.equal(beforeTransition, new Date('2023-03-11T07:30:00.000Z'));

            const afterTransition = dateFromCronExpression(
                '30 2 * * *',
                new Date('2023-03-12T08:00:00.000Z'),
                'America/New_York',
            );
            // 02:30 EDT is 06:30 UTC
            Assert.equal(afterTransition, new Date('2023-03-13T06:30:00.000Z'));
        });

        Test.case('fires an ambiguous wall-clock time once on fall back', function() {
            /*
             * America/New_York repeats 01:00 to 02:00 on 2023-11-05, so 01:30 happens twice.
             * The first (EDT, 05:30 UTC) wins, and the next occurrence is the following day.
             */
            const firstOccurrence = dateFromCronExpression(
                '30 1 * * *',
                new Date('2023-11-05T04:00:00.000Z'),
                'America/New_York',
            );
            Assert.equal(firstOccurrence, new Date('2023-11-05T05:30:00.000Z'));

            const afterFirstOccurrence = dateFromCronExpression('30 1 * * *', firstOccurrence, 'America/New_York');
            // The repeated 01:30 EST (06:30 UTC) is skipped, so this is the next day
            Assert.equal(afterFirstOccurrence, new Date('2023-11-06T06:30:00.000Z'));
        });

        Test.case('fires a wildcard-hour job on both passes of the repeated hour', function() {
            /*
             * A wildcard hour field means every hour on the real timeline, so the repeated
             * 01:00 fires twice, at 05:00 UTC (EDT) and again at 06:00 UTC (EST).
             */
            let cursor = new Date('2023-11-05T04:00:00.000Z');
            const occurrences: string[] = [];
            for(let index = 0; index < 5; index += 1) {
                cursor = dateFromCronExpression('0 * * * *', cursor, 'America/New_York');
                occurrences.push(cursor.toISOString());
            }
            Assert.equal(occurrences, [
                '2023-11-05T05:00:00.000Z',
                '2023-11-05T06:00:00.000Z',
                '2023-11-05T07:00:00.000Z',
                '2023-11-05T08:00:00.000Z',
                '2023-11-05T09:00:00.000Z',
            ]);
        });

        Test.case('fires a restricted-hour job once through the repeated hour', function() {
            // Pinning the hour to 1 makes the second pass of 01:15 through 01:45 a repeat, so it is skipped
            let cursor = new Date('2023-11-05T04:00:00.000Z');
            const occurrences: string[] = [];
            for(let index = 0; index < 6; index += 1) {
                cursor = dateFromCronExpression('*/15 1 * * *', cursor, 'America/New_York');
                occurrences.push(cursor.toISOString());
            }
            Assert.equal(occurrences, [
                '2023-11-05T05:00:00.000Z',
                '2023-11-05T05:15:00.000Z',
                '2023-11-05T05:30:00.000Z',
                '2023-11-05T05:45:00.000Z',
                '2023-11-06T06:00:00.000Z',
                '2023-11-06T06:15:00.000Z',
            ]);
        });

        Test.case('walks every-minute jobs continuously through the repeated hour', function() {
            let cursor = new Date('2023-11-05T05:57:00.000Z');
            const occurrences: string[] = [];
            for(let index = 0; index < 4; index += 1) {
                cursor = dateFromCronExpression('* * * * *', cursor, 'America/New_York');
                occurrences.push(cursor.toISOString());
            }
            // No minute is skipped and none is repeated, because the absolute timeline is continuous
            Assert.equal(occurrences, [
                '2023-11-05T05:58:00.000Z',
                '2023-11-05T05:59:00.000Z',
                '2023-11-05T06:00:00.000Z',
                '2023-11-05T06:01:00.000Z',
            ]);
        });

        Test.case('walks half-hourly jobs through the skipped hour on spring forward', function() {
            let cursor = new Date('2023-03-12T06:45:00.000Z');
            const occurrences: string[] = [];
            for(let index = 0; index < 4; index += 1) {
                cursor = dateFromCronExpression('*/30 * * * *', cursor, 'America/New_York');
                occurrences.push(cursor.toISOString());
            }
            Assert.equal(occurrences, [
                '2023-03-12T07:00:00.000Z',
                '2023-03-12T07:30:00.000Z',
                '2023-03-12T08:00:00.000Z',
                '2023-03-12T08:30:00.000Z',
            ]);
        });

        Test.case('handles a southern hemisphere transition', function() {
            // Australia/Sydney falls back 03:00 to 02:00 on 2023-04-02
            let cursor = new Date('2023-03-31T12:00:00.000Z');
            const occurrences: string[] = [];
            for(let index = 0; index < 4; index += 1) {
                cursor = dateFromCronExpression('30 2 * * *', cursor, 'Australia/Sydney');
                occurrences.push(cursor.toISOString());
            }
            Assert.equal(occurrences, [
                '2023-03-31T15:30:00.000Z',
                '2023-04-01T15:30:00.000Z',
                '2023-04-02T16:30:00.000Z',
                '2023-04-03T16:30:00.000Z',
            ]);
        });

        Test.case('keeps a fixed-offset zone stable year round', function() {
            // Asia/Kolkata never observes daylight saving time and sits at UTC+05:30
            Assert.equal(
                dateFromCronExpression('0 9 * * *', new Date('2023-06-15T00:00:00.000Z'), 'Asia/Kolkata'),
                new Date('2023-06-15T03:30:00.000Z'),
            );
            Assert.equal(
                dateFromCronExpression('0 9 * * *', new Date('2023-12-15T00:00:00.000Z'), 'Asia/Kolkata'),
                new Date('2023-12-15T03:30:00.000Z'),
            );
        });

        Test.case('resolves a monthly job in a zone west of UTC across a month boundary', function() {
            // Midnight on the 1st in Los Angeles is 07:00 UTC during daylight saving time
            Assert.equal(
                dateFromCronExpression('0 0 1 * *', new Date('2023-06-15T00:00:00.000Z'), 'America/Los_Angeles'),
                new Date('2023-07-01T07:00:00.000Z'),
            );
        });
    });
});
