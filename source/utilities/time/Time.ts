// ================================================================================================
// Intl.DateTimeFormat Cache
// ================================================================================================

// Cache for Intl.DateTimeFormat instances to avoid creating new instances on every call
const dateTimeFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getDateTimeFormatter(localeCode: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    const cacheKey = `${localeCode}:${JSON.stringify(options)}`;
    let formatter = dateTimeFormatterCache.get(cacheKey);
    if(!formatter) {
        formatter = new Intl.DateTimeFormat(localeCode, options);
        dateTimeFormatterCache.set(cacheKey, formatter);
    }
    return formatter;
}

// ================================================================================================
// Date Parsing
// ================================================================================================

/**
 * Parses a timestamp as UTC. Accepts:
 *   - ISO 8601 strings (`2026-04-23T08:10:32Z`)
 *   - Space-separated SQL-style strings (`2026-04-23 08:10:32[.ffffff]`),
 *     which the native `Date` constructor would otherwise parse as *local*
 *     time and shift by the local offset
 *   - Numeric epochs as `number` or all-digit string, seconds vs.
 *     milliseconds chosen by magnitude (`< 1e12` → seconds, `>= 1e12` → ms).
 *     Stripe and a lot of REST APIs emit epoch seconds as plain ints, so
 *     `nextBillingAt: 1779454800` reaches the client without a string form.
 *
 * Returns `null` for empty/invalid input.
 *
 * @example
 * parseUtcTimestamp('2026-04-23 08:10:32.962000')
 * // → Date representing 2026-04-23T08:10:32.962Z
 * parseUtcTimestamp(1779454800)
 * // → Date representing 2026-05-22T17:00:00.000Z (seconds)
 * parseUtcTimestamp(1779454800000)
 * // → same instant (milliseconds)
 */
export function parseUtcTimestamp(value: string | number | null | undefined): Date | null {
    if(value === null || value === undefined || value === '') return null;

    if(typeof value === 'number' || /^-?\d+$/.test(value)) {
        const numeric = typeof value === 'number' ? value : Number(value);
        if(!Number.isFinite(numeric)) return null;
        /*
         * `>= 1e12` → milliseconds, smaller → seconds. The crossover sits
         * between any plausible epoch-seconds value (10-digit ≈ today,
         * 11-digit ≈ year 5138) and any plausible epoch-milliseconds value
         * (13-digit ≈ today). Anything past it is too far in the future to
         * mistake for seconds in practice.
         */
        const milliseconds = Math.abs(numeric) >= 1e12 ? numeric : numeric * 1000;
        const date = new Date(milliseconds);
        return isNaN(date.getTime()) ? null : date;
    }

    // Space-separated SQL-style timestamps are assumed UTC. MySQL, Postgres,
    // SQLite, and PlanetScale all serialize `datetime`/`timestamp` columns
    // this way when the stored value is UTC.
    const spaceSeparatedUtcPattern = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/;
    const normalized = spaceSeparatedUtcPattern.test(value) ? value.replace(' ', 'T') + 'Z' : value;

    const date = new Date(normalized);
    return isNaN(date.getTime()) ? null : date;
}

// ================================================================================================
// Date Formatting
// ================================================================================================

/**
 * Formats a date as ISO 8601 format (`YYYY-MM-DD`).
 * This is a machine format and is intentionally locale-independent.
 *
 * @example
 * dateIso8601(new Date('2025-01-15T14:30:00'))
 * // Returns: "2025-01-15"
 */
export function dateIso8601(date: Date, timeZone?: string): string {
    if(timeZone) {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(date);
    }
    return date.toISOString().split('T')[0] || '';
}

/**
 * Formats a date with full month name, day, and year.
 *
 * @example
 * dateFull(new Date('2025-01-15'))
 * // en: "January 15, 2025" | de: "15. Januar 2025" | ja: "2025年1月15日"
 */
export function dateFull(date: Date, localeCode: string = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        ...(timeZone && { timeZone }),
    }).format(date);
}

/**
 * Formats a date with abbreviated month name, day, and year.
 *
 * @example
 * dateCompact(new Date('2025-01-15'))
 * // en: "Jan 15, 2025" | de: "15. Jan. 2025" | ja: "2025/01/15"
 */
