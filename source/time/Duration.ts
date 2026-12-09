// Dependencies - Nexus
import { pluralize } from '@nexus/source/text/String';
import { currentDate } from '@nexus/source/time/Clock';
import { MillisecondsPerMinute } from '@nexus/source/time/TimeUnits';
/**
 * The components an ISO 8601 duration can carry, in descending magnitude.
 * Every field is present; an absent unit reads as 0.
 */
export interface DurationComponentsInterface {
    years: number;
    months: number;
    weeks: number;
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
}

// PnYnMnWnDTnHnMnS. Only the smallest unit present may carry a fraction, which
// the parse below enforces; the pattern itself allows one on any time unit.
const durationPattern =
    /^P(?:(\d+(?:\.\d+)?Y)?(\d+(?:\.\d+)?M)?(\d+(?:\.\d+)?W)?(\d+(?:\.\d+)?D)?(?:T(\d+(?:\.\d+)?H)?(\d+(?:\.\d+)?M)?(\d+(?:\.\d+)?S)?)?)$/;

const durationUnits = ['years', 'months', 'weeks', 'days', 'hours', 'minutes', 'seconds'] as const;

/**
 * Parses an ISO 8601 duration string (`P1Y2M10DT2H30M`) into its components.
 *
 * A comma is accepted as the decimal separator, which ISO 8601 permits and
 * prefers. Only the smallest unit actually present may be fractional, so
 * `PT1.5H` parses and `P1.5YT2H` does not.
 *
 * @throws RangeError when the string is not a well-formed duration.
 */
export function parseDuration(durationString: string): DurationComponentsInterface {
    const matches = durationPattern.exec(durationString.replace(/,/g, '.'));
    if(!matches) {
        throw new RangeError(`invalid duration: ${durationString}`);
    }

    // Drop the full-match entry so the groups line up with durationUnits.
    const unitMatches = matches.slice(1);
    if(unitMatches.every((unitMatch) => unitMatch === undefined)) {
        throw new RangeError(`invalid duration: ${durationString}`);
    }

    const fractionalIndex = unitMatches.findIndex((unitMatch) => unitMatch?.includes('.'));
    if(fractionalIndex !== -1) {
        const smallestPresentIndex = unitMatches.reduce(
            (smallest, unitMatch, index) => (unitMatch !== undefined ? index : smallest),
            -1,
        );
        if(fractionalIndex !== smallestPresentIndex) {
            throw new RangeError('only the smallest unit can be fractional');
        }
    }

    const components = {} as DurationComponentsInterface;
    durationUnits.forEach(function(unit, index) {
        components[unit] = parseFloat(unitMatches[index] ?? '0') || 0;
    });
    return components;
}

export function dateFromDuration(durationString: string, anchor?: number): Date {
    const dur = parseDuration(durationString);
    const anchorDate = anchor !== undefined ? new Date(anchor) : currentDate();

    // Rebuild the anchor as a UTC-based "calendar" point
    const resultDate = new Date(
        Date.UTC(
            anchorDate.getUTCFullYear(),
            anchorDate.getUTCMonth(),
            anchorDate.getUTCDate(),
            anchorDate.getUTCHours(),
            anchorDate.getUTCMinutes(),
            anchorDate.getUTCSeconds(),
            anchorDate.getUTCMilliseconds(),
        ),
    );

    if(dur.years) {
        resultDate.setUTCFullYear(resultDate.getUTCFullYear() + dur.years);
    }
    if(dur.months) {
        resultDate.setUTCMonth(resultDate.getUTCMonth() + dur.months);
    }
    if(dur.weeks) {
        resultDate.setUTCDate(resultDate.getUTCDate() + dur.weeks * 7);
    }
    if(dur.days) {
        resultDate.setUTCDate(resultDate.getUTCDate() + dur.days);
    }
    if(dur.hours) {
        resultDate.setUTCHours(resultDate.getUTCHours() + dur.hours);
    }
    if(dur.minutes) {
        resultDate.setUTCMinutes(resultDate.getUTCMinutes() + dur.minutes);
    }
    if(dur.seconds) {
        resultDate.setUTCSeconds(resultDate.getUTCSeconds() + dur.seconds);
    }

    return resultDate;
}

/*
 * The minutes-to-ISO-8601 conversions, which parse and render the same grammar the components
 * above describe. One duration concept, one file.
 */

// ================================================================================================
// ISO-8601 Duration Utilities
// ================================================================================================

