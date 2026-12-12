/*
 * Rendering a moment for a human to read.
 *
 * Everything here takes a Date and a locale and returns a string: absolute forms like
 * `dateTimeIso8601`, and relative ones like `timeFromNow` that answer "how long ago" instead of
 * "when". This was the bulk of a file called `Time.ts`, and that name is what hid the fact that
 * formatting was almost all of it.
 *
 * A formatter handed no zone writes for the zone in effect, TimeZone.current() (time/TimeZone.ts), the
 * reader's, and never the host's: a server running under its reader's zone renders a date as their
 * browser does. The machine formats say UTC out loud instead, where a date is a key or is sorted:
 * dateIso8601's and dateTimeIso8601's defaults, dateTimeSortable, dateSortable and formatDateVersion.
 */

// Dependencies - Nexus
import { LanguageCodeUs } from '@nexus/source/localization/LocaleOptions';
import type { LocaleOptions } from '@nexus/source/localization/LocaleOptions';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Clock } from '@nexus/source/time/Clock';
import { parseUtcTimestamp } from '@nexus/source/time/ParseTime';
import type { TimeFormatType } from '@nexus/source/time/TimeFormatType';
import { MillisecondsPerDay, MillisecondsPerHour, MillisecondsPerMinute } from '@nexus/source/time/TimeUnits';
import type { TimeZoneCalendarDateInterface } from '@nexus/source/time/TimeZone';
import { TimeZone } from '@nexus/source/time/TimeZone';

// Module-level cache for Intl.RelativeTimeFormat instances
const relativeTimeFormatterCache = new Map<string, Intl.RelativeTimeFormat>();

function getRelativeTimeFormatter(localeCode: string, numeric: 'always' | 'auto'): Intl.RelativeTimeFormat {
    const cacheKey = `${localeCode}:${numeric}`;
    let formatter = relativeTimeFormatterCache.get(cacheKey);
    if(!formatter) {
        formatter = new Intl.RelativeTimeFormat(localeCode, {
            numeric,
            style: 'long',
        });
        relativeTimeFormatterCache.set(cacheKey, formatter);
    }
    return formatter;
}

// Cache for Intl.DateTimeFormat instances to avoid creating new instances on every call
const dateTimeFormatterCache = new Map<string, Intl.DateTimeFormat>();

export function getDateTimeFormatter(localeCode: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    const cacheKey = `${localeCode}:${encodeJson(options)}`;
    let formatter = dateTimeFormatterCache.get(cacheKey);
    if(!formatter) {
        formatter = new Intl.DateTimeFormat(localeCode, options);
        dateTimeFormatterCache.set(cacheKey, formatter);
    }
    return formatter;
}

// ================================================================================================
// Date Formatting
// ================================================================================================
/**
 * Formats a date as ISO 8601 format (`YYYY-MM-DD`), the calendar day in `timeZone`.
 * This is a machine format and is intentionally locale-independent.
 *
 * With no `timeZone` it is the UTC day, deliberately, since this is the date a storage key or a file
 * name is made from, and a key must not change with whoever writes it. Pass the zone you mean:
 * `'UTC'`, or `TimeZone.current()` for the reader's day, since in Utah the UTC day is already tomorrow
 * after 5 or 6 pm.
 *
 * @example
 * dateIso8601(new Date('2025-01-15T14:30:00Z'), 'UTC')
 * // Returns: "2025-01-15"
 */
export function dateIso8601(date: Date, timeZone?: string): string {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: timeZone ?? 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(date);
}

/**
 * Formats a date with full month name, day, and year.
 *
 * @example
 * dateFull(new Date('2025-01-15'))
 * // en: "January 15, 2025" | de: "15. Januar 2025" | ja: "2025年1月15日"
 */
export function dateFull(date: Date, localeCode = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone: timeZone ?? TimeZone.current(),
    }).format(date);
}

/**
 * Formats a date with abbreviated month name, day, and year.
 *
 * @example
 * dateCompact(new Date('2025-01-15'))
 * // en: "Jan 15, 2025" | de: "15. Jan. 2025" | ja: "2025/01/15"
 */
export function dateCompact(date: Date, localeCode = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: timeZone ?? TimeZone.current(),
    }).format(date);
}

/**
 * Formats a date with weekday name, full month, day, and year.
 *
 * @example
 * dateWeekday(new Date('2025-01-15'))
 * // en: "Wednesday, January 15, 2025" | de: "Mittwoch, 15. Januar 2025"
 */
