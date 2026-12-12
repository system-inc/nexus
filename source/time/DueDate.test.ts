// Holds parseDueDate to the calendar of the zone in effect: the test environment's UTC, and a reader's zone elsewhere.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { parseDueDate } from '@nexus/source/time/DueDate';
import { runWithTimeZone } from '@nexus/source/time/TimeZone';
import { timeZoneFixedAdapter } from '@nexus/source/time/time-zone/TimeZoneFixedAdapter';

// 03:00 UTC on Thursday January 15 2026, still 20:00 on Wednesday January 14 in Denver.
const now = new Date('2026-01-15T03:00:00.000Z');

// The moment parseDueDate answers for input at now, as ISO text, or null.
function dueAt(input: string): string | null {
    const due = parseDueDate(input, now);
    return due === null ? null : new Date(due).toISOString();
}

Test.group('parseDueDate', function() {
    Test.table(
        'resolves a day and a time on the calendar of the zone in effect',
        [
            { name: 'today', input: 'today', inUtc: '2026-01-15T23:59:59.999Z', inDenver: '2026-01-15T06:59:59.999Z' },
            {
                name: 'tomorrow at a time',
                input: 'tomorrow 9am',
                inUtc: '2026-01-16T09:00:00.000Z',
                inDenver: '2026-01-15T16:00:00.000Z',
            },
            {
                name: 'a weekday',
                input: 'friday',
                inUtc: '2026-01-16T23:59:59.999Z',
                inDenver: '2026-01-17T06:59:59.999Z',
            },
            {
                name: 'the weekday it already is',
                input: 'thursday 3pm',
                inUtc: '2026-01-15T15:00:00.000Z',
                inDenver: '2026-01-15T22:00:00.000Z',
            },
            {
                name: 'a date',
                input: '2026-05-30',
                inUtc: '2026-05-30T23:59:59.999Z',
                inDenver: '2026-05-31T05:59:59.999Z',
            },
            { name: 'a date that does not exist', input: '2026-02-31', inUtc: null, inDenver: null },
            { name: 'words it does not know', input: 'someday', inUtc: null, inDenver: null },
        ],
        function(testContext, row) {
            Assert.equal(dueAt(row.input), row.inUtc);
            Assert.equal(
                runWithTimeZone(timeZoneFixedAdapter('America/Denver'), function() {
                    return dueAt(row.input);
                }),
                row.inDenver,
            );
        },
    );
});
