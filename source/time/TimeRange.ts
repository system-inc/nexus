// Dependencies - Nexus
import {
    endOfDay,
    endOfMonth,
    endOfQuarter,
    endOfToday,
    endOfWeek,
    endOfYear,
    isSameDay,
    startOfDay,
    startOfMonth,
    startOfQuarter,
    startOfToday,
    startOfWeek,
    startOfYear,
    subtractDays,
    subtractMonths,
    subtractQuarters,
    subtractWeeks,
    subtractYears,
} from '@nexus/source/time/TimeMath';

// Type - TimeRangeType
export type TimeRangeType = { startTime: Date | undefined; endTime: Date | undefined };

/*
 * Time Range Presets
 *
 * The return type is inferred so it carries the literal keys of the object below. That makes
 * `presets['Last 28 Days']` a known-present value, and a key that does not exist a compile error.
 * Annotating this `Record<string, TimeRangeType>` widens the keys to `string` and every read
 * becomes possibly-undefined, which callers can only close by asserting.
 */
export function getTimeRangePresets() {
    const startOfTodayDate = startOfToday();
    const endOfTodayDate = endOfToday();

    // This object maps preset names to their respective date ranges and handlers
    // This allows for easy management of presets and centralizes the logic for setting date ranges
    return {
        Today: {
            startTime: startOfToday(),
            endTime: endOfTodayDate,
        },
        Yesterday: {
            startTime: startOfDay(subtractDays(startOfTodayDate, 1)),
            endTime: endOfDay(subtractDays(startOfTodayDate, 1)),
        },
        'This Week': {
            startTime: startOfWeek(startOfTodayDate),
            endTime: endOfTodayDate,
        },
        'Last Week': {
            startTime: startOfWeek(subtractWeeks(startOfTodayDate, 1)),
            endTime: endOfWeek(subtractWeeks(startOfTodayDate, 1)),
        },
        'This Month': {
            startTime: startOfMonth(startOfTodayDate),
            endTime: endOfTodayDate,
        },
        'Last Month': {
            startTime: startOfMonth(subtractMonths(startOfTodayDate, 1)),
            endTime: endOfMonth(subtractMonths(startOfTodayDate, 1)),
        },
        'This Quarter': {
            startTime: startOfQuarter(startOfTodayDate),
            endTime: endOfTodayDate,
        },
        'Last Quarter': {
            startTime: startOfQuarter(subtractQuarters(startOfTodayDate, 1)),
            endTime: endOfQuarter(subtractQuarters(startOfTodayDate, 1)),
        },
        'This Year': {
            startTime: startOfYear(startOfTodayDate),
            endTime: endOfTodayDate,
        },
        'Last Year': {
            startTime: startOfYear(subtractYears(startOfTodayDate, 1)),
            endTime: endOfYear(subtractYears(startOfTodayDate, 1)),
        },
        'Last 7 Days': {
            startTime: startOfDay(subtractDays(startOfTodayDate, 6)),
            endTime: endOfTodayDate,
        },
        'Last 14 Days': {
            startTime: startOfDay(subtractDays(startOfTodayDate, 13)),
            endTime: endOfTodayDate,
        },
        'Last 28 Days': {
            startTime: startOfDay(subtractDays(startOfTodayDate, 27)),
            endTime: endOfTodayDate,
        },
        'Last 60 Days': {
            startTime: startOfDay(subtractDays(startOfTodayDate, 59)),
            endTime: endOfTodayDate,
        },
        'Last 90 Days': {
            startTime: startOfDay(subtractDays(startOfTodayDate, 89)),
            endTime: endOfTodayDate,
        },
        'Last 180 Days': {
            startTime: startOfDay(subtractDays(startOfTodayDate, 179)),
            endTime: endOfTodayDate,
        },
        'Last 12 Months': {
            startTime: startOfDay(subtractDays(startOfTodayDate, 364)),
            endTime: endOfTodayDate,
        },
        'Last 24 Months': {
            startTime: startOfDay(subtractDays(startOfTodayDate, 729)),
            endTime: endOfTodayDate,
        },
    };
}

// Find the key of a matching time range preset given a start and end time
export function getMatchingTimeRangePresetKey(timeRange: TimeRangeType | undefined) {
    const timeRangePresets = getTimeRangePresets();
    let matchingTimeRangePresetKey = 'Custom';

    // Loop through the time range presets
    if(timeRange !== undefined) {
        for(const [timeRangePresetKey, currentTimeRangePreset] of Object.entries(timeRangePresets)) {
            if(
                timeRange.startTime &&
                currentTimeRangePreset.startTime &&
                isSameDay(timeRange.startTime, currentTimeRangePreset.startTime) &&
                timeRange.endTime &&
                currentTimeRangePreset.endTime &&
                isSameDay(timeRange.endTime, currentTimeRangePreset.endTime)
            ) {
                matchingTimeRangePresetKey = timeRangePresetKey;
                break;
            }
        }
    }

    return matchingTimeRangePresetKey;
}