export function dateWeekday(date: Date, localeCode = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone: timeZone ?? TimeZone.current(),
    }).format(date);
}

/**
 * Formats a date with abbreviated weekday, month, day, and year.
 *
 * @example
 * dateWeekdayCompact(new Date('2025-01-15'))
 * // en: "Wed, Jan 15, 2025" | de: "Mi., 15. Jan. 2025"
 */
export function dateWeekdayCompact(date: Date, localeCode = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: timeZone ?? TimeZone.current(),
    }).format(date);
}

/**
 * Formats a date as month and year only.
 *
 * @example
 * dateMonthYear(new Date('2025-01-15'))
 * // en: "January 2025" | de: "Januar 2025" | ja: "2025年1月"
 */
export function dateMonthYear(date: Date, localeCode = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        year: 'numeric',
        month: 'long',
        timeZone: timeZone ?? TimeZone.current(),
    }).format(date);
}

/**
 * Formats a date with weekday, full date, time, and timezone abbreviation.
 *
 * @example
 * dateTimeWeekday(new Date('2026-03-19T21:20:00Z'))
 * // en: "Thursday, March 19, 2026 at 3:20 PM MDT"
 */
export function dateTimeWeekday(date: Date, localeCode = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
        timeZone: timeZone ?? TimeZone.current(),
    }).format(date);
}

/**
 * Formats a date with full date and time.
 * Intl handles the "at" connector and ordering automatically per locale.
 *
 * @example
 * dateTimeFull(new Date('2025-01-15T14:30:00'))
 * // en: "January 15, 2025 at 2:30 PM" | de: "15. Januar 2025 um 14:30"
 */
export function dateTimeFull(date: Date, localeCode = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: timeZone ?? TimeZone.current(),
    }).format(date);
}

/**
 * Formats a date with compact date and time.
 * Intl handles the connector and ordering automatically per locale.
 *
 * @example
 * dateTimeCompact(new Date('2025-01-15T14:30:00'))
 * // en: "Jan 15, 2025, 2:30 PM" | de: "15. Jan. 2025, 14:30"
 */
export function dateTimeCompact(date: Date, localeCode = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: timeZone ?? TimeZone.current(),
    }).format(date);
}

/**
 * Formats time with seconds and the long-generic timezone name.
 * Used where precision matters: audit tooltips, log lines, debug views.
 *
 * @example
 * timeOnlyWithSecondsAndZone(new Date('2025-01-15T14:30:45'))
 * // en: "2:30:45 PM Mountain Time" | de: "14:30:45 Mountain-Zeit"
 */
export function timeOnlyWithSecondsAndZone(date: Date, localeCode = 'en', timeZone?: string): string {
    const formatter = getDateTimeFormatter(localeCode, {
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        hour12: undefined,
        timeZoneName: 'longGeneric',
        timeZone: timeZone ?? TimeZone.current(),
    });
    return formatter.format(date);
}

/**
 * Formats an hour value (0-23) to compact 12-hour format with am/pm.
 *
 * @example
 * timeHourCompact(0)   // Returns: "12am"
 * timeHourCompact(15)  // Returns: "3pm"
 */
export function timeHourCompact(hour: number): string {
    if(hour === 0) return '12am';
    if(hour < 12) return `${hour}am`;
    if(hour === 12) return '12pm';
    return `${hour - 12}pm`;
}

/*
 * The unit ladder shared by millisecondsToScaledUnits and timeFromNow: each unit's length in
 * milliseconds, and the count at which we step up to the next. Ordered smallest first; the chosen unit
 * is the first one whose whole-count is under its own ceiling, so 30 days reads "4 weeks" (weeks=4 < 5)
 * before it can become "1 month". Year has no ceiling and catches everything larger. One definition of
 * "which unit fits this span", so the bare span label and the relative-to-now string cannot drift.
 */
const timeUnitLadder: {
    unit: Intl.RelativeTimeFormatUnit;
    milliseconds: number;
    maximumBeforeNext: number;
}[] = [
    { unit: 'second', milliseconds: 1000, maximumBeforeNext: 60 },
    { unit: 'minute', milliseconds: 1000 * 60, maximumBeforeNext: 60 },
    { unit: 'hour', milliseconds: 1000 * 60 * 60, maximumBeforeNext: 24 },
    { unit: 'day', milliseconds: 1000 * 60 * 60 * 24, maximumBeforeNext: 7 },
    {
        unit: 'week',
        milliseconds: 1000 * 60 * 60 * 24 * 7,
        maximumBeforeNext: 5,
    },
    {
        unit: 'month',
        milliseconds: 1000 * 60 * 60 * 24 * 30,
        maximumBeforeNext: 12,
    },
    {
        unit: 'year',
        milliseconds: 1000 * 60 * 60 * 24 * 365,
        maximumBeforeNext: Infinity,
    },
];

