// Dependencies - Nexus
import { TimeIntervalKind, type TimeIntervalKindType } from '@nexus/source/utilities/time/TimeInterval';
import {
    startOfMinute,
    startOfHour,
    startOfDay,
    startOfWeek,
    startOfMonth,
    startOfQuarter,
    startOfYear,
    endOfMinute,
    endOfHour,
    endOfDay,
    endOfWeek,
    endOfMonth,
    endOfQuarter,
    endOfYear,
    addMinutes,
    addHours,
    addDays,
    addWeeks,
    addMonths,
    addQuarters,
    addYears,
    getWeek,
    differenceInMinutes,
    differenceInHours,
    differenceInDays,
    differenceInWeeks,
    differenceInMonths,
    differenceInQuarters,
    differenceInYears,
} from '@nexus/source/utilities/time/TimeMath';

// Type - TimeSeriesRawDataPoint
export interface TimeSeriesRawDataPointInterface {
    timeIntervalValue: string | number;
    total: number;
}

// Type - TimeSeriesProcessedDataPoint
export interface TimeSeriesProcessedDataPointInterface {
    label: string;
    [key: string]: number | string;
}

// Function to sort specialized interval data in correct order
function sortSpecializedIntervalData(
    data: TimeSeriesRawDataPointInterface[],
    interval: TimeIntervalKindType,
): TimeSeriesRawDataPointInterface[] {
    const sorted = [...data];

    switch(interval) {
        case TimeIntervalKind.DayOfWeek: {
            // Sort by day of week: Sunday (0) through Saturday (6)
            const dayOrder = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
            sorted.sort(function (a, b) {
                const aIndex = dayOrder.indexOf(String(a.timeIntervalValue));
                const bIndex = dayOrder.indexOf(String(b.timeIntervalValue));
                return aIndex - bIndex;
            });
            break;
        }
        case TimeIntervalKind.MonthOfYear: {
            // Sort by month: January (1) through December (12)
            const monthOrder = [
                'January',
                'February',
                'March',
                'April',
                'May',
                'June',
                'July',
                'August',
                'September',
                'October',
                'November',
                'December',
            ];
            sorted.sort(function (a, b) {
                const aValue = String(a.timeIntervalValue);
                const bValue = String(b.timeIntervalValue);
                // Handle both numeric (1-12) and string (January-December) formats
                const aIndex = isNaN(Number(aValue)) ? monthOrder.indexOf(aValue) : Number(aValue) - 1;
                const bIndex = isNaN(Number(bValue)) ? monthOrder.indexOf(bValue) : Number(bValue) - 1;
                return aIndex - bIndex;
            });
            break;
        }
        case TimeIntervalKind.HourOfDay:
        case TimeIntervalKind.DayOfMonth:
        case TimeIntervalKind.WeekOfYear: {
            // Sort numerically
            sorted.sort(function (a, b) {
                return Number(a.timeIntervalValue) - Number(b.timeIntervalValue);
            });
            break;
        }
        case TimeIntervalKind.Minute:
        case TimeIntervalKind.Hour:
        case TimeIntervalKind.Day:
        case TimeIntervalKind.Week:
        case TimeIntervalKind.Month:
        case TimeIntervalKind.Quarter:
        case TimeIntervalKind.Year: {
            /*
             * A calendar interval already arrives in chronological order, so there is nothing
             * specialized to do. Named rather than left to a default, so adding a member to the
             * vocabulary makes this function say which half it belongs to.
             */
            break;
        }
    }

    return sorted;
}

