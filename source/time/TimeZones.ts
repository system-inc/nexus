// Dependencies - Nexus
import { Clock } from '@nexus/source/time/Clock';

// ================================================================================================
// Time Zone Utilities
// ================================================================================================

// A zone's offset and name are read at now on the clock in effect, from the host's time zone database.

/**
 * Gets the current UTC offset for a time zone (e.g., "UTC-5", "UTC+9", "UTC+0").
 *
 * @param {string} timeZone - IANA time zone identifier (e.g., "America/New_York")
 * @returns {string} The UTC offset string
 */
export function timeZoneOffset(timeZone: string): string {
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone,
        timeZoneName: 'shortOffset',
    });
    const parts = formatter.formatToParts(Clock.nowAsDate());
    const offset =
        parts.find(function(part) {
            return part.type === 'timeZoneName';
        })?.value ?? '';

    // Convert GMT to UTC and ensure +0 for consistency
    if(offset === 'GMT') {
        return 'UTC+0';
    }

    return offset.replace('GMT', 'UTC');
}

/**
 * Formats a time zone identifier for display (e.g., "America/New_York" -> "New York").
 *
 * @param {string} timeZone - IANA time zone identifier
 * @returns {string} Human-readable city/region name
 */
export function formatTimeZoneName(timeZone: string): string {
    // Get the city part (after the last slash)
    const parts = timeZone.split('/');
    const lastPart = parts.at(-1);
    // An empty last segment (a trailing slash) means no city, so the whole identifier stands in.
    const city = lastPart === undefined || lastPart === '' ? timeZone : lastPart;
    // Replace underscores with spaces
    return city.replace(/_/g, ' ');
}

/**
 * Formats a time zone identifier with full path for display
 * (e.g., "America/New_York" -> "America / New York").
 *
 * @param {string} timeZone - IANA time zone identifier
 * @returns {string} Human-readable full path
 */
export function formatTimeZoneFullPath(timeZone: string): string {
    return timeZone.replace(/_/g, ' ').replace(/\//g, ' / ');
}

/**
 * Gets the user's current time zone from the browser.
 *
 * @returns {string} IANA time zone identifier (e.g., "America/New_York")
 */
export function userTimeZone(): string {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Gets the abbreviated time zone name (e.g., "MST", "EST", "PDT").
 *
 * @param {string} timeZone - IANA time zone identifier (e.g., "America/Denver")
 * @returns {string} The abbreviated time zone name
 *
 * @example
 * timeZoneAbbreviation("America/Denver")    // Returns: "MST" or "MDT" depending on DST
 * timeZoneAbbreviation("America/New_York")  // Returns: "EST" or "EDT" depending on DST
 * timeZoneAbbreviation("UTC")               // Returns: "UTC"
 */
export function timeZoneAbbreviation(timeZone: string): string {
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone,
        timeZoneName: 'short',
    });
    const parts = formatter.formatToParts(Clock.nowAsDate());
    const timeZoneNamePart = parts.find(function(part) {
        return part.type === 'timeZoneName';
    });
    // An empty name means Intl gave nothing usable, so the identifier stands in.
    return timeZoneNamePart === undefined || timeZoneNamePart.value === '' ? timeZone : timeZoneNamePart.value;
}

/**
 * Gets the localized display name for a time zone using Intl.DateTimeFormat.
 *
 * @example
 * localizedTimeZoneName('America/Denver', 'ko')  // "미 산지 하계 표준시"
 * localizedTimeZoneName('Asia/Tokyo', 'ja')       // "日本標準時"
 */
export function localizedTimeZoneName(timeZone: string, localeCode = 'en'): string {
    if(timeZone === 'UTC') return 'UTC';

    const formatter = new Intl.DateTimeFormat(localeCode, {
        timeZone,
        timeZoneName: 'long',
    });
    const parts = formatter.formatToParts(Clock.nowAsDate());
    const timeZoneNamePart = parts.find(function(part) {
        return part.type === 'timeZoneName';
    });
    // An empty name means Intl gave nothing usable, so the readable identifier stands in.
    return timeZoneNamePart === undefined || timeZoneNamePart.value === ''
        ? formatTimeZoneFullPath(timeZone)
        : timeZoneNamePart.value;
}