// Pick the unit for a span: the smallest rung whose whole-count is under its own ceiling. Returns the
// unit and its raw fractional value, so a caller can render the integer (timeFromNow) or a decimal
// (millisecondsToScaledUnits).
export function scaleMillisecondsToUnit(absoluteMilliseconds: number): {
    unit: Intl.RelativeTimeFormatUnit;
    value: number;
} {
    for(const rung of timeUnitLadder) {
        if(Math.floor(absoluteMilliseconds / rung.milliseconds) < rung.maximumBeforeNext) {
            return {
                unit: rung.unit,
                value: absoluteMilliseconds / rung.milliseconds,
            };
        }
    }
    // Beyond the ladder's top (year has an Infinity ceiling, so this is unreachable), read as years.
    return {
        unit: 'year',
        value: absoluteMilliseconds / (1000 * 60 * 60 * 24 * 365),
    };
}

/**
 * Converts a timestamp in milliseconds since the Unix epoch to a human-readable relative time string.
 * Uses Intl.RelativeTimeFormat for locale-aware output that handles pluralization, word order, and all
 * supported locales automatically. The abbreviated form is language-agnostic instead, like "5kg".
 *
 * `twoUnits` keeps the remainder instead of collapsing to one unit, which is what a tenure line
 * wants: a customer of six years and seven months reads as "6y 7m" rather than "6 years ago", where
 * the months are the part that changed since last quarter. It is non-directional (no "ago"), because
 * it is meant to sit beside a date that already established the direction.
 *
 * @example
 * timeFromNow(Date.now() - 3600000)             // Returns: "1 hour ago"
 * timeFromNow(Date.now() - 3600000, true)       // Returns: "1h"
 * timeFromNow(Date.now() + 86400000)            // Returns: "in 1 day"
 * timeFromNow(Date.now() - 300000, false, 'he') // Returns: "לפני 5 דקות"
 * timeFromNow(memberSince, false, 'en', { twoUnits: true }) // Returns: "6y 7m"
 */
