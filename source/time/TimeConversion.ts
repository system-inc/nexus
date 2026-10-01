/*
 * Converting a time value from one unit or vocabulary to another.
 *
 * Turning 14 into "2 PM", a month index into its name in a locale, a duration in milliseconds into
 * the largest unit that fits. No Date involved in most of it, which is what separates this from
 * formatting next door.
 */

// Dependencies - Nexus
import { arrayFromLength } from '@nexus/source/collections/Array';
import { getDateTimeFormatter, scaleMillisecondsToUnit } from '@nexus/source/time/FormatTime';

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
    return arrayFromLength(12, function(index) {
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
    return arrayFromLength(7, function(index) {
        return formatter.format(new Date(2026, 0, 4 + index));
    });
}

/**
 * Gets the day name for a date. Formatting the date directly means there is no list to index into,
 * so the day a `Date` reports always has a name.
 *
 * @example
 * dayName(new Date(2026, 0, 4))          // "Sunday"
 * dayName(new Date(2026, 0, 4), 'de')    // "Sonntag"
 * dayName(new Date(2026, 0, 4), 'en', 'short')  // "Sun"
 */
export function dayName(date: Date, localeCode: string = 'en', style: 'long' | 'short' | 'narrow' = 'long'): string {
    return getDateTimeFormatter(localeCode, { weekday: style }).format(date);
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