// Function to fill missing interval values with zeroes
export function fillMissingTimeIntervalValuesWithZeroes(
    data: TimeSeriesRawDataPointInterface[],
    startDate: Date,
    endDate: Date,
    interval: TimeIntervalKindType,
): TimeSeriesRawDataPointInterface[] {
    // For specialized intervals (DayOfWeek, HourOfDay, etc.), the backend provides
    // all buckets, so just return the data sorted in the correct order
    const specializedIntervals: readonly TimeIntervalKindType[] = [
        TimeIntervalKind.DayOfWeek,
        TimeIntervalKind.HourOfDay,
        TimeIntervalKind.DayOfMonth,
        TimeIntervalKind.MonthOfYear,
        TimeIntervalKind.WeekOfYear,
    ];

    if(specializedIntervals.includes(interval)) {
        // Sort specialized interval data in correct order
        return sortSpecializedIntervalData(data, interval);
    }

    // Check if expected data points would exceed the maximum limit
    // This prevents browser freezing when trying to generate too many data points
    const expectedDataPoints = differenceInTimeIntervals(startDate, endDate, interval) + 1;
    if(exceedsMaximumDataPoints(expectedDataPoints)) {
        // Return empty array - the chart will show the error state
        return [];
    }

    if(!data || data.length === 0) {
        return generateEmptyDataPoints(startDate, endDate, interval);
    }

    // Create a map of existing data points
    const dataMap = new Map<string, number>();
    data.forEach(function (point) {
        dataMap.set(String(point.timeIntervalValue), point.total);
    });

    // Generate all expected intervals
    const filledData: TimeSeriesRawDataPointInterface[] = [];
    let currentDate = getTimeIntervalStart(startDate, interval);
    const endIntervalDate = getTimeIntervalEnd(endDate, interval);

    // Iterate over each interval and fill missing data points with zeroes
    while(currentDate <= endIntervalDate) {
        const intervalKey = formatTimeIntervalKey(currentDate, interval);
        filledData.push({
            timeIntervalValue: intervalKey,
            total: dataMap.get(intervalKey) || 0,
        });
        currentDate = addTimeInterval(currentDate, interval, 1);
    }

    return filledData;
}

// Function to generate empty data points for a date range
export function generateEmptyDataPoints(
    startDate: Date,
    endDate: Date,
    interval: TimeIntervalKindType,
): TimeSeriesRawDataPointInterface[] {
    const dataPoints: TimeSeriesRawDataPointInterface[] = [];
    let currentDate = getTimeIntervalStart(startDate, interval);
    const endIntervalDate = getTimeIntervalEnd(endDate, interval);

    while(currentDate <= endIntervalDate) {
        dataPoints.push({
            timeIntervalValue: formatTimeIntervalKey(currentDate, interval),
            total: 0,
        });
        currentDate = addTimeInterval(currentDate, interval, 1);
    }

    return dataPoints;
}

// Function to get the start of an interval
export function getTimeIntervalStart(date: Date, interval: TimeIntervalKindType): Date {
    switch(interval) {
        case TimeIntervalKind.Minute:
            return startOfMinute(date);
        case TimeIntervalKind.Hour:
            return startOfHour(date);
        case TimeIntervalKind.Day:
            return startOfDay(date);
        case TimeIntervalKind.Week:
            return startOfWeek(date);
        case TimeIntervalKind.Month:
            return startOfMonth(date);
        case TimeIntervalKind.Quarter:
            return startOfQuarter(date);
        case TimeIntervalKind.Year:
            return startOfYear(date);
        // Specialized intervals use hour as base unit
        case TimeIntervalKind.HourOfDay:
            return startOfHour(date);
        case TimeIntervalKind.DayOfWeek:
            return startOfDay(date);
        case TimeIntervalKind.DayOfMonth:
            return startOfDay(date);
        case TimeIntervalKind.MonthOfYear:
            return startOfMonth(date);
        case TimeIntervalKind.WeekOfYear:
            return startOfWeek(date);
        default:
            return startOfDay(date);
    }
}

// Function to get the end of an interval
export function getTimeIntervalEnd(date: Date, interval: TimeIntervalKindType): Date {
    switch(interval) {
        case TimeIntervalKind.Minute:
            return endOfMinute(date);
        case TimeIntervalKind.Hour:
            return endOfHour(date);
        case TimeIntervalKind.Day:
            return endOfDay(date);
        case TimeIntervalKind.Week:
            return endOfWeek(date);
        case TimeIntervalKind.Month:
            return endOfMonth(date);
        case TimeIntervalKind.Quarter:
            return endOfQuarter(date);
        case TimeIntervalKind.Year:
            return endOfYear(date);
        // Specialized intervals use hour/day/month/week/year as base unit
        case TimeIntervalKind.HourOfDay:
            return endOfHour(date);
        case TimeIntervalKind.DayOfWeek:
            return endOfDay(date);
        case TimeIntervalKind.DayOfMonth:
            return endOfDay(date);
        case TimeIntervalKind.MonthOfYear:
            return endOfMonth(date);
        case TimeIntervalKind.WeekOfYear:
            return endOfWeek(date);
        default:
            return endOfDay(date);
    }
}