export function timeFromNow(
    atInMilliseconds: number,
    abbreviated = false,
    localeCode = 'en',
    options?: { twoUnits?: boolean },
): string {
    const delta = Clock.nowInMilliseconds() - atInMilliseconds;
    const isPast = delta > 0;
    const abs = Math.abs(delta);

    /*
     * Two-unit form, for spans where the remainder carries the information. Coarsens the way people
     * actually speak about tenure: days below a month, months below a year, then years plus months.
     * A month is approximated at 30 days and a year at 365, which is right for a label that says
     * "about this long" and wrong only for arithmetic nobody is doing with this string.
     */
    if(options?.twoUnits) {
        const days = Math.floor(abs / (1000 * 60 * 60 * 24));
        if(days < 30) {
            return `${days} days`;
        }
        if(days < 365) {
            return `${Math.floor(days / 30)} months`;
        }
        return `${Math.floor(days / 365)}y ${Math.floor((days % 365) / 30)}m`;
    }

    // Abbreviated format: compact numeric notation (5s, 3m, 2h, 1d, 2w, 3mo, 1y)
    // Intentionally language-agnostic, like "5kg" or "10km"
    if(abbreviated) {
        const seconds = Math.floor(abs / 1000);
        if(seconds <= 5) return 'now';
        const { unit, value } = scaleMillisecondsToUnit(abs);
        const abbreviation = {
            second: 's',
            minute: 'm',
            hour: 'h',
            day: 'd',
            week: 'w',
            month: 'mo',
            year: 'y',
        }[unit as 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year'];
        return `${Math.floor(value)}${abbreviation}`;
    }

    // "now" uses numeric: 'auto', which produces locale-native equivalents
    // (English: "now", Hebrew: "עכשיו", Arabic: "الآن")
    if(abs / 1000 <= 5) {
        return getRelativeTimeFormatter(localeCode, 'auto').format(0, 'second');
    }

    // The unit + value come from the shared ladder; Intl wants an integer value and a signed direction.
    const { unit, value } = scaleMillisecondsToUnit(abs);
    const wholeValue = Math.floor(value);

    // Intl expects negative values for past, positive for future
    return getRelativeTimeFormatter(localeCode, 'always').format(isPast ? -wholeValue : wholeValue, unit);
}

// How many calendar days later falls after earlier, each a date as one zone's calendar reads it.
function calendarDaysBetween(earlier: TimeZoneCalendarDateInterface, later: TimeZoneCalendarDateInterface): number {
    const earlierDay = Date.UTC(earlier.year, earlier.month - 1, earlier.day);
    const laterDay = Date.UTC(later.year, later.month - 1, later.day);
    return Math.round((laterDay - earlierDay) / (1000 * 60 * 60 * 24));
}

/**
 * Natural, conversational relative time formatting, counting calendar days in `timeZone`.
 * "tomorrow", "in a couple days", "in 3 days", "next week", "in 2 weeks", "in about a month"
 * Only handles future dates. Returns empty string for past/today.
 */
export function timeFromNowCasual(date: Date, timeZone: string = TimeZone.current()): string {
    const days = calendarDaysBetween(
        TimeZone.calendarDate(Clock.nowAsDate(), timeZone),
        TimeZone.calendarDate(date, timeZone),
    );

    if(days <= 0) return '';
    if(days === 1) return 'tomorrow';
    if(days === 2) return 'in a couple days';
    if(days < 7) return `in ${days} days`;
    if(days < 10) return 'next week';
    if(days < 14) return `in ${days} days`;

    const weeks = Math.round(days / 7);
    if(days < 30) return `in ${weeks} weeks`;
    if(days < 45) return 'in about a month';

    const months = Math.round(days / 30);
    if(months === 1) return 'in about a month';
    return `in ${months} months`;
}

/*
 * What a formatter renders when handed nothing. The other Time helpers take a Date and cannot be
 * handed nothing; these accept raw wire values, so they need an answer for absent.
 */
export const TimeAbsentPlaceholder = '-';

/**
 * A wire timestamp as sortable UTC text: `2026-04-23 08:10:32`.
 *
 * For logs, CLI tables, and anything compared or sorted as a string, where a localized month name
 * would sort wrong and vary by machine. The locale-aware `dateTime*` family is for surfaces a person
 * reads; this is for surfaces a machine also reads.
 *
 * Takes what APIs actually send: unix seconds (the Meta convention), unix milliseconds, or an ISO
 * string (the Google convention). Parsing goes through `parseUtcTimestamp`, so a space-separated
 * SQL-style string is read as UTC rather than shifted by the local offset, which is a real bug the
 * previous hand-rolled version had: `2026-04-23 08:10:32` rendered six hours late in Utah.
 *
 * Unparseable input returns the original coerced to a string rather than a placeholder, because a
 * malformed value a caller can see is more useful than a dash that hides it.
 */
export function dateTimeSortable(value: string | number | null | undefined): string {
    if(value === null || value === undefined || value === '') {
        return TimeAbsentPlaceholder;
    }

    const parsed = parseUtcTimestamp(value);
    if(!parsed) {
        return String(value);
    }
    return parsed.toISOString().replace('T', ' ').substring(0, 19);
}

/**
 * A wire date as sortable UTC text: `2026-01-17`.
 *
 * Accepts the compact form analytics APIs emit (`20260117`), an already-normalized `YYYY-MM-DD`, or
 * any full ISO timestamp, of which it keeps the date half. Unparseable input is returned unchanged,
 * on the same reasoning as `dateTimeSortable`.
 */
export function dateSortable(value: string | null | undefined): string {
    if(value === null || value === undefined || value === '') {
        return TimeAbsentPlaceholder;
    }

    // The compact form analytics APIs emit, which Date.parse reads as a year alone.
    if(/^\d{8}$/.test(value)) {
        return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
    }
    if(/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return value;
    }

    const parsed = parseUtcTimestamp(value);
    return parsed ? dateIso8601(parsed, 'UTC') : value;
}

// ================================================================================================
// Duration Formatting
// ================================================================================================
/**
 * Converts milliseconds to a clock-style duration. Under an hour it reads `m:ss`, under a day
 * `h:mm:ss`, with every unit after the first padded to two digits. A day or more puts labeled units
 * in front of a clock that always shows hours, so `3d 0:02:05` cannot be misread as three hours.
 * Years (365 days) and months (30 days) are labeled the same way, and a labeled unit that is zero is
 * left out because its label already says which unit is which.
 *
 * @example
 * timeDuration(5000)      // Returns: "0:05"
 * timeDuration(754000)    // Returns: "12:34"
 * timeDuration(3661000)   // Returns: "1:01:01"
 * timeDuration(259325000) // Returns: "3d 0:02:05"
 */
export function timeDuration(milliseconds: number): string {
    const seconds = Math.floor(milliseconds / 1000);

    const years = Math.floor(seconds / (365 * 24 * 3600));
    const remainingAfterYears = seconds % (365 * 24 * 3600);

    const months = Math.floor(remainingAfterYears / (30 * 24 * 3600));
    const remainingAfterMonths = remainingAfterYears % (30 * 24 * 3600);

    const days = Math.floor(remainingAfterMonths / (24 * 3600));
    const remainingAfterDays = remainingAfterMonths % (24 * 3600);

    const hours = Math.floor(remainingAfterDays / 3600);
    const remainingAfterHours = remainingAfterDays % 3600;

    const minutes = Math.floor(remainingAfterHours / 60);
    const remainingSeconds = remainingAfterHours % 60;

    const labeledUnits = [];
    if(years > 0) labeledUnits.push(`${years}y`);
    if(months > 0) labeledUnits.push(`${months}mo`);
    if(days > 0) labeledUnits.push(`${days}d`);

    // The clock's first unit stands bare and every unit after it is padded. Hours join the clock
    // whenever they are non-zero or a labeled unit is in front, so the clock never shifts meaning.
    const paddedSeconds = String(remainingSeconds).padStart(2, '0');
    const clock =
        hours > 0 || labeledUnits.length > 0
            ? `${hours}:${String(minutes).padStart(2, '0')}:${paddedSeconds}`
            : `${minutes}:${paddedSeconds}`;

    return [...labeledUnits, clock].join(' ');
}

/**
 * A duration in words, days, hours and minutes, each left out when it is zero, and "less than a minute" under one.
 * Each unit is a 24-hour day, a 60-minute hour and a 60-second minute, floored.
 *
 * @example
 * timeDurationInWords(90060000) // Returns: "1 days, 1 hours, 1 minutes"
 * timeDurationInWords(30000)    // Returns: "less than a minute"
 */
export function timeDurationInWords(milliseconds: number): string {
    if(milliseconds < MillisecondsPerMinute) {
        return 'less than a minute';
    }
    const words: string[] = [];
    let remainingMilliseconds = milliseconds;
    if(remainingMilliseconds >= MillisecondsPerDay) {
        words.push(`${Math.floor(remainingMilliseconds / MillisecondsPerDay)} days`);
        remainingMilliseconds %= MillisecondsPerDay;
    }
    if(remainingMilliseconds >= MillisecondsPerHour) {
        words.push(`${Math.floor(remainingMilliseconds / MillisecondsPerHour)} hours`);
        remainingMilliseconds %= MillisecondsPerHour;
    }
    if(remainingMilliseconds >= MillisecondsPerMinute) {
        words.push(`${Math.floor(remainingMilliseconds / MillisecondsPerMinute)} minutes`);
    }
    return words.join(', ');
}

/**
 * Formats a duration with auto-scaled units. Sub-second results stay in milliseconds, sub-minute
 * results render as decimal seconds, and longer results split into hours, minutes, and seconds.
 *
 * Takes a unit because the two sources of a duration disagree about it: a span measured in code is
 * milliseconds, while a span reported by a service (video length, session time, job runtime) is
 * almost always seconds. Naming the unit at the call site beats each caller multiplying by a
 * thousand on the way in, which is the same reasoning the money helpers follow.
 *
 * @example
 * timeDurationCompact(52)                            // Returns: "52ms"
 * timeDurationCompact(3200)                          // Returns: "3.2s"
 * timeDurationCompact(72000)                         // Returns: "1m 12s"
 * timeDurationCompact(3725, { unit: 'Seconds' })     // Returns: "1h 2m 5s"
 */
export function timeDurationCompact(
    value: number | string | null | undefined,
    options?: { unit?: 'Milliseconds' | 'Seconds' },
): string {
    const numeric = typeof value === 'string' ? Number(value) : value;
    if(numeric === null || numeric === undefined || !Number.isFinite(numeric) || numeric <= 0) {
        return options?.unit === 'Seconds' ? '0s' : '0ms';
    }

    const milliseconds = options?.unit === 'Seconds' ? numeric * 1000 : numeric;

    if(milliseconds < 1000) {
        return `${Math.round(milliseconds)}ms`;
    }
    if(milliseconds < 60000) {
        /*
         * A whole number of seconds prints without a decimal when the caller measured in seconds:
         * a service reporting 45 means 45, and "45.0s" implies a precision the source never had.
         */
        const seconds = milliseconds / 1000;
        const isWholeSeconds = options?.unit === 'Seconds' && Number.isInteger(seconds);
        return isWholeSeconds ? `${seconds}s` : `${seconds.toFixed(1)}s`;
    }

    const totalSeconds = Math.floor(milliseconds / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    // The hour tier matters past sixty minutes, where "122m 5s" makes a reader do the division.
    if(hours > 0) {
        return `${hours}h ${minutes}m ${seconds}s`;
    }
    return `${minutes}m ${seconds}s`;
}

// ================================================================================================
// Internal Helpers
// ================================================================================================
/**
 * Formats a time using Intl.DateTimeFormat, in `timeZone` or the zone in effect.
 * Shared by all functions that need to render a time string.
 */
export function formatTime(date: Date, localeCode: string, timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: timeZone ?? TimeZone.current(),
    }).format(date);
}

