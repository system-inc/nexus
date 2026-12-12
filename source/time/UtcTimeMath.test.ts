// Holds UtcTimeMath to the calendar's hard dates, to the billing code it replaces, and to answering alike in any zone.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { builtinImportsReachedFrom, builtinImportText } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { decodeJsonOrThrow, encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';
import { addMonths, differenceInDays, endOfMonth } from '@nexus/source/time/TimeMath';
import {
    addUtcDays,
    addUtcMonths,
    addUtcYears,
    atUtcTimeOfDay,
    differenceInUtcDays,
    endOfUtcDay,
    endOfUtcMonth,
    getLastDayOfUtcMonth,
    isSameUtcDay,
    startOfUtcDay,
    subtractUtcDays,
    subtractUtcMonths,
    subtractUtcYears,
} from '@nexus/source/time/UtcTimeMath';
import { sweptMoments, utcAnswersInZone, UtcBillingSites } from '@nexus/source/time/tests/UtcBillingSites';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

// The fixture a child imports by its path.
const utcBillingSitesModule = Path.join(import.meta.dirname, 'tests', 'UtcBillingSites.ts');

// The moment an ISO text names, so a case reads in the calendar's own words.
function at(isoText: string): Date {
    return new Date(isoText);
}

// Eight years swept in this process, two of them leap years, each day at its edges and either side of the billing hour.
function billingSweepMoments(): Date[] {
    return sweptMoments(2023, 2030);
}

// The years a child sweeps: a leap year and the year after, each crossing a December 31 and a February's end.
const childFirstYear = 2024;
const childLastYear = 2025;

/*
 * Zones whose offsets pull the local calendar every way from `UTC`'s: behind with daylight saving time, ahead by a half
 * hour, the furthest ahead there is, and far behind. Each with its offsets mid January and mid July, as
 * getTimezoneOffset reads them, so a child that didn't take its zone fails on the offsets before anything else.
 */
const zones: readonly { readonly name: string; readonly offsetsInMinutes: readonly number[] }[] = [
    { name: 'America/Denver', offsetsInMinutes: [420, 360] },
    { name: 'Asia/Kolkata', offsetsInMinutes: [-330, -330] },
    { name: 'Pacific/Kiritimati', offsetsInMinutes: [-840, -840] },
    { name: 'Pacific/Pago_Pago', offsetsInMinutes: [660, 660] },
];