// Map IANA region prefixes to UN M49 continent codes for localization
const ianaRegionToM49: Record<string, string> = {
    Africa: '002',
    America: '019',
    Antarctica: '010',
    Arctic: '019',
    Asia: '142',
    Atlantic: '019',
    Australia: '009',
    Europe: '150',
    Indian: '142',
    Pacific: '009',
};

/**
 * Formats the IANA timezone path with a localized continent name.
 * City names are proper nouns and stay as-is.
 *
 * @example
 * localizedTimeZonePath('America/Denver', 'ko')  // "아메리카 대륙 / Denver"
 * localizedTimeZonePath('Asia/Tokyo', 'ja')       // "アジア / Tokyo"
 */
export function localizedTimeZonePath(timeZone: string, localeCode = 'en'): string {
    const parts = timeZone.split('/');
    // A zone needs a region and a city, so anything shorter comes back as it arrived
    const [ianaRegion] = parts;
    const lastPart = parts.at(-1);
    if(ianaRegion === undefined || lastPart === undefined || parts.length < 2) return timeZone;

    const city = lastPart.replace(/_/g, ' ');
    const m49Code = ianaRegionToM49[ianaRegion];

    if(m49Code) {
        let localizedRegion: string | undefined;
        try {
            localizedRegion = new Intl.DisplayNames(localeCode, { type: 'region' }).of(m49Code);
        }
        catch(error) {
            // Intl says a locale it can't read with a RangeError, and its two calls are all the try holds; the IANA
            // region name below stands in.
            if(!(error instanceof RangeError)) {
                throw error;
            }
        }
        // Verify it actually localized (some browsers return the code as-is)
        if(localizedRegion && localizedRegion !== m49Code) {
            return `${localizedRegion} / ${city}`;
        }
    }

    return `${ianaRegion.replace(/_/g, ' ')} / ${city}`;
}

// Type for time zone option
export interface TimeZoneMenuItemInterface {
    value: string;
    children: string;
}

/**
 * Gets all available time zones as options for a select component.
 * Time zones are sorted by UTC offset, then alphabetically by localized name.
 * Includes UTC at the beginning of the list.
 *
 * @param localeCode - Locale for localizing timezone names (default: 'en')
 * @returns {TimeZoneMenuItemInterface[]} Array of time zone options with value and display label
 */
export function timeZoneMenuItems(localeCode = 'en'): TimeZoneMenuItemInterface[] {
    // Get all IANA time zones and add UTC (which is not included by default)
    const timeZones = ['UTC', ...Intl.supportedValuesOf('timeZone')];

    // Build options with offset for sorting
    const optionsWithOffset = timeZones.map(function(timeZone) {
        const offset = timeZoneOffset(timeZone);
        const localizedName = localizedTimeZoneName(timeZone, localeCode);

        // Parse offset for sorting (e.g., "UTC-5" -> -5, "UTC+9" -> 9)
        let offsetMinutes = 0;
        const offsetMatch = /UTC([+-])(\d{1,2})(?::(\d{2}))?/.exec(offset);
        if(offsetMatch) {
            const sign = offsetMatch[1] === '+' ? 1 : -1;
            const hours = parseInt(offsetMatch[2] ?? '0', 10);
            const minutes = parseInt(offsetMatch[3] ?? '0', 10);
            offsetMinutes = sign * (hours * 60 + minutes);
        }

        // Include the localized path for disambiguation since multiple zones share the same localized name
        const localizedPath = localizedTimeZonePath(timeZone, localeCode);
        const displayLabel = timeZone === 'UTC' ? 'UTC+0 · UTC' : `${offset} · ${localizedName} (${localizedPath})`;

        return {
            value: timeZone,
            children: displayLabel,
            offsetMinutes,
            localizedName,
        };
    });

    // Sort by offset, then alphabetically by localized name
    optionsWithOffset.sort(function(left, right) {
        if(left.offsetMinutes !== right.offsetMinutes) {
            return left.offsetMinutes - right.offsetMinutes;
        }
        return left.localizedName.localeCompare(right.localizedName, localeCode);
    });

    // Return without the sorting helper fields
    return optionsWithOffset.map(function(option) {
        return {
            value: option.value,
            children: option.children,
        };
    });
}