// ================================================================================================
// Date and Time Formatting
// ================================================================================================
/**
 * Formats a date with ISO date and 12-hour time, both in `timeZone`, so the date always sits beside
 * its own time: a UTC date beside a Utah time would show tomorrow's date after 5 or 6 pm.
 * The ISO date portion is locale-independent; the time portion is locale-aware.
 *
 * With no `timeZone` it is UTC's date and time, as dateIso8601's default is, for a line a machine
 * also reads; formatDate passes the zone in effect, for a reader.
 *
 * @example
 * dateTimeIso8601(new Date('2025-01-15T14:30:00Z'))
 * // Returns: "2025-01-15 2:30 PM" (UTC date and time)
 *
 * dateTimeIso8601(new Date('2025-01-15T14:30:00Z'), 'en', 'America/Denver')
 * // Returns: "2025-01-15 7:30 AM" (Denver's date and time)
 */
export function dateTimeIso8601(date: Date, localeCode = 'en', timeZone = 'UTC'): string {
    return `${dateIso8601(date, timeZone)} ${formatTime(date, localeCode, timeZone)}`;
}

// ================================================================================================
// Time Formatting
// ================================================================================================
/**
 * Formats a date to show only the time.
 *
 * @example
 * timeOnly(new Date('2025-01-15T14:30:00')) // en: "2:30 PM" | de: "14:30"
 */