// Function to add intervals to a date
export function addTimeInterval(date: Date, interval: TimeIntervalKindType, count: number): Date {
    switch(interval) {
        case TimeIntervalKind.Minute:
            return addMinutes(date, count);
        case TimeIntervalKind.Hour:
            return addHours(date, count);
        case TimeIntervalKind.Day:
            return addDays(date, count);
        case TimeIntervalKind.Week:
            return addWeeks(date, count);
        case TimeIntervalKind.Month:
            return addMonths(date, count);
        case TimeIntervalKind.Quarter:
            return addQuarters(date, count);
        case TimeIntervalKind.Year:
            return addYears(date, count);
        // Specialized intervals increment by their base unit
        case TimeIntervalKind.HourOfDay:
            return addHours(date, count);
        case TimeIntervalKind.DayOfWeek:
            return addDays(date, count);
        case TimeIntervalKind.DayOfMonth:
            return addDays(date, count);
        case TimeIntervalKind.MonthOfYear:
            return addMonths(date, count);
        case TimeIntervalKind.WeekOfYear:
            return addWeeks(date, count);
        default:
            return addDays(date, count);
    }
}

// Function to calculate difference between dates in intervals
export function differenceInTimeIntervals(startDate: Date, endDate: Date, interval: TimeIntervalKindType): number {
    switch(interval) {
        case TimeIntervalKind.Minute:
            return differenceInMinutes(endDate, startDate);
        case TimeIntervalKind.Hour:
            return differenceInHours(endDate, startDate);
        case TimeIntervalKind.Day:
            return differenceInDays(endDate, startDate);
        case TimeIntervalKind.Week:
            return differenceInWeeks(endDate, startDate);
        case TimeIntervalKind.Month:
            return differenceInMonths(endDate, startDate);
        case TimeIntervalKind.Quarter:
            return differenceInQuarters(endDate, startDate);
        case TimeIntervalKind.Year:
            return differenceInYears(endDate, startDate);
        // Specialized intervals return fixed differences (caller adds 1 for total count)
        case TimeIntervalKind.HourOfDay:
            return 23; // Hours 0-23 = 23 intervals between them
        case TimeIntervalKind.DayOfWeek:
            return 6; // Days 0-6 = 6 intervals between them
        case TimeIntervalKind.DayOfMonth:
            return 30; // Days 1-31 = 30 intervals between them
        case TimeIntervalKind.MonthOfYear:
            return 11; // Months 1-12 = 11 intervals between them
        case TimeIntervalKind.WeekOfYear:
            return 51; // Weeks 1-52 = 51 intervals between them
        default:
            return differenceInDays(endDate, startDate);
    }
}

// Function to format interval key for consistent data mapping
export function formatTimeIntervalKey(date: Date, interval: TimeIntervalKindType): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hour = String(date.getHours()).padStart(2, '0');
    const minute = String(date.getMinutes()).padStart(2, '0');

    switch(interval) {
        case TimeIntervalKind.Minute:
            return `${year}-${month}-${day}T${hour}:${minute}:00`;
        case TimeIntervalKind.Hour:
            return `${year}-${month}-${day}T${hour}:00:00`;
        case TimeIntervalKind.Day:
            return `${year}-${month}-${day}`;
        case TimeIntervalKind.Week: {
            const weekNumber = getWeek(date);
            return `${year}-W${String(weekNumber).padStart(2, '0')}`;
        }
        case TimeIntervalKind.Month:
            return `${year}-${month}`;
        case TimeIntervalKind.Quarter: {
            const quarter = Math.floor(date.getMonth() / 3) + 1;
            return `${year}-Q${quarter}`;
        }
        case TimeIntervalKind.Year:
            return String(year);
        // Specialized intervals return just the component value
        case TimeIntervalKind.HourOfDay:
            return String(date.getHours());
        case TimeIntervalKind.DayOfWeek: {
            // Return full day name to match backend format
            const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
            return dayNames[date.getDay()]!;
        }
        case TimeIntervalKind.DayOfMonth:
            return String(date.getDate());
        case TimeIntervalKind.MonthOfYear:
            return String(date.getMonth() + 1); // 1 = January, 12 = December
        case TimeIntervalKind.WeekOfYear: {
            const weekNumber = getWeek(date);
            return String(weekNumber);
        }
        default:
            return `${year}-${month}-${day}`;
    }
}

// Function to convert raw data to processed format for chart consumption
export function processTimeSeriesData(
    rawData: TimeSeriesRawDataPointInterface[],
    dataKey: string,
): TimeSeriesProcessedDataPointInterface[] {
    return rawData.map((point) => ({
        label: String(point.timeIntervalValue),
        [dataKey]: point.total,
    }));
}

