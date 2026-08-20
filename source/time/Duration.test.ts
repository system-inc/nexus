// Dependencies - Nexus
import { durationLabel } from '@nexus/source/time/Duration';
import { dateFromDuration, parseDuration } from '@nexus/source/time/Duration';

describe('parseDuration', function() {
    it('reads every unit', function() {
        expect(parseDuration('P1Y2M3W4DT5H6M7S')).toEqual({
            years: 1,
            months: 2,
            weeks: 3,
            days: 4,
            hours: 5,
            minutes: 6,
            seconds: 7,
        });
    });

    it('defaults absent units to zero', function() {
        expect(parseDuration('P1D')).toEqual({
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
    it('reads M as months before T and minutes after', function() {
        expect(parseDuration('P1M')).toMatchObject({ months: 1, minutes: 0 });
        expect(parseDuration('PT1M')).toMatchObject({ months: 0, minutes: 1 });
    });

    it('accepts a fraction on the smallest present unit', function() {
        expect(parseDuration('PT1.5H')).toMatchObject({ hours: 1.5 });
        expect(parseDuration('PT0.5S')).toMatchObject({ seconds: 0.5 });
    });

    // ISO 8601 prefers the comma as decimal separator.
    it('accepts a comma as the decimal separator', function() {
        expect(parseDuration('PT1,5H')).toMatchObject({ hours: 1.5 });
    });

    it('rejects a fraction on anything but the smallest present unit', function() {
        expect(() => parseDuration('P1.5YT2H')).toThrow(RangeError);
    });

    it('rejects strings that are not durations', function() {
        expect(() => parseDuration('')).toThrow(RangeError);
        expect(() => parseDuration('P')).toThrow(RangeError);
        expect(() => parseDuration('1Y')).toThrow(RangeError);
        expect(() => parseDuration('P1H')).toThrow(RangeError); // H needs a T
    });
});

describe('dateFromDuration', function() {
    const anchor = Date.UTC(2026, 0, 15, 12, 0, 0);

    it('advances calendar units in UTC', function() {
        expect(dateFromDuration('P1D', anchor).toISOString()).toBe('2026-01-16T12:00:00.000Z');
        expect(dateFromDuration('P1M', anchor).toISOString()).toBe('2026-02-15T12:00:00.000Z');
        expect(dateFromDuration('P1Y', anchor).toISOString()).toBe('2027-01-15T12:00:00.000Z');
    });

    it('advances a week as seven days', function() {
        expect(dateFromDuration('P1W', anchor).toISOString()).toBe('2026-01-22T12:00:00.000Z');
    });

    it('advances time units', function() {
        expect(dateFromDuration('PT90M', anchor).toISOString()).toBe('2026-01-15T13:30:00.000Z');
    });

    // Adding a month to January 31 has no January 31 equivalent in February.
    // Date's setUTCMonth rolls forward, which is the documented behavior we
    // inherit rather than a decision this function makes.
    it('rolls forward when the target month is shorter', function() {
        const endOfJanuary = Date.UTC(2026, 0, 31, 0, 0, 0);
        expect(dateFromDuration('P1M', endOfJanuary).toISOString()).toBe('2026-03-03T00:00:00.000Z');
    });
});

describe('durationLabel', function() {
    /*
     * The unit boundaries are the whole behavior: this picks the largest whole unit and drops the
     * remainder, which is what separates it from `timeDuration` and `timeDurationCompact` on the
     * Time shelf. Those keep every unit down to seconds, so two days reads there as `48h 0m 0s`.
     */
    it('reads zero as minutes rather than nothing', function() {
        expect(durationLabel(0)).toBe('0 minutes');
    });

    it('stays in minutes below an hour', function() {
        expect(durationLabel(60_000)).toBe('1 minute');
        expect(durationLabel(59 * 60_000)).toBe('59 minutes');
    });

    it('crosses into hours at exactly an hour', function() {
        expect(durationLabel(59 * 60_000 + 59_999)).toBe('59 minutes');
        expect(durationLabel(3_600_000)).toBe('1 hour');
    });

    it('crosses into days at exactly a day', function() {
        expect(durationLabel(23 * 3_600_000)).toBe('23 hours');
        expect(durationLabel(86_400_000)).toBe('1 day');
    });

    it('drops the remainder rather than rounding', function() {
        // A day and 23 hours is still one day, not two.
        expect(durationLabel(86_400_000 + 23 * 3_600_000)).toBe('1 day');
    });

    it('reads a multi-day period as days', function() {
        expect(durationLabel(172_800_000)).toBe('2 days');
    });
});