export function timeOnly(date: Date, localeCode = 'en', timeZone?: string): string {
    return formatTime(date, localeCode, timeZone);
}

/**
 * Determines if a date is today, yesterday, or neither, as calendar dates in `timeZone`: the
 * calendar date `date` falls on there against the one the clock's now falls on there, so a
 * server and its reader's browser agree on which day is today.
 * Shared by all contextual date functions.
 */
export function getContextualDay(date: Date, timeZone: string = TimeZone.current()): 'Today' | 'Yesterday' | null {
    const daysAgo = calendarDaysBetween(
        TimeZone.calendarDate(date, timeZone),
        TimeZone.calendarDate(Clock.nowAsDate(), timeZone),
    );

    if(daysAgo === 0) {
        return 'Today';
    }
    else if(daysAgo === 1) {
        return 'Yesterday';
    }
    return null;
}

// ================================================================================================
// Date with Contextual Formatting
// ================================================================================================
/**
 * Formats a date as "Today", "Yesterday", or the full date.
 *
 * @example
 * dateTodayYesterdayOrDate(new Date()) // Returns: "Today"
 * dateTodayYesterdayOrDate(yesterday)  // Returns: "Yesterday"
 * dateTodayYesterdayOrDate(oldDate)    // en: "Wednesday, March 26" | de: "Mittwoch, 26. März"
 */
export function dateTodayYesterdayOrDate(date: Date, localeCode = 'en', timeZone?: string): string {
    const contextualDay = getContextualDay(date, timeZone);

    if(contextualDay === 'Today') {
        return 'Today';
    }
    else if(contextualDay === 'Yesterday') {
        return 'Yesterday';
    }

    return getDateTimeFormatter(localeCode, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        timeZone: timeZone ?? TimeZone.current(),
    }).format(date);
}

/**
 * Formats a date showing time if today, otherwise shows the date.
 *
 * @example
 * dateTimeIfTodayOrDate(new Date()) // en: "2:30 PM" (if today)
 * dateTimeIfTodayOrDate(oldDate)    // en: "Jan 15" | de: "15. Jan."
 */