// Function to merge multiple data series into a single dataset
export function mergeTimeSeriesData(
    dataSeries: Array<{ key: string; data: TimeSeriesRawDataPointInterface[] }>,
): TimeSeriesProcessedDataPointInterface[] {
    // Create a map to store merged data
    const mergedMap = new Map<string, TimeSeriesProcessedDataPointInterface>();

    // Track insertion order for labels (important for specialized intervals)
    const labelOrder: string[] = [];

    // Process each data series
    dataSeries.forEach(function ({ key, data }) {
        data.forEach(function (point) {
            const label = String(point.timeIntervalValue);
            const existing = mergedMap.get(label) || { label };
            existing[key] = point.total;
            mergedMap.set(label, existing);

            // Track insertion order (only add if not already tracked)
            if(!labelOrder.includes(label)) {
                labelOrder.push(label);
            }
        });
    });

    // Return data in insertion order (preserves sorting from fillMissingTimeIntervalValuesWithZeroes)
    return labelOrder.map(function (label) {
        return mergedMap.get(label)!;
    });
}

// Calculate optimal interval based on date range
export function calculateOptimalInterval(
    startDate: Date,
    endDate: Date,
    MaximumDataPoints = 999,
): TimeIntervalKindType {
    const minutes = differenceInMinutes(endDate, startDate);
    const hours = differenceInHours(endDate, startDate);
    const days = differenceInDays(endDate, startDate);
    const months = differenceInMonths(endDate, startDate);
    const years = differenceInYears(endDate, startDate);

    // Choose the finest interval that stays within the data point limit
    if(minutes <= MaximumDataPoints && minutes <= 360) {
        return TimeIntervalKind.Minute;
    }
    if(hours <= MaximumDataPoints && hours <= 72) {
        return TimeIntervalKind.Hour;
    }
    if(days <= MaximumDataPoints && days <= 90) {
        return TimeIntervalKind.Day;
    }
    if(months <= MaximumDataPoints && months <= 36) {
        return TimeIntervalKind.Month;
    }
    if(years <= MaximumDataPoints && years <= 10) {
        return TimeIntervalKind.Year;
    }

    // Default to month for larger ranges
    return TimeIntervalKind.Month;
}

// Get the topmost non-zero bar in a stacked chart
export function getTopBarDataKey<T extends Record<string, number | string>>(
    dataPoint: T,
    dataKeys: string[],
): string | null {
    // Iterate dataKeys in reverse (they're rendered bottom-to-top in stacked charts)
    for(let keyIndex = dataKeys.length - 1; keyIndex >= 0; keyIndex--) {
        const dataKey = dataKeys[keyIndex];
        if(!dataKey) continue;

        const value = dataPoint[dataKey];
        if(typeof value === 'number' && value > 0) {
            return dataKey;
        }
    }
    return null;
}

/*
 * Convert an interval value string back to a `Date`. Returns `Invalid Date`
 * (a `Date` whose `getTime()` is `NaN`) when the format doesn't match the
 * expected shape for the given interval — callers detect that with
 * `isNaN(date.getTime())` and decide how to handle it (skip, show an error,
 * etc.). This shape lets us stay defensive without throwing inside the
 * component tree when a stale URL state hands us a label from a different
 * interval (e.g. `"2026-04"` for what's now a Day interval).
 */