/**
 * Converts a number of minutes to an ISO-8601 duration string.
 *
 * @param {number} minutes - The number of minutes
 * @returns {string} The ISO-8601 duration string
 *
 * @example
 * minutesToIso8601Duration(60)   // Returns: "PT1H"
 * minutesToIso8601Duration(30)   // Returns: "PT30M"
 * minutesToIso8601Duration(90)   // Returns: "PT1H30M"
 * minutesToIso8601Duration(1440) // Returns: "PT24H"
 */
export function minutesToIso8601Duration(minutes: number): string {
    if(minutes >= 60 && minutes % 60 === 0) {
        return `PT${minutes / 60}H`;
    }
    return `PT${minutes}M`;
}

/**
 * Parses an ISO-8601 duration string and returns the total minutes.
 *
 * @param {string} duration - The ISO-8601 duration string (e.g., "PT1H30M")
 * @returns {number} The total number of minutes
 *
 * @example
 * iso8601DurationToMinutes("PT1H")    // Returns: 60
 * iso8601DurationToMinutes("PT30M")   // Returns: 30
 * iso8601DurationToMinutes("PT1H30M") // Returns: 90
 * iso8601DurationToMinutes("PT90S")   // Returns: 2 (ceiling of 1.5)
 */
export function iso8601DurationToMinutes(duration: string): number {
    const match = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(duration);
    if(!match) {
        return 60; // Default to 1 hour
    }

    const hours = parseInt(match[1] ?? '0', 10);
    const minutes = parseInt(match[2] ?? '0', 10);
    const seconds = parseInt(match[3] ?? '0', 10);

    return hours * 60 + minutes + Math.ceil(seconds / 60);
}

/**
 * Converts an ISO-8601 duration string to a human-readable format.
 *
 * @param {string} duration - The ISO-8601 duration string (e.g., "PT1H30M")
 * @returns {string} A human-readable duration string
 *
 * @example
 * iso8601DurationHumanReadable("PT1H")     // Returns: "1 hour"
 * iso8601DurationHumanReadable("PT2H")     // Returns: "2 hours"
 * iso8601DurationHumanReadable("PT30M")    // Returns: "30 minutes"
 * iso8601DurationHumanReadable("PT1H30M")  // Returns: "1 hour 30 minutes"
 * iso8601DurationHumanReadable("PT1M30S")  // Returns: "1 minute 30 seconds"
 */
export function iso8601DurationHumanReadable(duration: string, localeCode = 'en'): string {
    const match = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(duration);
    if(!match) {
        return duration;
    }

    const hours = parseInt(match[1] ?? '0', 10);
    const minutes = parseInt(match[2] ?? '0', 10);
    const seconds = parseInt(match[3] ?? '0', 10);

    const parts: string[] = [];

    if(hours > 0) {
        parts.push(
            new Intl.NumberFormat(localeCode, { style: 'unit', unit: 'hour', unitDisplay: 'long' }).format(hours),
        );
    }
    if(minutes > 0) {
        parts.push(
            new Intl.NumberFormat(localeCode, { style: 'unit', unit: 'minute', unitDisplay: 'long' }).format(minutes),
        );
    }
    if(seconds > 0) {
        parts.push(
            new Intl.NumberFormat(localeCode, { style: 'unit', unit: 'second', unitDisplay: 'long' }).format(seconds),
        );
    }

    if(parts.length === 0) {
        return duration;
    }

    return parts.join(' ');
}

/**
 * A duration as its largest whole unit, for a label rather than a measurement.
 *
 * Distinct from `timeDuration` and `timeDurationCompact` on the Time shelf, which are precise:
 * they keep every unit down to seconds, so two days reads as `48h 0m 0s`. This one answers "how
 * long, roughly" and drops the remainder, which is what a dashboard cell or a report heading
 * wants.
 *
 * Zero pluralizes, so a period of under a minute reads "0 minutes" rather than "0 minute".
 *
 * @example
 * durationLabel(172800000) // Returns "2 days"
 * durationLabel(3600000) // Returns "1 hour"
 * durationLabel(90000) // Returns "1 minute"
 * durationLabel(0) // Returns "0 minutes"
 */
export function durationLabel(durationInMilliseconds: number): string {
    const minutes = Math.floor(durationInMilliseconds / MillisecondsPerMinute);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if(days > 0) return pluralize(days, 'day');
    if(hours > 0) return pluralize(hours, 'hour');
    return pluralize(minutes, 'minute');
}