export function dateCompact(date: Date, localeCode: string = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        ...(timeZone && { timeZone }),
    }).format(date);
}

/**
 * Formats a date with weekday name, full month, day, and year.
 *
 * @example
 * dateWeekday(new Date('2025-01-15'))
 * // en: "Wednesday, January 15, 2025" | de: "Mittwoch, 15. Januar 2025"
 */
export function dateWeekday(date: Date, localeCode: string = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        ...(timeZone && { timeZone }),
    }).format(date);
}

/**
 * Formats a date with abbreviated weekday, month, day, and year.
 *
 * @example
 * dateWeekdayCompact(new Date('2025-01-15'))
 * // en: "Wed, Jan 15, 2025" | de: "Mi., 15. Jan. 2025"
 */
export function dateWeekdayCompact(date: Date, localeCode: string = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        ...(timeZone && { timeZone }),
    }).format(date);
}

/**
 * Formats a date as month and year only.
 *
 * @example
 * dateMonthYear(new Date('2025-01-15'))
 * // en: "January 2025" | de: "Januar 2025" | ja: "2025年1月"
 */
export function dateMonthYear(date: Date, localeCode: string = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        year: 'numeric',
        month: 'long',
        ...(timeZone && { timeZone }),
    }).format(date);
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
export function dateTodayYesterdayOrDate(date: Date, localeCode: string = 'en', timeZone?: string): string {
    const contextualDay = getContextualDay(date);

    if(contextualDay === 'Today') {
        return 'Today';
    }
    else if(contextualDay === 'Yesterday') {
        return 'Yesterday';
    }
    else {
        return getDateTimeFormatter(localeCode, {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            ...(timeZone && { timeZone }),
        }).format(date);
    }
}

/**
 * Formats a date showing time if today, otherwise shows the date.
 *
 * @example
 * dateTimeIfTodayOrDate(new Date()) // en: "2:30 PM" (if today)
 * dateTimeIfTodayOrDate(oldDate)    // en: "Jan 15" | de: "15. Jan."
 */
export function dateTimeIfTodayOrDate(date: Date, localeCode: string = 'en', timeZone?: string): string {
    const contextualDay = getContextualDay(date);

    if(contextualDay === 'Today') {
        return formatTime(date, localeCode, timeZone);
    }
    return getDateTimeFormatter(localeCode, {
        month: 'short',
        day: 'numeric',
        ...(timeZone && { timeZone }),
    }).format(date);
}

// ================================================================================================
// Date and Time Formatting
// ================================================================================================

/**
 * Formats a date with ISO date and 12-hour time.
 * The ISO date portion is locale-independent; the time portion is locale-aware.
 *
 * @example
 * dateTimeIso8601(new Date('2025-01-15T14:30:00'))
 * // Returns: "2025-01-15 2:30 PM" (UTC date, local time)
 *
 * dateTimeIso8601(new Date('2025-01-15T14:30:00'), true)
 * // Returns: "2025-01-15 2:30 PM" (local date and time)
 */