export function convertIntervalValueToDate(timeIntervalValue: string, timeIntervalType: TimeIntervalKindType): Date {
    switch(timeIntervalType) {
        case TimeIntervalKind.Year: {
            const yearMatch = timeIntervalValue.match(/^(\d{4})$/);
            if(!yearMatch) return new Date(NaN);
            return new Date(parseInt(yearMatch[1]!, 10), 0, 1);
        }
        case TimeIntervalKind.Quarter: {
            const quarterMatch = timeIntervalValue.match(/^(\d{4})-Q(\d)$/);
            if(!quarterMatch) return new Date(NaN);
            return new Date(parseInt(quarterMatch[1]!, 10), (parseInt(quarterMatch[2]!, 10) - 1) * 3, 1);
        }
        case TimeIntervalKind.Month: {
            const monthMatch = timeIntervalValue.match(/^(\d{4})-(\d{2})$/);
            if(!monthMatch) return new Date(NaN);
            return new Date(parseInt(monthMatch[1]!, 10), parseInt(monthMatch[2]!, 10) - 1, 1);
        }
        case TimeIntervalKind.Day: {
            const dayMatch = timeIntervalValue.match(/^(\d{4})-(\d{2})-(\d{2})$/);
            if(!dayMatch) return new Date(NaN);
            return new Date(parseInt(dayMatch[1]!, 10), parseInt(dayMatch[2]!, 10) - 1, parseInt(dayMatch[3]!, 10));
        }
        case TimeIntervalKind.Week: {
            // Week interval values are formatted as `YYYY-WWW` (e.g., `2025-W40`)
            const weekMatch = timeIntervalValue.match(/^(\d{4})-W(\d{2})$/);
            if(weekMatch) {
                const year = parseInt(weekMatch[1]!, 10);
                const week = parseInt(weekMatch[2]!, 10);
                const firstDayOfYear = new Date(year, 0, 1);
                const daysToAdd = (week - 1) * 7;
                const weekStart = new Date(firstDayOfYear);
                weekStart.setDate(firstDayOfYear.getDate() + daysToAdd);
                return weekStart;
            }
            return new Date(timeIntervalValue);
        }
        case TimeIntervalKind.Hour:
        case TimeIntervalKind.Minute:
            // Formatted as `YYYY-MM-DDTHH:MM:00` in local time — Date constructor parses correctly
            return new Date(timeIntervalValue);
        case TimeIntervalKind.MonthOfYear:
            return new Date(0, parseInt(timeIntervalValue, 10) - 1, 1);
        case TimeIntervalKind.DayOfMonth:
            return new Date(0, 0, parseInt(timeIntervalValue, 10));
        case TimeIntervalKind.DayOfWeek:
            return new Date(0, 0, parseInt(timeIntervalValue, 10));
        case TimeIntervalKind.HourOfDay:
            return new Date(0, 0, 0, parseInt(timeIntervalValue, 10));
        case TimeIntervalKind.WeekOfYear:
            /*
             * A week number, 1 through 52, like its `DayOfMonth` and `HourOfDay` neighbours. It
             * was the one specialized interval this switch never named, so it reached the default
             * and threw rather than converting.
             */
            return new Date(0, 0, (parseInt(timeIntervalValue, 10) - 1) * 7 + 1);
        default:
            throw new Error('Invalid interval type: ' + timeIntervalValue);
    }
}

// Calculate the start and end date for a given time interval value
export function calculateTimeIntervalValueStartAndEndDate(
    timeIntervalValue: string,
    timeInterval: TimeIntervalKindType,
) {
    const timeIntervalValueDate = convertIntervalValueToDate(timeIntervalValue, timeInterval);

    if(isNaN(timeIntervalValueDate.getTime())) {
        throw new Error(`Invalid time interval value: ${timeIntervalValue} for interval type: ${timeInterval}`);
    }

    switch(timeInterval) {
        case TimeIntervalKind.Minute:
            return { startDate: startOfMinute(timeIntervalValueDate), endDate: endOfMinute(timeIntervalValueDate) };
        case TimeIntervalKind.Hour:
            return { startDate: startOfHour(timeIntervalValueDate), endDate: endOfHour(timeIntervalValueDate) };
        case TimeIntervalKind.Day:
            return { startDate: startOfDay(timeIntervalValueDate), endDate: endOfDay(timeIntervalValueDate) };
        case TimeIntervalKind.Week:
            return { startDate: startOfWeek(timeIntervalValueDate), endDate: endOfWeek(timeIntervalValueDate) };
        case TimeIntervalKind.Month:
            return { startDate: startOfMonth(timeIntervalValueDate), endDate: endOfMonth(timeIntervalValueDate) };
        case TimeIntervalKind.Quarter:
            return { startDate: startOfQuarter(timeIntervalValueDate), endDate: endOfQuarter(timeIntervalValueDate) };
        case TimeIntervalKind.Year:
            return { startDate: startOfYear(timeIntervalValueDate), endDate: endOfYear(timeIntervalValueDate) };
        case TimeIntervalKind.HourOfDay:
        case TimeIntervalKind.DayOfWeek:
        case TimeIntervalKind.DayOfMonth:
        case TimeIntervalKind.WeekOfYear:
        case TimeIntervalKind.MonthOfYear:
            /*
             * A specialized interval names a position in a cycle rather than a moment, so "week 42"
             * or "Tuesday" has no single start and end date to return. These reached the default
             * and threw the same way an unknown member did, which said the caller passed something
             * invalid rather than something this function cannot answer.
             */
            throw new Error(`A specialized interval has no start and end date: ${timeInterval}.`);
        default:
            throw new Error('Invalid time interval for start and end date calculation.');
    }
}

// Maximum number of data points allowed in a time series chart
export const MaximumDataPoints = 370;

// Function to check if data points exceed maximum allowed
export function exceedsMaximumDataPoints(dataPointCount: number, maximum?: number): boolean {
    const limit = maximum ?? MaximumDataPoints;
    return dataPointCount > limit;
}