export function dateTimeIfTodayOrDate(date: Date, localeCode = 'en', timeZone?: string): string {
    const contextualDay = getContextualDay(date, timeZone);

    if(contextualDay === 'Today') {
        return formatTime(date, localeCode, timeZone);
    }
    return getDateTimeFormatter(localeCode, {
        month: 'short',
        day: 'numeric',
        timeZone: timeZone ?? TimeZone.current(),
    }).format(date);
}

/**
 * Formats a date with contextual prefix (Today/Yesterday/Date) and time.
 *
 * @example
 * dateTimeAtTime(new Date())    // "Today at 2:30 PM"
 * dateTimeAtTime(yesterday)     // "Yesterday at 3:45 PM"
 * dateTimeAtTime(oldDate)       // en: "Jan 15, 2025, 2:30 PM" | de: "15. Jan. 2025, 14:30"
 */
export function dateTimeAtTime(date: Date, localeCode = 'en', timeZone?: string): string {
    const contextualDay = getContextualDay(date, timeZone);

    if(contextualDay === 'Today') {
        return `Today at ${formatTime(date, localeCode, timeZone)}`;
    }
    else if(contextualDay === 'Yesterday') {
        return `Yesterday at ${formatTime(date, localeCode, timeZone)}`;
    }

    return dateTimeCompact(date, localeCode, timeZone);
}

/**
 * Formats time with contextual day prefix (Today/Yesterday) if applicable.
 *
 * @example
 * dateTimeTodayOrYesterday(new Date())  // "Today, 2:30 PM"
 * dateTimeTodayOrYesterday(yesterday)   // "Yesterday, 3:45 PM"
 * dateTimeTodayOrYesterday(oldDate)     // en: "2:30 PM" | de: "14:30"
 */
export function dateTimeTodayOrYesterday(date: Date, localeCode = 'en', timeZone?: string): string {
    const contextualDay = getContextualDay(date, timeZone);
    const time = formatTime(date, localeCode, timeZone);

    if(contextualDay === 'Today') {
        return `Today, ${time}`;
    }
    else if(contextualDay === 'Yesterday') {
        return `Yesterday, ${time}`;
    }

    return time;
}