export function dateTimeIso8601(
    date: Date,
    useLocalTimezone: boolean = false,
    localeCode: string = 'en',
    timeZone?: string,
): string {
    let isoDate: string;

    if(useLocalTimezone || timeZone) {
        if(timeZone) {
            // Use Intl to get the date parts in the target timezone
            const parts = new Intl.DateTimeFormat('en-CA', {
                timeZone,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).format(date);
            isoDate = parts;
        }
        else {
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const day = String(date.getDate()).padStart(2, '0');
            isoDate = `${year}-${month}-${day}`;
        }
    }
    else {
        isoDate = date.toISOString().split('T')[0] || '';
    }

    const time = formatTime(date, localeCode, timeZone);

    return `${isoDate} ${time}`;
}

/**
 * Formats a date with weekday, full date, time, and timezone abbreviation.
 *
 * @example
 * dateTimeWeekday(new Date('2026-03-19T21:20:00Z'))
 * // en: "Thursday, March 19, 2026 at 3:20 PM MDT"
 */
export function dateTimeWeekday(date: Date, localeCode: string = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
        ...(timeZone && { timeZone }),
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
export function dateTimeFull(date: Date, localeCode: string = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        ...(timeZone && { timeZone }),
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
export function dateTimeCompact(date: Date, localeCode: string = 'en', timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        ...(timeZone && { timeZone }),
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
export function dateTimeAtTime(date: Date, localeCode: string = 'en', timeZone?: string): string {
    const contextualDay = getContextualDay(date);

    if(contextualDay === 'Today') {
        return 'Today at ' + formatTime(date, localeCode, timeZone);
    }
    else if(contextualDay === 'Yesterday') {
        return 'Yesterday at ' + formatTime(date, localeCode, timeZone);
    }
    else {
        return dateTimeCompact(date, localeCode, timeZone);
    }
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
export function timeOnly(date: Date, localeCode: string = 'en', timeZone?: string): string {
    return formatTime(date, localeCode, timeZone);
}

/**
 * Formats time with seconds and the long-generic timezone name.
 * Used where precision matters: audit tooltips, log lines, debug views.
 *
 * @example
 * timeOnlyWithSecondsAndZone(new Date('2025-01-15T14:30:45'))
 * // en: "2:30:45 PM Mountain Time" | de: "14:30:45 Mountain-Zeit"
 */
export function timeOnlyWithSecondsAndZone(date: Date, localeCode: string = 'en', timeZone?: string): string {
    const formatter = getDateTimeFormatter(localeCode, {
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        hour12: undefined,
        timeZoneName: 'longGeneric',
        timeZone: timeZone,
    });
    return formatter.format(date);
}

/**
 * Formats time with contextual day prefix (Today/Yesterday) if applicable.
 *
 * @example
 * dateTimeTodayOrYesterday(new Date())  // "Today, 2:30 PM"
 * dateTimeTodayOrYesterday(yesterday)   // "Yesterday, 3:45 PM"
 * dateTimeTodayOrYesterday(oldDate)     // en: "2:30 PM" | de: "14:30"
 */
export function dateTimeTodayOrYesterday(date: Date, localeCode: string = 'en', timeZone?: string): string {
    const contextualDay = getContextualDay(date);
    const time = formatTime(date, localeCode, timeZone);

    if(contextualDay === 'Today') {
        return 'Today, ' + time;
    }
    else if(contextualDay === 'Yesterday') {
        return 'Yesterday, ' + time;
    }
    else {
        return time;
    }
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

// ================================================================================================
// Relative Time
// ================================================================================================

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
function scaleMillisecondsToUnit(absoluteMilliseconds: number): {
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
 * Formats a millisecond duration as a human-readable span label, scaled to the largest fitting unit.
 * The time-domain twin of File.ts's bytesToScaledUnits (raw magnitude to scaled unit). Non-directional
 * (no "ago"/"in") and supports decimals, so it can say "4.2 years" where timeFromNow's Intl formatter
 * can only say "4 years ago". Use it for a range's span, an elapsed duration, an "over the last X"
 * caption.
 *
 * The sign of the input is ignored, since a span has no direction. `decimals` defaults to 1, and
 * `trimZeros` defaults to true so whole spans read clean ("6 years", not "6.0 years").
 *
 * @example
 * millisecondsToScaledUnits(1000 * 60 * 60 * 24 * 1533) // Returns: "4.2 years"
 * millisecondsToScaledUnits(1000 * 60 * 60 * 24 * 45)   // Returns: "45 days"
 */
export function millisecondsToScaledUnits(
    milliseconds: number,
    options?: { decimals?: number; trimZeros?: boolean },
): string {
    const decimals = options?.decimals ?? 1;
    const trimZeros = options?.trimZeros ?? true;

    const { unit, value } = scaleMillisecondsToUnit(Math.abs(milliseconds));

    let formatted = value.toFixed(decimals);
    if(trimZeros && formatted.includes('.')) {
        formatted = formatted.replace(/\.?0+$/, '');
    }

    // Intl.NumberFormat gives locale-aware pluralization ("1 year" vs "2 years") for free.
    const plural = Number(formatted) === 1 ? unit : `${unit}s`;
    return `${Number(formatted).toLocaleString()} ${plural}`;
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
    millisecondsSinceUnixEpoch: number,
    abbreviated: boolean = false,
    localeCode: string = 'en',
    options?: { twoUnits?: boolean },
): string {
    const delta = new Date().getTime() - millisecondsSinceUnixEpoch;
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

/**
 * Natural, conversational relative time formatting.
 * "tomorrow", "in a couple days", "in 3 days", "next week", "in 2 weeks", "in about a month"
 * Only handles future dates. Returns empty string for past/today.
 */
export function timeFromNowCasual(date: Date): string {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const target = new Date(date);
    target.setHours(0, 0, 0, 0);
    const days = Math.round((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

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

// ================================================================================================
// Machine-Readable Formatting
// ================================================================================================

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
    return parsed ? parsed.toISOString().substring(0, 10) : value;
}

// ================================================================================================
// Duration Formatting
// ================================================================================================

/**
 * Converts milliseconds to a colon-separated duration string. Minutes and seconds always appear;
 * larger units are prepended only when non-zero.
 *
 * @example
 * timeDuration(3661000) // Returns: "1:1:01" (1 hour, 1 minute, 1 second)
 * timeDuration(5000)    // Returns: "0:05" (5 seconds)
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

    const parts = [];

    if(years > 0) parts.push(`${years}`);
    if(months > 0) parts.push(`${months}`);
    if(days > 0) parts.push(`${days}`);
    if(hours > 0) parts.push(`${hours}`);

    // Always show minutes and seconds
    parts.push(`${minutes}`);
    parts.push(`${remainingSeconds < 10 ? '0' : ''}${remainingSeconds}`);

    return parts.join(':');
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
// Month Helpers
// ================================================================================================

/**
 * Returns an array of all 12 month names in the given locale.
 *
 * @example
 * localizedMonthNames('en')           // ["January", "February", ..., "December"]
 * localizedMonthNames('en', 'short')  // ["Jan", "Feb", ..., "Dec"]
 * localizedMonthNames('de')           // ["Januar", "Februar", ..., "Dezember"]
 */
export function localizedMonthNames(localeCode: string = 'en', style: 'long' | 'short' = 'long'): string[] {
    const formatter = getDateTimeFormatter(localeCode, { month: style });
    return Array.from({ length: 12 }, function (_element, index) {
        return formatter.format(new Date(2026, index, 1));
    });
}

/**
 * Returns an array of all 7 day names in the given locale, starting from Sunday.
 *
 * @example
 * localizedDayNames('en')            // ["Sunday", "Monday", ..., "Saturday"]
 * localizedDayNames('en', 'short')   // ["Sun", "Mon", ..., "Sat"]
 * localizedDayNames('en', 'narrow')  // ["S", "M", ..., "S"]
 */
export function localizedDayNames(localeCode: string = 'en', style: 'long' | 'short' | 'narrow' = 'long'): string[] {
    const formatter = getDateTimeFormatter(localeCode, { weekday: style });
    // Jan 4, 2026 is a Sunday
    return Array.from({ length: 7 }, function (_element, index) {
        return formatter.format(new Date(2026, 0, 4 + index));
    });
}

/**
 * Gets the full month name for a given month number (1-based).
 *
 * @example
 * monthName(1)        // "January"
 * monthName(6, 'de')  // "Juni"
 */
export function monthName(month: number, localeCode: string = 'en'): string {
    return getDateTimeFormatter(localeCode, { month: 'long' }).format(new Date(2026, month - 1, 1));
}

/**
 * Gets the abbreviated month name for a given month number (1-based).
 *
 * @example
 * monthAbbreviation(1)        // "Jan"
 * monthAbbreviation(6, 'de')  // "Jun."
 */
export function monthAbbreviation(month: number, localeCode: string = 'en'): string {
    return getDateTimeFormatter(localeCode, { month: 'short' }).format(new Date(2026, month - 1, 1));
}

// ================================================================================================
// Hour Format Conversion
// ================================================================================================

/**
 * Converts an hour in 24-hour format (0-23) to 12-hour format with period.
 *
 * @example
 * hour24To12(0)   // Returns: { hour: 12, period: 'AM' }
 * hour24To12(15)  // Returns: { hour: 3, period: 'PM' }
 */
export function hour24To12(hour24: number): {
    hour: number;
    period: 'AM' | 'PM';
} {
    if(hour24 === 0) {
        return { hour: 12, period: 'AM' };
    }
    if(hour24 < 12) {
        return { hour: hour24, period: 'AM' };
    }
    if(hour24 === 12) {
        return { hour: 12, period: 'PM' };
    }
    return { hour: hour24 - 12, period: 'PM' };
}

/**
 * Converts an hour in 12-hour format (1-12) with period to 24-hour format (0-23).
 *
 * @example
 * hour12To24(12, 'AM') // Returns: 0
 * hour12To24(3, 'PM')  // Returns: 15
 */
export function hour12To24(hour12: number, period: 'AM' | 'PM'): number {
    if(period === 'AM') {
        return hour12 === 12 ? 0 : hour12;
    }
    return hour12 === 12 ? 12 : hour12 + 12;
}

// ================================================================================================
// Time Zones
// ================================================================================================

/**
 * Formats an IANA time zone identifier (e.g. "America/New_York") as a display label.
 *
 * @example
 * timeZoneLabel("America/New_York")  // Returns: "America / New York"
 * timeZoneLabel("Asia/Ho_Chi_Minh")  // Returns: "Asia / Ho Chi Minh"
 */
export function timeZoneLabel(timeZone: string): string {
    return timeZone.replace(/_/g, ' ').replace(/\//g, ' / ');
}

/**
 * Returns the current time in a time zone, formatted the same as timeOnly().
 *
 * @example
 * timeOnlyFromTimeZone("America/New_York")  // en: "2:30 PM" | de: "14:30"
 */
export function timeOnlyFromTimeZone(timeZone: string, localeCode: string = 'en'): string {
    return getDateTimeFormatter(localeCode, {
        timeZone: timeZone,
        hour: 'numeric',
        minute: '2-digit',
    }).format(new Date());
}

/**
 * Returns the current UTC offset label for a time zone.
 * This is locale-independent (always returns "UTC+N" format).
 *
 * @example
 * timeZoneOffsetLabel("America/New_York")  // "UTC-5"
 * timeZoneOffsetLabel("Asia/Kolkata")      // "UTC+5:30"
 */
export function timeZoneOffsetLabel(timeZone: string): string {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timeZone,
        timeZoneName: 'longOffset',
    }).formatToParts(now);

    const offsetPart = parts.find(function (part) {
        return part.type === 'timeZoneName';
    });

    // offsetPart.value is like "GMT+05:30" or "GMT-05:00" or "GMT"
    const raw = offsetPart?.value ?? 'GMT';
    if(raw === 'GMT') return 'UTC+0';

    // Replace GMT with UTC and strip trailing :00 for whole-hour offsets
    const utc = raw.replace('GMT', 'UTC');

    // Remove leading zeros from hours (e.g., UTC-05 → UTC-5) and strip :00
    return utc.replace(/([+-])0(\d)/, '$1$2').replace(/:00$/, '');
}

// ================================================================================================
// Internal Helpers
// ================================================================================================

/**
 * Formats a time using Intl.DateTimeFormat.
 * Shared by all functions that need to render a time string.
 */
export function formatTime(date: Date, localeCode: string, timeZone?: string): string {
    return getDateTimeFormatter(localeCode, {
        hour: 'numeric',
        minute: '2-digit',
        ...(timeZone && { timeZone }),
    }).format(date);
}

/**
 * Determines if a date is today, yesterday, or neither.
 * Shared by all contextual date functions.
 */
export function getContextualDay(date: Date): 'Today' | 'Yesterday' | null {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    const inputDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());

    if(inputDate.getTime() === today.getTime()) {
        return 'Today';
    }
    else if(inputDate.getTime() === yesterday.getTime()) {
        return 'Yesterday';
    }
    return null;
}

/**
 * Measures how long a synchronous callback takes, returning the rounded elapsed milliseconds alongside
 * whatever the callback returned.
 *
 * The tuple is the point. A timing helper that returns only the duration forces the caller to hoist a
 * variable and assign to it inside the callback, so a "just add timing" edit ends up restructuring the
 * code it set out to measure.
 *
 * @example
 * const [elapsedMilliseconds, files] = measureElapsedMilliseconds(() => getChangedFiles(root));
 */
export function measureElapsedMilliseconds<ReturnValue>(callbackFunction: () => ReturnValue): [number, ReturnValue] {
    const startedAt = performance.now();
    const result = callbackFunction();
    return [Math.round(performance.now() - startedAt), result];
}
