// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { durationLabel } from '@nexus/source/time/Duration';
import { dateFromDuration, parseDuration } from '@nexus/source/time/Duration';

Test.group('parseDuration', function() {
    Test.case('reads every unit', function() {
        Assert.equal(parseDuration('P1Y2M3W4DT5H6M7S'), {
            years: 1,
            months: 2,
            weeks: 3,
            days: 4,
            hours: 5,
            minutes: 6,
            seconds: 7,
        });
    });

    Test.case('defaults absent units to zero', function() {
        Assert.equal(parseDuration('P1D'), {
            years: 0,
            months: 0,
            weeks: 0,
            days: 1,
            hours: 0,
            minutes: 0,
            seconds: 0,
        });
    });

    // M means months before the T and minutes after it. Getting this wrong is
    // the classic ISO 8601 duration bug.
    Test.case('reads M as months before T and minutes after', function() {
        const months = parseDuration('P1M');
        Assert.equal(months.months, 1);
        Assert.equal(months.minutes, 0);
        const minutes = parseDuration('PT1M');
        Assert.equal(minutes.months, 0);
        Assert.equal(minutes.minutes, 1);
    });

    Test.case('accepts a fraction on the smallest present unit', function() {
        Assert.equal(parseDuration('PT1.5H').hours, 1.5);
        Assert.equal(parseDuration('PT0.5S').seconds, 0.5);
    });

    // ISO 8601 prefers the comma as decimal separator.
    Test.case('accepts a comma as the decimal separator', function() {
        Assert.equal(parseDuration('PT1,5H').hours, 1.5);
    });

    Test.case('rejects a fraction on anything but the smallest present unit', function() {
        Assert.throws(() => parseDuration('P1.5YT2H'), { name: 'RangeError' });
    });

    Test.case('rejects strings that are not durations', function() {
        Assert.throws(() => parseDuration(''), { name: 'RangeError' });
        Assert.throws(() => parseDuration('P'), { name: 'RangeError' });
        Assert.throws(() => parseDuration('1Y'), { name: 'RangeError' });
        Assert.throws(() => parseDuration('P1H'), { name: 'RangeError' }); // H needs a T
    });
});

const anchor = Date.UTC(2026, 0, 15, 12, 0, 0);

Test.group('dateFromDuration', function() {
    Test.case('advances calendar units in UTC', function() {
        Assert.equal(dateFromDuration('P1D', anchor).toISOString(), '2026-01-16T12:00:00.000Z');
        Assert.equal(dateFromDuration('P1M', anchor).toISOString(), '2026-02-15T12:00:00.000Z');
        Assert.equal(dateFromDuration('P1Y', anchor).toISOString(), '2027-01-15T12:00:00.000Z');
    });

    Test.case('advances a week as seven days', function() {
        Assert.equal(dateFromDuration('P1W', anchor).toISOString(), '2026-01-22T12:00:00.000Z');
    });

    Test.case('advances time units', function() {
        Assert.equal(dateFromDuration('PT90M', anchor).toISOString(), '2026-01-15T13:30:00.000Z');
    });

    // Adding a month to January 31 has no January 31 equivalent in February.
    // Date's setUTCMonth rolls forward, which is the documented behavior we
    // inherit rather than a decision this function makes.
    Test.case('rolls forward when the target month is shorter', function() {
        const endOfJanuary = Date.UTC(2026, 0, 31, 0, 0, 0);
        Assert.equal(dateFromDuration('P1M', endOfJanuary).toISOString(), '2026-03-03T00:00:00.000Z');
    });
});

Test.group('durationLabel', function() {
    /*
     * The unit boundaries are the whole behavior: this picks the largest whole unit and drops the
     * remainder, which is what separates it from `timeDuration` and `timeDurationCompact` on the
     * Time shelf. Those keep every unit down to seconds, so two days reads there as `48h 0m 0s`.
     */
    Test.case('reads zero as minutes rather than nothing', function() {
        Assert.equal(durationLabel(0), '0 minutes');
    });

    Test.case('stays in minutes below an hour', function() {
        Assert.equal(durationLabel(60_000), '1 minute');
        Assert.equal(durationLabel(59 * 60_000), '59 minutes');
    });

    Test.case('crosses into hours at exactly an hour', function() {
        Assert.equal(durationLabel(59 * 60_000 + 59_999), '59 minutes');
        Assert.equal(durationLabel(3_600_000), '1 hour');
    });

    Test.case('crosses into days at exactly a day', function() {
        Assert.equal(durationLabel(23 * 3_600_000), '23 hours');
        Assert.equal(durationLabel(86_400_000), '1 day');
    });

    Test.case('drops the remainder rather than rounding', function() {
        // A day and 23 hours is still one day, not two.
        Assert.equal(durationLabel(86_400_000 + 23 * 3_600_000), '1 day');
    });

    Test.case('reads a multi-day period as days', function() {
        Assert.equal(durationLabel(172_800_000), '2 days');
    });
});