// The hour of the day, 0 to 23, date falls in on timeZone's wall clock.
function hourInTimeZone(date: Date, timeZone: string): number {
    const hour = getDateTimeFormatter('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone })
        .formatToParts(date)
        .find(function(part) {
            return part.type === 'hour';
        })?.value;
    return Number.parseInt(hour ?? '0', 10);
}

/*
 * Format a date based on the format type and locale, for a person to read, in `timeZone` or the zone
 * in effect, so every format is in the reader's zone, the ISO ones too: a reader's date beside a UTC
 * date would read as two days. A page hands the zone in where it must write the zone its server
 * wrote until it mounts, since a browser has no run to hold one.
 */
export function formatDate(
    date: Date,
    format: TimeFormatType,
    localeCode: string,
    timeZone: string = TimeZone.current(),
): string {
    switch(format) {
        // Date only
        case 'DateIso8601':
            return dateIso8601(date, timeZone);
        case 'DateFull':
            return dateFull(date, localeCode, timeZone);
        case 'DateCompact':
            return dateCompact(date, localeCode, timeZone);
        case 'DateWeekday':
            return dateWeekday(date, localeCode, timeZone);
        case 'DateWeekdayCompact':
            return dateWeekdayCompact(date, localeCode, timeZone);
        case 'DateMonthYear':
            return dateMonthYear(date, localeCode, timeZone);
        case 'DateTodayYesterdayOrDate':
            return dateTodayYesterdayOrDate(date, localeCode, timeZone);
        case 'DateTimeIfTodayOrDate':
            return dateTimeIfTodayOrDate(date, localeCode, timeZone);

        // Date and time
        case 'DateTimeIso8601':
            return dateTimeIso8601(date, localeCode, timeZone);
        case 'DateTimeWeekday':
            return dateTimeWeekday(date, localeCode, timeZone);
        case 'DateTimeFull':
            return dateTimeFull(date, localeCode, timeZone);
        case 'DateTimeCompact':
            return dateTimeCompact(date, localeCode, timeZone);
        case 'DateTimeAtTime':
            return dateTimeAtTime(date, localeCode, timeZone);
        case 'DateTimeTodayOrYesterday':
            return dateTimeTodayOrYesterday(date, localeCode, timeZone);

        // Time only
        case 'TimeOnly':
            return timeOnly(date, localeCode, timeZone);
        case 'TimeOnlyWithSecondsAndZone':
            return timeOnlyWithSecondsAndZone(date, localeCode, timeZone);
        case 'TimeHourCompact':
            return timeHourCompact(hourInTimeZone(date, timeZone));

        // Live-updating formats
        case 'TimeFromNow':
            return timeFromNow(date.getTime(), false, localeCode);
        case 'TimeFromNowAbbreviated':
            return timeFromNow(date.getTime(), true, localeCode);
        case 'TimeFromNowCasual':
            return timeFromNowCasual(date, timeZone);
        case 'TimeDuration':
            return timeDuration(Clock.nowInMilliseconds() - date.getTime());
    }
}

/*
 * The locale-aware short formatters, which came from base's own `FormatDate`.
 *
 * They answer the same question as the formatters above, for a caller who has a
 * `LocaleOptions` rather than a locale string, so they belong on the same shelf rather than in
 * a second file a reader has to know about.
 */
/**
 * Format a date in short format
 * Example: "1/1/2025" for 'en-US' locale
 */
export function formatDateShort(date: Date, options?: LocaleOptions): string {
    return new Date(date).toLocaleDateString(options?.languageCode ?? LanguageCodeUs, {
        month: 'numeric',
        day: 'numeric',
        year: 'numeric',
        timeZone: options?.timezone ?? TimeZone.current(),
    });
}

/**
 * Format a date in long format
 * Example: "Wednesday, January 1, 2025" for 'en-US' locale
 */
export function formatDateLong(date: Date, options?: LocaleOptions): string {
    return new Date(date).toLocaleDateString(options?.languageCode ?? LanguageCodeUs, {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone: options?.timezone ?? TimeZone.current(),
    });
}

/**
 * Format month in long format
 * Example: "January 2025" for 'en-US' locale
 */
export function formatDateMonth(date: Date, options?: LocaleOptions): string {
    return new Date(date).toLocaleDateString(options?.languageCode ?? LanguageCodeUs, {
        month: 'long',
        year: 'numeric',
        timeZone: options?.timezone ?? TimeZone.current(),
    });
}

/**
 * Format a timestamp in long format
 * Example: "Wednesday, January 1, 2025 at 12:00:00 AM" for 'en-US' locale
 */
export function formatDateTimestamp(date: Date, options?: LocaleOptions): string {
    return new Date(date).toLocaleDateString(options?.languageCode ?? LanguageCodeUs, {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        timeZoneName: 'short',
        timeZone: options?.timezone ?? TimeZone.current(),
    });
}

/**
 * Format a date in short MM/YY format
 * Example: "11/25" for 'en-US' locale
 */
export function formatDateMonthYear(date: Date, options?: LocaleOptions): string {
    return new Date(date).toLocaleDateString(options?.languageCode ?? LanguageCodeUs, {
        month: '2-digit',
        year: '2-digit',
        timeZone: options?.timezone ?? TimeZone.current(),
    });
}

/**
 * Format a date as a version timestamp for cache-busting query parameters, in UTC, since a version
 * must read the same wherever it is made.
 * Example: "2026-03-05-14-32-08"
 */
export function formatDateVersion(date: Date): string {
    return date
        .toISOString()
        .replace('T', '-')
        .replace(/[:]/g, '-')
        .replace(/\.\d{3}Z$/, '');
}

/**
 * A date as ISO 8601 text on `timeZone`'s wall clock, the zone in effect unless named, with that zone's offset then,
 * so the text names the same moment toISOString does while reading as the reader's own time.
 *
 * @example
 * dateToISOStringWithTimezone(new Date('2023-10-01T10:00:00Z'), 'Europe/Berlin')
 * // Returns: "2023-10-01T12:00:00.000+02:00"
 */
export function dateToISOStringWithTimezone(date: Date, timeZone: string = TimeZone.current()): string {
    const wall = TimeZone.wallClock(date, timeZone);
    const offsetInMinutes = TimeZone.offsetInMinutes(timeZone, date);
    const padded = function(value: number, length = 2): string {
        return String(value).padStart(length, '0');
    };
    const date8601 = `${String(wall.year)}-${padded(wall.month)}-${padded(wall.day)}`;
    const time8601 = `${padded(wall.hours)}:${padded(wall.minutes)}:${padded(wall.seconds)}.${padded(wall.milliseconds, 3)}`;
    const offset8601 = `${offsetInMinutes < 0 ? '-' : '+'}${padded(Math.floor(Math.abs(offsetInMinutes) / 60))}:${padded(
        Math.abs(offsetInMinutes) % 60,
    )}`;
    return `${date8601}T${time8601}${offset8601}`;
}