Test.group('UtcTimeMath', function() {
    Test.group('addUtcDays', function() {
        Test.table(
            'lands on the day it should, keeping the time of day',
            [
                {
                    name: 'December 31 into the next year',
                    from: '2025-12-31T13:00:00.000Z',
                    amount: 1,
                    to: '2026-01-01T13:00:00.000Z',
                },
                {
                    name: 'February 28 into February 29 in a leap year',
                    from: '2024-02-28T00:00:00.000Z',
                    amount: 1,
                    to: '2024-02-29T00:00:00.000Z',
                },
                {
                    name: 'February 28 into March 1 in a year without',
                    from: '2026-02-28T00:00:00.000Z',
                    amount: 1,
                    to: '2026-03-01T00:00:00.000Z',
                },
                {
                    name: 'February 28 into March 1 in 2100, a century year without',
                    from: '2100-02-28T12:00:00.000Z',
                    amount: 1,
                    to: '2100-03-01T12:00:00.000Z',
                },
                {
                    name: 'the last millisecond of January into February',
                    from: '2026-01-31T23:59:59.999Z',
                    amount: 1,
                    to: '2026-02-01T23:59:59.999Z',
                },
                {
                    name: 'January 31 across all of February',
                    from: '2026-01-31T13:00:00.000Z',
                    amount: 28,
                    to: '2026-02-28T13:00:00.000Z',
                },
                {
                    name: 'March 1 back to February 29',
                    from: '2024-03-01T00:00:00.000Z',
                    amount: -1,
                    to: '2024-02-29T00:00:00.000Z',
                },
                {
                    name: 'January 1 back into the year before',
                    from: '2026-01-01T00:00:00.000Z',
                    amount: -1,
                    to: '2025-12-31T00:00:00.000Z',
                },
                {
                    name: 'a whole leap year',
                    from: '2024-01-01T13:00:00.000Z',
                    amount: 366,
                    to: '2025-01-01T13:00:00.000Z',
                },
                { name: 'no days', from: '2026-06-17T08:30:00.000Z', amount: 0, to: '2026-06-17T08:30:00.000Z' },
            ],
            function(testContext, row) {
                Assert.equal(addUtcDays(at(row.from), row.amount).toISOString(), row.to);
            },
        );

        Test.case('subtracting is adding the negation', function() {
            Assert.equal(subtractUtcDays(at('2024-03-01T13:00:00.000Z'), 1), at('2024-02-29T13:00:00.000Z'));
        });
    });

    Test.group('addUtcMonths', function() {
        Test.table(
            'lands on the last day of a month too short, and keeps the day otherwise',
            [
                {
                    name: 'January 31 to February 28',
                    from: '2026-01-31T13:00:00.000Z',
                    amount: 1,
                    to: '2026-02-28T13:00:00.000Z',
                },
                {
                    name: 'January 31 to February 29 in a leap year',
                    from: '2024-01-31T13:00:00.000Z',
                    amount: 1,
                    to: '2024-02-29T13:00:00.000Z',
                },
                {
                    name: 'January 31 to February 28 in 2100',
                    from: '2100-01-31T13:00:00.000Z',
                    amount: 1,
                    to: '2100-02-28T13:00:00.000Z',
                },
                {
                    name: 'January 31 two months on to March 31',
                    from: '2026-01-31T13:00:00.000Z',
                    amount: 2,
                    to: '2026-03-31T13:00:00.000Z',
                },
                {
                    name: 'March 31 back to February 28',
                    from: '2026-03-31T13:00:00.000Z',
                    amount: -1,
                    to: '2026-02-28T13:00:00.000Z',
                },
                {
                    name: 'May 31 to June 30',
                    from: '2026-05-31T00:00:00.000Z',
                    amount: 1,
                    to: '2026-06-30T00:00:00.000Z',
                },
                {
                    name: 'December 31 into January 31 of the next year',
                    from: '2025-12-31T23:59:59.999Z',
                    amount: 1,
                    to: '2026-01-31T23:59:59.999Z',
                },
                {
                    name: 'January 15 back into December of the year before',
                    from: '2026-01-15T13:00:00.000Z',
                    amount: -1,
                    to: '2025-12-15T13:00:00.000Z',
                },
                {
                    name: 'the last millisecond of January to the last of February',
                    from: '2026-01-31T23:59:59.999Z',
                    amount: 1,
                    to: '2026-02-28T23:59:59.999Z',
                },
                {
                    name: 'February 28 to March 28, since the day it had is the day it keeps',
                    from: '2026-02-28T13:00:00.000Z',
                    amount: 1,
                    to: '2026-03-28T13:00:00.000Z',
                },
                { name: 'no months', from: '2026-01-31T08:30:00.000Z', amount: 0, to: '2026-01-31T08:30:00.000Z' },
            ],
            function(testContext, row) {
                Assert.equal(addUtcMonths(at(row.from), row.amount).toISOString(), row.to);
                Assert.equal(
                    addUtcMonths(at(row.from), row.amount, { whenDayIsMissing: 'UseLastDay' }).toISOString(),
                    row.to,
                    'UseLastDay is the default',
                );
            },
        );

        Test.table(
            'rolls the missing days into the next month when told to',
            [
                {
                    name: 'January 31 to March 3',
                    from: '2026-01-31T13:00:00.000Z',
                    amount: 1,
                    to: '2026-03-03T13:00:00.000Z',
                },
                {
                    name: 'January 31 to March 2 in a leap year',
                    from: '2024-01-31T13:00:00.000Z',
                    amount: 1,
                    to: '2024-03-02T13:00:00.000Z',
                },
                {
                    name: 'March 31 back to March 3',
                    from: '2026-03-31T13:00:00.000Z',
                    amount: -1,
                    to: '2026-03-03T13:00:00.000Z',
                },
                {
                    name: 'May 31 to July 1',
                    from: '2026-05-31T00:00:00.000Z',
                    amount: 1,
                    to: '2026-07-01T00:00:00.000Z',
                },
                {
                    name: 'January 15, which needs no rolling, to February 15',
                    from: '2026-01-15T13:00:00.000Z',
                    amount: 1,
                    to: '2026-02-15T13:00:00.000Z',
                },
            ],
            function(testContext, row) {
                Assert.equal(
                    addUtcMonths(at(row.from), row.amount, { whenDayIsMissing: 'RollOver' }).toISOString(),
                    row.to,
                );
            },
        );

        Test.case('subtracting is adding the negation', function() {
            const date = at('2026-03-31T13:00:00.000Z');
            Assert.equal(subtractUtcMonths(date, 1), addUtcMonths(date, -1));
            Assert.equal(
                subtractUtcMonths(date, 1, { whenDayIsMissing: 'RollOver' }),
                addUtcMonths(date, -1, { whenDayIsMissing: 'RollOver' }),
            );
        });
    });

    Test.group('addUtcYears', function() {
        Test.case('takes February 29 to February 28 by default', function() {
            Assert.equal(addUtcYears(at('2024-02-29T13:00:00.000Z'), 1).toISOString(), '2025-02-28T13:00:00.000Z');
        });

        Test.case('takes February 29 to March 1 when rolling over, as setUTCFullYear does', function() {
            const leapDay = at('2024-02-29T13:00:00.000Z');
            const byHand = new Date(leapDay);
            byHand.setUTCFullYear(byHand.getUTCFullYear() + 1);

            Assert.equal(
                addUtcYears(leapDay, 1, { whenDayIsMissing: 'RollOver' }).toISOString(),
                '2025-03-01T13:00:00.000Z',
            );
            Assert.equal(addUtcYears(leapDay, 1, { whenDayIsMissing: 'RollOver' }), byHand);
        });

        Test.case('takes February 29 to February 29 four years on', function() {
            Assert.equal(addUtcYears(at('2024-02-29T13:00:00.000Z'), 4).toISOString(), '2028-02-29T13:00:00.000Z');
        });

        Test.case('subtracting is adding the negation', function() {
            const leapDay = at('2024-02-29T13:00:00.000Z');
            Assert.equal(subtractUtcYears(leapDay, 1), addUtcYears(leapDay, -1));
        });
    });

    Test.group('the end of a month and of a day', function() {
        Test.table(
            'endOfUtcMonth reaches the last millisecond of the month',
            [
                {
                    name: 'February in a year without a leap day',
                    from: '2026-02-10T08:00:00.000Z',
                    to: '2026-02-28T23:59:59.999Z',
                },
                { name: 'February in a leap year', from: '2024-02-01T00:00:00.000Z', to: '2024-02-29T23:59:59.999Z' },
                { name: 'February in 2100', from: '2100-02-15T00:00:00.000Z', to: '2100-02-28T23:59:59.999Z' },
                { name: 'December', from: '2025-12-31T00:00:00.000Z', to: '2025-12-31T23:59:59.999Z' },
                { name: 'April, of 30 days', from: '2026-04-30T23:59:59.998Z', to: '2026-04-30T23:59:59.999Z' },
                {
                    name: 'a month from its own last millisecond',
                    from: '2026-01-31T23:59:59.999Z',
                    to: '2026-01-31T23:59:59.999Z',
                },
                {
                    name: 'the next month one millisecond later',
                    from: '2026-02-01T00:00:00.000Z',
                    to: '2026-02-28T23:59:59.999Z',
                },
            ],
            function(testContext, row) {
                Assert.equal(endOfUtcMonth(at(row.from)).toISOString(), row.to);
            },
        );

        Test.table(
            'getLastDayOfUtcMonth reads how many days a month has',
            [
                { name: 'February 2026', from: '2026-02-28T23:59:59.999Z', lastDay: 28 },
                { name: 'February 2024', from: '2024-02-01T00:00:00.000Z', lastDay: 29 },
                { name: 'February 2000, a century leap year', from: '2000-02-01T00:00:00.000Z', lastDay: 29 },
                { name: 'February 2100', from: '2100-02-01T00:00:00.000Z', lastDay: 28 },
                { name: 'June', from: '2026-06-17T12:00:00.000Z', lastDay: 30 },
                { name: 'December', from: '2026-12-31T23:59:59.999Z', lastDay: 31 },
            ],
            function(testContext, row) {
                Assert.equal(getLastDayOfUtcMonth(at(row.from)), row.lastDay);
            },
        );

        Test.case('reads a year below 100 as itself, not as one in the 1900s', function() {
            // Date.UTC reads a year below 100 as 1900 more, so the answers must stay in year 4, a leap year.
            const yearFour = new Date(0);
            yearFour.setUTCFullYear(4, 1, 10);
            Assert.equal(getLastDayOfUtcMonth(yearFour), 29);
            Assert.equal(endOfUtcMonth(yearFour).getUTCFullYear(), 4);
            Assert.equal(addUtcMonths(yearFour, 1).getUTCFullYear(), 4);
        });

        Test.case('startOfUtcDay and endOfUtcDay bound the day in UTC', function() {
            const moment = at('2026-06-17T21:45:30.500Z');
            Assert.equal(startOfUtcDay(moment).toISOString(), '2026-06-17T00:00:00.000Z');
            Assert.equal(endOfUtcDay(moment).toISOString(), '2026-06-17T23:59:59.999Z');
        });

        Test.case('atUtcTimeOfDay moves the time and keeps the day', function() {
            Assert.equal(atUtcTimeOfDay(at('2026-06-17T23:59:59.999Z'), 13).toISOString(), '2026-06-17T13:00:00.000Z');
            Assert.equal(
                atUtcTimeOfDay(at('2026-06-17T00:00:00.000Z'), 12, 55, 30, 250).toISOString(),
                '2026-06-17T12:55:30.250Z',
            );
        });
    });

    Test.group('differenceInUtcDays and isSameUtcDay', function() {
        Test.table(
            'count the calendar days between, whatever the time of day',
            [
                {
                    name: 'one millisecond across midnight',
                    later: '2026-06-18T00:00:00.000Z',
                    earlier: '2026-06-17T23:59:59.999Z',
                    days: 1,
                },
                {
                    name: 'nearly a whole day within one day',
                    later: '2026-06-17T23:59:59.999Z',
                    earlier: '2026-06-17T00:00:00.000Z',
                    days: 0,
                },
                {
                    name: 'across February 29',
                    later: '2024-03-01T00:00:00.000Z',
                    earlier: '2024-02-28T23:00:00.000Z',
                    days: 2,
                },
                {
                    name: 'across February 28 in a year without',
                    later: '2026-03-01T00:00:00.000Z',
                    earlier: '2026-02-28T23:00:00.000Z',
                    days: 1,
                },
                {
                    name: 'across December 31',
                    later: '2026-01-01T13:00:00.000Z',
                    earlier: '2025-12-31T13:00:00.000Z',
                    days: 1,
                },
                {
                    name: 'a whole leap year',
                    later: '2025-01-01T00:00:00.000Z',
                    earlier: '2024-01-01T23:59:59.999Z',
                    days: 366,
                },
                { name: 'backwards', later: '2026-06-17T00:00:00.000Z', earlier: '2026-06-20T23:00:00.000Z', days: -3 },
            ],
            function(testContext, row) {
                Assert.equal(differenceInUtcDays(at(row.later), at(row.earlier)), row.days);
                Assert.equal(isSameUtcDay(at(row.later), at(row.earlier)), row.days === 0);
            },
        );
    });

    Test.group('every billing site', function() {
        Test.case('answers what the hand-written code answers, for every moment swept', function() {
            const moments = billingSweepMoments();
            for(const site of UtcBillingSites) {
                Assert.equal(moments.map(site.reproduced), moments.map(site.handWritten), site.name);
            }
        });

        Test.case('answers what the local TimeMath answers when the zone is UTC, as here', function() {
            // The test environment pins the machine's zone to UTC, so the local functions read the UTC calendar.
            const anchor = at('2026-06-17T13:00:00.000Z');
            for(const moment of billingSweepMoments()) {
                Assert.equal(addUtcMonths(moment, 1), addMonths(moment, 1));
                Assert.equal(addUtcMonths(moment, -13), addMonths(moment, -13));
                Assert.equal(endOfUtcMonth(moment), endOfMonth(moment));
                Assert.equal(differenceInUtcDays(moment, anchor), differenceInDays(moment, anchor));
            }
        });
    });

    Test.group('in a machine zone other than UTC', function() {
        Test.case('this process runs in UTC, so the children are the ones in another zone', function() {
            const inUtc = utcAnswersInZone(childFirstYear, childLastYear);
            Assert.equal(inUtc.offsetsInMinutes, [0, 0]);
            Assert.equal(inUtc.localSitesThatDisagree, []);
        });

        Test.table(
            'answers as it does in UTC, where the hand-written code reading the local calendar does not',
            zones,
            function(testContext, zone) {
                const script =
                    `import { utcAnswersInZone } from ${encodeJson(utcBillingSitesModule)};\n` +
                    'process.stdout.write(JSON.stringify(' +
                    `utcAnswersInZone(${String(childFirstYear)}, ${String(childLastYear)})));\n`;
                const result = Program.run(
                    Process.runtimePath(),
                    ['--import', 'tsx', '--input-type=module', '--eval', script],
                    {
                        environmentChanges: { TZ: zone.name },
                        timeoutInMilliseconds: 60_000,
                        // Two years of answers for every site run past the default bound of 1 MiB.
                        maximumOutputBytes: Infinity,
                    },
                );

                Assert.succeeded(result);
                Assert.equal(decodeJsonOrThrow(result.standardOutput, `the answers in ${zone.name}`), {
                    // What this process, in UTC, answers, against which the child's answers are held.
                    ...utcAnswersInZone(childFirstYear, childLastYear),
                    offsetsInMinutes: zone.offsetsInMinutes,
                    // The sites written with local setters give another answer here, which is what makes them
                    // right only in a Worker, and is why the reproduced answers above are the ones to move to.
                    localSitesThatDisagree: UtcBillingSites.filter(function(site) {
                        return site.readsLocalZone;
                    }).map(function(site) {
                        return site.name;
                    }),
                });
            },
        );
    });

    Test.group('defects', function() {
        Test.table(
            'throws a RangeError naming the function',
            [
                {
                    name: 'an invalid Date',
                    call: () => addUtcDays(new Date(Number.NaN), 1),
                    message: /addUtcDays takes a valid Date/u,
                },
                {
                    name: 'a fraction of a day',
                    call: () => addUtcDays(at('2026-01-31T13:00:00.000Z'), 1.5),
                    message: /addUtcDays takes a whole number amount, and was handed 1.5/u,
                },
                {
                    name: 'a fraction of a month',
                    call: () => addUtcMonths(at('2026-01-31T13:00:00.000Z'), 0.5),
                    message: /addUtcMonths takes a whole number amount/u,
                },
                {
                    name: 'an infinite number of years',
                    call: () => addUtcYears(at('2026-01-31T13:00:00.000Z'), Infinity),
                    message: /addUtcYears takes a whole number amount/u,
                },
                {
                    name: 'an hour past the day',
                    call: () => atUtcTimeOfDay(at('2026-01-31T13:00:00.000Z'), 24),
                    message: /atUtcTimeOfDay takes hours as a whole number from 0 to 23/u,
                },
                {
                    name: 'a negative minute',
                    call: () => atUtcTimeOfDay(at('2026-01-31T13:00:00.000Z'), 13, -1),
                    message: /atUtcTimeOfDay takes minutes/u,
                },
                {
                    name: 'an invalid Date to end a month',
                    call: () => endOfUtcMonth(new Date(Number.NaN)),
                    message: /endOfUtcMonth takes a valid Date/u,
                },
                {
                    name: 'an invalid Date to count days from',
                    call: () => differenceInUtcDays(at('2026-01-31T13:00:00.000Z'), new Date(Number.NaN)),
                    message: /takes a valid Date/u,
                },
            ],
            function(testContext, row) {
                Assert.throws(row.call, { name: 'RangeError', message: row.message });
            },
        );
    });

    Test.group('immutability', function() {
        Test.table(
            'leaves its input alone and answers a new Date',
            [
                { name: 'addUtcDays', operation: (date: Date) => addUtcDays(date, 0) },
                { name: 'addUtcMonths', operation: (date: Date) => addUtcMonths(date, 0) },
                {
                    name: 'addUtcMonths rolling over',
                    operation: (date: Date) => addUtcMonths(date, 0, { whenDayIsMissing: 'RollOver' }),
                },
                { name: 'addUtcYears', operation: (date: Date) => addUtcYears(date, 0) },
                { name: 'atUtcTimeOfDay', operation: (date: Date) => atUtcTimeOfDay(date, 13) },
                { name: 'endOfUtcMonth', operation: (date: Date) => endOfUtcMonth(date) },
                { name: 'startOfUtcDay', operation: (date: Date) => startOfUtcDay(date) },
            ],
            function(testContext, row) {
                const original = at('2026-01-31T13:45:30.500Z');
                const before = original.getTime();

                Assert.notSame(row.operation(original), original);
                Assert.equal(original.getTime(), before);
            },
        );
    });

    Test.case('loads no module built into Node, so a Worker lacking Node compatibility loads it', function() {
        Assert.empty(
            builtinImportsReachedFrom(nexusRoot, 'source/time/UtcTimeMath.ts').map(builtinImportText),
            'UtcTimeMath.ts is billing date arithmetic for a Worker, so nothing it loads may load a module built into Node',
        );
    });
});
