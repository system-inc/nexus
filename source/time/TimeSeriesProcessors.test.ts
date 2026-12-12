/*
 * Holds the time series buckets to the zone's calendar: keyed in the test environment's UTC as they always were, in the
 * zone in effect when it is another, in the zone named over either, and across a daylight saving change, where a day
 * bucket is 23 hours long and an hour bucket the clocks skip never appears.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { TimeIntervalKind } from '@nexus/source/time/TimeInterval';
import {
    calculateTimeIntervalValueStartAndEndDate,
    convertIntervalValueToDate,
    differenceInTimeIntervals,
    fillMissingTimeIntervalValuesWithZeroes,
    formatTimeIntervalKey,
    getTimeIntervalStart,
} from '@nexus/source/time/TimeSeriesProcessors';
import { runWithTimeZone } from '@nexus/source/time/TimeZone';
import { timeZoneFixedAdapter } from '@nexus/source/time/time-zone/TimeZoneFixedAdapter';

// 03:00 UTC on Thursday January 15 2026 is still 20:00 on Wednesday January 14 in Denver.
const moment = new Date('2026-01-15T03:00:00.000Z');

// What work answers when the zone in effect is Denver's, as a page read there runs.
function inDenver<Result>(work: () => Result): Result {
    return runWithTimeZone(timeZoneFixedAdapter('America/Denver'), work);
}

// The keys of a range's buckets, every total zero.
function keysOf(points: readonly { readonly timeIntervalValue: string | number }[]): string[] {
    return points.map(function(point) {
        return String(point.timeIntervalValue);
    });
}

Test.group('TimeSeriesProcessors', function() {
    Test.table(
        'keys a moment by the wall clock of the zone in effect',
        [
            {
                name: 'by minute',
                interval: TimeIntervalKind.Minute,
                inUtc: '2026-01-15T03:00:00',
                inDenver: '2026-01-14T20:00:00',
            },
            {
                name: 'by hour',
                interval: TimeIntervalKind.Hour,
                inUtc: '2026-01-15T03:00:00',
                inDenver: '2026-01-14T20:00:00',
            },
            { name: 'by day', interval: TimeIntervalKind.Day, inUtc: '2026-01-15', inDenver: '2026-01-14' },
            { name: 'by week', interval: TimeIntervalKind.Week, inUtc: '2026-W03', inDenver: '2026-W03' },
            { name: 'by month', interval: TimeIntervalKind.Month, inUtc: '2026-01', inDenver: '2026-01' },
            { name: 'by quarter', interval: TimeIntervalKind.Quarter, inUtc: '2026-Q1', inDenver: '2026-Q1' },
            { name: 'by year', interval: TimeIntervalKind.Year, inUtc: '2026', inDenver: '2026' },
            { name: 'by hour of the day', interval: TimeIntervalKind.HourOfDay, inUtc: '3', inDenver: '20' },
            {
                name: 'by day of the week',
                interval: TimeIntervalKind.DayOfWeek,
                inUtc: 'Thursday',
                inDenver: 'Wednesday',
            },
            { name: 'by day of the month', interval: TimeIntervalKind.DayOfMonth, inUtc: '15', inDenver: '14' },
            { name: 'by month of the year', interval: TimeIntervalKind.MonthOfYear, inUtc: '1', inDenver: '1' },
        ],
        function(testContext, row) {
            Assert.equal(formatTimeIntervalKey(moment, row.interval), row.inUtc);
            Assert.equal(
                inDenver(function() {
                    return formatTimeIntervalKey(moment, row.interval);
                }),
                row.inDenver,
            );
        },
    );

    Test.case('keys and buckets in the zone named over the zone in effect', function() {
        const answered = inDenver(function() {
            return {
                key: formatTimeIntervalKey(moment, TimeIntervalKind.Day, { timeZone: 'UTC' }),
                start: getTimeIntervalStart(moment, TimeIntervalKind.Day, { timeZone: 'UTC' }).toISOString(),
                tokyoKey: formatTimeIntervalKey(moment, TimeIntervalKind.Hour, { timeZone: 'Asia/Tokyo' }),
            };
        });
        Assert.equal(answered, {
            key: '2026-01-15',
            start: '2026-01-15T00:00:00.000Z',
            tokyoKey: '2026-01-15T12:00:00',
        });
    });

    Test.case('fills a range with a bucket for each day of the zone in effect', function() {
        const start = new Date('2026-01-14T03:00:00.000Z');
        const end = new Date('2026-01-16T03:00:00.000Z');
        const data = [{ timeIntervalValue: '2026-01-14', total: 4 }];

        Assert.equal(fillMissingTimeIntervalValuesWithZeroes(data, start, end, TimeIntervalKind.Day), [
            { timeIntervalValue: '2026-01-14', total: 4 },
            { timeIntervalValue: '2026-01-15', total: 0 },
            { timeIntervalValue: '2026-01-16', total: 0 },
        ]);
        Assert.equal(
            inDenver(function() {
                return fillMissingTimeIntervalValuesWithZeroes(data, start, end, TimeIntervalKind.Day);
            }),
            [
                { timeIntervalValue: '2026-01-13', total: 0 },
                { timeIntervalValue: '2026-01-14', total: 4 },
                { timeIntervalValue: '2026-01-15', total: 0 },
            ],
        );
    });

    Test.case('turns a key back into the moment its zone shows it, and bounds it there', function() {
        const answered = inDenver(function() {
            return {
                day: convertIntervalValueToDate('2026-01-14', TimeIntervalKind.Day)?.toISOString(),
                hour: convertIntervalValueToDate('2026-01-14T20:00:00', TimeIntervalKind.Hour)?.toISOString(),
                month: calculateTimeIntervalValueStartAndEndDate('2026-01', TimeIntervalKind.Month),
                roundTrip: convertIntervalValueToDate(
                    formatTimeIntervalKey(moment, TimeIntervalKind.Minute),
                    TimeIntervalKind.Minute,
                )?.toISOString(),
            };
        });
        Assert.equal(answered, {
            day: '2026-01-14T07:00:00.000Z',
            hour: '2026-01-15T03:00:00.000Z',
            month: {
                startDate: new Date('2026-01-01T07:00:00.000Z'),
                endDate: new Date('2026-02-01T06:59:59.999Z'),
            },
            roundTrip: moment.toISOString(),
        });
        Assert.equal(
            convertIntervalValueToDate('2026-01-14', TimeIntervalKind.Day)?.toISOString(),
            '2026-01-14T00:00:00.000Z',
        );
    });

    Test.case('buckets the day Denver springs forward as 23 hours, and skips the hour its clocks skip', function() {
        const answered = inDenver(function() {
            const day = calculateTimeIntervalValueStartAndEndDate('2026-03-08', TimeIntervalKind.Day);
            return {
                dayHours:
                    day === undefined ? undefined : (day.endDate.getTime() + 1 - day.startDate.getTime()) / 3_600_000,
                hours: keysOf(
                    fillMissingTimeIntervalValuesWithZeroes(
                        [],
                        new Date('2026-03-08T08:00:00.000Z'),
                        new Date('2026-03-08T10:30:00.000Z'),
                        TimeIntervalKind.Hour,
                    ),
                ),
                days: differenceInTimeIntervals(
                    new Date('2026-03-08T06:00:00.000Z'),
                    new Date('2026-03-09T05:00:00.000Z'),
                    TimeIntervalKind.Day,
                ),
            };
        });
        Assert.equal(answered, {
            dayHours: 23,
            // 01:00 MST, then 03:00 and 04:00 MDT: 02:00 never happens.
            hours: ['2026-03-08T01:00:00', '2026-03-08T03:00:00', '2026-03-08T04:00:00'],
            days: 1,
        });
    });

    Test.table(
        'keys a day at a year s edge by the ISO week and its week-numbering year',
        [
            { name: 'the last day of 2020, in its week 53', day: '2020-12-31', key: '2020-W53' },
            { name: 'the first Sunday of 2021, still in week 53 of 2020', day: '2021-01-03', key: '2020-W53' },
            { name: 'the first Monday of 2021, starting its week 1', day: '2021-01-04', key: '2021-W01' },
            { name: 'a Monday in December 2024, starting week 1 of 2025', day: '2024-12-30', key: '2025-W01' },
            { name: 'the last day of 2026, in its week 53', day: '2026-12-31', key: '2026-W53' },
            { name: 'the first day of 2027, still in week 53 of 2026', day: '2027-01-01', key: '2026-W53' },
            { name: 'the first Monday of 2027, starting its week 1', day: '2027-01-04', key: '2027-W01' },
        ],
        function(testContext, row) {
            Assert.equal(formatTimeIntervalKey(new Date(`${row.day}T12:00:00.000Z`), TimeIntervalKind.Week), row.key);
        },
    );

    Test.case('reads every day s week key back as the Monday its ISO week starts, across three year edges', function() {
        const dayMilliseconds = 86_400_000;
        const misread: string[] = [];
        // A month either side of the edges of 2020 into 2021, 2024 into 2025 and 2026 into 2027.
        for(const year of [2020, 2024, 2026]) {
            for(let dayIndex = 0; dayIndex < 62; dayIndex++) {
                const day = new Date(Date.UTC(year, 11, 1, 12) + dayIndex * dayMilliseconds);
                for(const timeZone of ['UTC', 'America/Denver']) {
                    const key = formatTimeIntervalKey(day, TimeIntervalKind.Week, { timeZone });
                    const monday = convertIntervalValueToDate(key, TimeIntervalKind.Week, { timeZone });
                    const weekStart = getTimeIntervalStart(day, TimeIntervalKind.Week, { timeZone });
                    if(
                        monday === undefined ||
                        monday.getTime() !== weekStart.getTime() ||
                        formatTimeIntervalKey(monday, TimeIntervalKind.Week, { timeZone }) !== key
                    ) {
                        misread.push(`${day.toISOString()} in ${timeZone} as ${key}`);
                    }
                }
            }
        }
        Assert.equal(misread, []);

        // The Monday at midnight in the zone, which in Denver is 07:00 `UTC`.
        Assert.equal(
            inDenver(function() {
                return convertIntervalValueToDate('2026-W01', TimeIntervalKind.Week)?.toISOString();
            }),
            '2025-12-29T07:00:00.000Z',
        );
        Assert.equal(calculateTimeIntervalValueStartAndEndDate('2026-W53', TimeIntervalKind.Week), {
            startDate: new Date('2026-12-28T00:00:00.000Z'),
            endDate: new Date('2027-01-03T23:59:59.999Z'),
        });
    });

    Test.case('fills a range across a year s edge with a bucket for each ISO week', function() {
        Assert.equal(
            keysOf(
                fillMissingTimeIntervalValuesWithZeroes(
                    [],
                    new Date('2026-12-23T12:00:00.000Z'),
                    new Date('2027-01-06T12:00:00.000Z'),
                    TimeIntervalKind.Week,
                ),
            ),
            ['2026-W52', '2026-W53', '2027-W01'],
        );
    });

    Test.table(
        'reads no week from a week key its year does not have',
        [
            { name: 'week 53 of a year of 52', key: '2025-W53' },
            { name: 'week 0', key: '2026-W00' },
            { name: 'week 54', key: '2026-W54' },
            { name: 'a key of another interval', key: '2026-01' },
        ],
        function(testContext, row) {
            Assert.equal(convertIntervalValueToDate(row.key, TimeIntervalKind.Week), undefined);
        },
    );

    Test.table(
        'reads no moment from a cyclic interval s key, which names a place in a cycle',
        [
            { name: 'an hour of the day', interval: TimeIntervalKind.HourOfDay, key: '20' },
            { name: 'a day of the week', interval: TimeIntervalKind.DayOfWeek, key: 'Wednesday' },
            { name: 'a day of the month', interval: TimeIntervalKind.DayOfMonth, key: '14' },
            { name: 'a week of the year', interval: TimeIntervalKind.WeekOfYear, key: '42' },
            { name: 'a month of the year', interval: TimeIntervalKind.MonthOfYear, key: '1' },
        ],
        function(testContext, row) {
            Assert.equal(convertIntervalValueToDate(row.key, row.interval), undefined);
            Assert.equal(calculateTimeIntervalValueStartAndEndDate(row.key, row.interval), undefined);
        },
    );

    Test.case('reads no moment from a key not in its interval s shape', function() {
        Assert.equal(convertIntervalValueToDate('2026-04', TimeIntervalKind.Day), undefined);
        Assert.equal(convertIntervalValueToDate('not a time', TimeIntervalKind.Hour), undefined);
        Assert.equal(calculateTimeIntervalValueStartAndEndDate('2026-04', TimeIntervalKind.Day), undefined);
        // The backend's `UTC` hour keys end in `.000Z`, which still read as the moment they name.
        Assert.equal(
            convertIntervalValueToDate('2026-01-15T03:00:00.000Z', TimeIntervalKind.Hour)?.toISOString(),
            '2026-01-15T03:00:00.000Z',
        );
    });

    Test.case('keys a week s days by their weekday names in order, in the zone in effect', function() {
        const dayMilliseconds = 86_400_000;
        // Monday January 12 2026 at 03:00 `UTC` is still Sunday January 11 in Denver.
        const firstDay = new Date('2026-01-12T03:00:00.000Z');
        const days: Date[] = [];
        for(let dayIndex = 0; dayIndex < 7; dayIndex++) {
            days.push(new Date(firstDay.getTime() + dayIndex * dayMilliseconds));
        }
        const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
        Assert.equal(
            days.map(function(day) {
                return formatTimeIntervalKey(day, TimeIntervalKind.DayOfWeek);
            }),
            weekdays,
        );
        Assert.equal(
            inDenver(function() {
                return days.map(function(day) {
                    return formatTimeIntervalKey(day, TimeIntervalKind.DayOfWeek);
                });
            }),
            ['Sunday', ...weekdays.slice(0, 6)],
        );
        // And the backend's weekday names sort Sunday through Saturday.
        Assert.equal(
            keysOf(
                fillMissingTimeIntervalValuesWithZeroes(
                    weekdays.map(function(weekday) {
                        return { timeIntervalValue: weekday, total: 1 };
                    }),
                    firstDay,
                    new Date('2026-01-18T03:00:00.000Z'),
                    TimeIntervalKind.DayOfWeek,
                ),
            ),
            ['Sunday', ...weekdays.slice(0, 6)],
        );
    });
});
