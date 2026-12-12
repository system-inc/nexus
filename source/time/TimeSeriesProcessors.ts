/*
 * The buckets a time series chart draws: the start and end of each interval, the key each bucket is labelled with, and
 * the moment a key names, with the buckets a range lacks filled with zeroes.
 *
 * Each function buckets on the calendar of the zone in effect, TimeZone.current() (time/TimeZone.ts), the reader's,
 * unless its options name one, `{ timeZone: 'UTC' }` or any IANA name, so a day's bucket is the reader's day wherever
 * the chart is drawn, and a key turns back into the moment it was made from in the same zone.
 *
 * A week is an ISO week, Monday through Sunday, keyed by its ISO week-numbering year as the backend keys it
 * (`DATE_FORMAT(..., '%x-W%v')`), so the days at a year's edge share their week's key: Monday December 29 2025 is
 * `2026-W01`. The cyclic intervals (HourOfDay, DayOfWeek, DayOfMonth, WeekOfYear, MonthOfYear) key a place in a cycle,
 * every Tuesday or every 3 PM of the range, so their keys name no moment and a chart places them by their order.
 */

// Dependencies - Nexus
import { getDateTimeFormatter } from '@nexus/source/time/FormatTime';
import { localizedDayNames, localizedMonthNames } from '@nexus/source/time/TimeConversion';
import { TimeIntervalKind, type TimeIntervalKindType } from '@nexus/source/time/TimeInterval';
import type { TimeMathOptionsInterface, TimeMathWeekOptionsInterface } from '@nexus/source/time/TimeMath';
import {
    addDays,
    addHours,
    addMinutes,
    addMonths,
    addQuarters,
    addWeeks,
    addYears,
    differenceInDays,
    differenceInHours,
    differenceInMinutes,
    differenceInMonths,
    differenceInQuarters,
    differenceInWeeks,
    differenceInYears,
    endOfDay,
    endOfHour,
    endOfMinute,
    endOfMonth,
    endOfQuarter,
    endOfWeek,
    endOfYear,
    getWeek,
    getWeekYear,
    startOfDay,
    startOfHour,
    startOfMinute,
    startOfMonth,
    startOfQuarter,
    startOfWeek,
    startOfYear,
} from '@nexus/source/time/TimeMath';
import { TimeZone, type TimeZoneCalendarDateInterface } from '@nexus/source/time/TimeZone';

// The zone options name, or the zone in effect.
function zoneOf(options: TimeMathOptionsInterface | undefined): string {
    return options?.timeZone ?? TimeZone.current();
}

// The first moment of a day on timeZone's calendar, a month numbered from 1, with an hour and minute when given.
function momentOnWallClock(timeZone: string, year: number, month: number, day: number, hours = 0, minutes = 0): Date {
    return TimeZone.momentFromWallClock({ year, month, day, hours, minutes, seconds: 0, milliseconds: 0 }, timeZone);
}

// A week's buckets on the zone options name, as ISO weeks starting on Monday, the weeks getWeek numbers.
function isoWeekOptions(options: TimeMathOptionsInterface | undefined): TimeMathWeekOptionsInterface {
    return { ...options, weekStartsOn: 1 };
}

/*
 * The Monday starting ISO week `week` of ISO year `year` as a calendar date, or undefined when that year has no such
 * week. Week 1 is the week holding January 4, and a week belongs to the year holding its Thursday, so a week number
 * past the year's last week, 53 in a year of 52, lands on a Thursday in the next year and names no week of this one.
 */
function mondayOfIsoWeek(year: number, week: number): TimeZoneCalendarDateInterface | undefined {
    // setUTCFullYear takes the year as it is, where Date.UTC would read a year below 100 as one in the 1900s.
    const monday = new Date(0);
    monday.setUTCFullYear(year, 0, 4);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7) + (week - 1) * 7);

    const thursday = new Date(monday.getTime());
    thursday.setUTCDate(thursday.getUTCDate() + 3);
    if(thursday.getUTCFullYear() !== year) return undefined;

    return { year: monday.getUTCFullYear(), month: monday.getUTCMonth() + 1, day: monday.getUTCDate() };
}

// text read as Date reads it, or undefined when Date reads no moment from it.
function momentFromDateText(text: string): Date | undefined {
    const moment = new Date(text);
    return Number.isNaN(moment.getTime()) ? undefined : moment;
}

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
            // Sunday through Saturday. English, because these values arrive from the backend
            const dayOrder = localizedDayNames();
            sorted.sort(function(left, right) {
                const aIndex = dayOrder.indexOf(String(left.timeIntervalValue));
                const bIndex = dayOrder.indexOf(String(right.timeIntervalValue));
                return aIndex - bIndex;
            });
            break;
        }
        case TimeIntervalKind.MonthOfYear: {
            // January through December, English for the same reason as the days above
            const monthOrder = localizedMonthNames();
            sorted.sort(function(left, right) {
                const aValue = String(left.timeIntervalValue);
                const bValue = String(right.timeIntervalValue);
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
            sorted.sort(function(left, right) {
                return Number(left.timeIntervalValue) - Number(right.timeIntervalValue);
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

// The start of the interval date falls in, on the zone's calendar.
export function getTimeIntervalStart(
    date: Date,
    interval: TimeIntervalKindType,
    options?: TimeMathOptionsInterface,
): Date {
    switch(interval) {
        case TimeIntervalKind.Minute:
            return startOfMinute(date, options);
        case TimeIntervalKind.Hour:
            return startOfHour(date, options);
        case TimeIntervalKind.Day:
            return startOfDay(date, options);
        case TimeIntervalKind.Week:
            return startOfWeek(date, isoWeekOptions(options));
        case TimeIntervalKind.Month:
            return startOfMonth(date, options);
        case TimeIntervalKind.Quarter:
            return startOfQuarter(date, options);
        case TimeIntervalKind.Year:
            return startOfYear(date, options);
        // Specialized intervals use hour as base unit
        case TimeIntervalKind.HourOfDay:
            return startOfHour(date, options);
        case TimeIntervalKind.DayOfWeek:
            return startOfDay(date, options);
        case TimeIntervalKind.DayOfMonth:
            return startOfDay(date, options);
        case TimeIntervalKind.MonthOfYear:
            return startOfMonth(date, options);
        case TimeIntervalKind.WeekOfYear:
            return startOfWeek(date, isoWeekOptions(options));
        default:
            return startOfDay(date, options);
    }
}

// The end of the interval date falls in, on the zone's calendar.
export function getTimeIntervalEnd(
    date: Date,
    interval: TimeIntervalKindType,
    options?: TimeMathOptionsInterface,
): Date {
    switch(interval) {
        case TimeIntervalKind.Minute:
            return endOfMinute(date, options);
        case TimeIntervalKind.Hour:
            return endOfHour(date, options);
        case TimeIntervalKind.Day:
            return endOfDay(date, options);
        case TimeIntervalKind.Week:
            return endOfWeek(date, isoWeekOptions(options));
        case TimeIntervalKind.Month:
            return endOfMonth(date, options);
        case TimeIntervalKind.Quarter:
            return endOfQuarter(date, options);
        case TimeIntervalKind.Year:
            return endOfYear(date, options);
        // Specialized intervals use hour/day/month/week/year as base unit
        case TimeIntervalKind.HourOfDay:
            return endOfHour(date, options);
        case TimeIntervalKind.DayOfWeek:
            return endOfDay(date, options);
        case TimeIntervalKind.DayOfMonth:
            return endOfDay(date, options);
        case TimeIntervalKind.MonthOfYear:
            return endOfMonth(date, options);
        case TimeIntervalKind.WeekOfYear:
            return endOfWeek(date, isoWeekOptions(options));
        default:
            return endOfDay(date, options);
    }
}

// Moves date count intervals on, on the zone's calendar; minutes and hours are as long in every zone.
export function addTimeInterval(
    date: Date,
    interval: TimeIntervalKindType,
    count: number,
    options?: TimeMathOptionsInterface,
): Date {
    switch(interval) {
        case TimeIntervalKind.Minute:
            return addMinutes(date, count);
        case TimeIntervalKind.Hour:
            return addHours(date, count);
        case TimeIntervalKind.Day:
            return addDays(date, count, options);
        case TimeIntervalKind.Week:
            return addWeeks(date, count, options);
        case TimeIntervalKind.Month:
            return addMonths(date, count, options);
        case TimeIntervalKind.Quarter:
            return addQuarters(date, count, options);
        case TimeIntervalKind.Year:
            return addYears(date, count, options);
        // Specialized intervals increment by their base unit
        case TimeIntervalKind.HourOfDay:
            return addHours(date, count);
        case TimeIntervalKind.DayOfWeek:
            return addDays(date, count, options);
        case TimeIntervalKind.DayOfMonth:
            return addDays(date, count, options);
        case TimeIntervalKind.MonthOfYear:
            return addMonths(date, count, options);
        case TimeIntervalKind.WeekOfYear:
            return addWeeks(date, count, options);
        default:
            return addDays(date, count, options);
    }
}

// How many intervals from startDate to endDate, counted on the zone's calendar.
export function differenceInTimeIntervals(
    startDate: Date,
    endDate: Date,
    interval: TimeIntervalKindType,
    options?: TimeMathOptionsInterface,
): number {
    switch(interval) {
        case TimeIntervalKind.Minute:
            return differenceInMinutes(endDate, startDate);
        case TimeIntervalKind.Hour:
            return differenceInHours(endDate, startDate);
        case TimeIntervalKind.Day:
            return differenceInDays(endDate, startDate, options);
        case TimeIntervalKind.Week:
            return differenceInWeeks(endDate, startDate, options);
        case TimeIntervalKind.Month:
            return differenceInMonths(endDate, startDate, options);
        case TimeIntervalKind.Quarter:
            return differenceInQuarters(endDate, startDate, options);
        case TimeIntervalKind.Year:
            return differenceInYears(endDate, startDate, options);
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
            return differenceInDays(endDate, startDate, options);
    }
}

// The key of the bucket date falls in, read from its wall clock in the zone, so every point keys alike.
export function formatTimeIntervalKey(
    date: Date,
    interval: TimeIntervalKindType,
    options?: TimeMathOptionsInterface,
): string {
    const timeZone = zoneOf(options);
    const wall = TimeZone.wallClock(date, timeZone);
    const month = String(wall.month).padStart(2, '0');
    const day = String(wall.day).padStart(2, '0');
    const hour = String(wall.hours).padStart(2, '0');
    const minute = String(wall.minutes).padStart(2, '0');

    switch(interval) {
        case TimeIntervalKind.Minute:
            return `${wall.year}-${month}-${day}T${hour}:${minute}:00`;
        case TimeIntervalKind.Hour:
            return `${wall.year}-${month}-${day}T${hour}:00:00`;
        case TimeIntervalKind.Day:
            return `${wall.year}-${month}-${day}`;
        case TimeIntervalKind.Week: {
            // The ISO week-numbering year, not the wall year, which differs for the days at a year's edge
            const weekNumber = getWeek(date, { timeZone });
            return `${getWeekYear(date, { timeZone })}-W${String(weekNumber).padStart(2, '0')}`;
        }
        case TimeIntervalKind.Month:
            return `${wall.year}-${month}`;
        case TimeIntervalKind.Quarter: {
            const quarter = Math.floor((wall.month - 1) / 3) + 1;
            return `${wall.year}-Q${quarter}`;
        }
        case TimeIntervalKind.Year:
            return String(wall.year);
        // Specialized intervals return just the component value
        case TimeIntervalKind.HourOfDay:
            return String(wall.hours);
        case TimeIntervalKind.DayOfWeek:
            // The weekday's full English name, as the backend keys it
            return getDateTimeFormatter('en', { weekday: 'long', timeZone }).format(date);
        case TimeIntervalKind.DayOfMonth:
            return String(wall.day);
        case TimeIntervalKind.MonthOfYear:
            return String(wall.month); // 1 = January, 12 = December
        case TimeIntervalKind.WeekOfYear: {
            const weekNumber = getWeek(date, { timeZone });
            return String(weekNumber);
        }
        default:
            return `${wall.year}-${month}-${day}`;
    }
}

// An empty bucket for every interval from startDate's to endDate's, on the zone's calendar.
export function generateEmptyDataPoints(
    startDate: Date,
    endDate: Date,
    interval: TimeIntervalKindType,
    options?: TimeMathOptionsInterface,
): TimeSeriesRawDataPointInterface[] {
    // The zone is read once, so every bucket of the range is on one calendar.
    const zoneOptions = { timeZone: zoneOf(options) };
    const dataPoints: TimeSeriesRawDataPointInterface[] = [];
    let currentDate = getTimeIntervalStart(startDate, interval, zoneOptions);
    const endIntervalDate = getTimeIntervalEnd(endDate, interval, zoneOptions);

    while(currentDate <= endIntervalDate) {
        dataPoints.push({
            timeIntervalValue: formatTimeIntervalKey(currentDate, interval, zoneOptions),
            total: 0,
        });
        currentDate = addTimeInterval(currentDate, interval, 1, zoneOptions);
    }

    return dataPoints;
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
    dataSeries: { key: string; data: TimeSeriesRawDataPointInterface[] }[],
): TimeSeriesProcessedDataPointInterface[] {
    // Create a map to store merged data
    const mergedMap = new Map<string, TimeSeriesProcessedDataPointInterface>();

    // Process each data series
    dataSeries.forEach(function({ key, data }) {
        data.forEach(function(point) {
            const label = String(point.timeIntervalValue);
            const existing = mergedMap.get(label) ?? { label };
            existing[key] = point.total;
            mergedMap.set(label, existing);
        });
    });

    /*
     * Return data in insertion order, which preserves the sorting from
     * `fillMissingTimeIntervalValuesWithZeroes`. A Map iterates in insertion order and re-setting
     * an existing key does not move it, so the map itself is the order.
     */
    return [...mergedMap.values()];
}

// The finest interval a range from startDate to endDate draws in, its days, months and years counted on the zone's
// calendar.
export function calculateOptimalInterval(
    startDate: Date,
    endDate: Date,
    maximumDataPoints = 999,
    options?: TimeMathOptionsInterface,
): TimeIntervalKindType {
    const minutes = differenceInMinutes(endDate, startDate);
    const hours = differenceInHours(endDate, startDate);
    const days = differenceInDays(endDate, startDate, options);
    const months = differenceInMonths(endDate, startDate, options);
    const years = differenceInYears(endDate, startDate, options);

    // Choose the finest interval that stays within the data point limit
    if(minutes <= maximumDataPoints && minutes <= 360) {
        return TimeIntervalKind.Minute;
    }
    if(hours <= maximumDataPoints && hours <= 72) {
        return TimeIntervalKind.Hour;
    }
    if(days <= maximumDataPoints && days <= 90) {
        return TimeIntervalKind.Day;
    }
    if(months <= maximumDataPoints && months <= 36) {
        return TimeIntervalKind.Month;
    }
    if(years <= maximumDataPoints && years <= 10) {
        return TimeIntervalKind.Year;
    }

    // Default to month for larger ranges
    return TimeIntervalKind.Month;
}

// Get the topmost non-zero bar in a stacked chart
export function getTopBarDataKey(dataPoint: Record<string, number | string>, dataKeys: string[]): string | null {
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
 * The moment an interval's key names, the first moment of its bucket, or undefined when it names none. A key of a
 * cyclic interval (HourOfDay, DayOfWeek, DayOfMonth, WeekOfYear, MonthOfYear) names a place in a cycle rather than a
 * moment, so it answers undefined, and so does a key not in the shape its interval writes, as a stale URL hands over
 * when it pairs a label with a different interval (`"2026-04"` for what is now a Day interval). Answering undefined
 * rather than throwing keeps a chart from failing inside the component tree, and the type makes each caller decide.
 *
 * A key names a wall-clock time in the zone, so it converts back to the moment that zone's clocks show it, the zone in
 * effect unless options name one, the zone formatTimeIntervalKey made it in.
 */
export function convertIntervalValueToDate(
    timeIntervalValue: string,
    timeIntervalType: TimeIntervalKindType,
    options?: TimeMathOptionsInterface,
): Date | undefined {
    const timeZone = zoneOf(options);
    switch(timeIntervalType) {
        case TimeIntervalKind.Year: {
            const [, yearText] = /^(\d{4})$/.exec(timeIntervalValue) ?? [];
            if(yearText === undefined) return undefined;
            return momentOnWallClock(timeZone, parseInt(yearText, 10), 1, 1);
        }
        case TimeIntervalKind.Quarter: {
            const [, yearText, quarterText] = /^(\d{4})-Q(\d)$/.exec(timeIntervalValue) ?? [];
            if(yearText === undefined || quarterText === undefined) return undefined;
            return momentOnWallClock(timeZone, parseInt(yearText, 10), (parseInt(quarterText, 10) - 1) * 3 + 1, 1);
        }
        case TimeIntervalKind.Month: {
            const [, yearText, monthText] = /^(\d{4})-(\d{2})$/.exec(timeIntervalValue) ?? [];
            if(yearText === undefined || monthText === undefined) return undefined;
            return momentOnWallClock(timeZone, parseInt(yearText, 10), parseInt(monthText, 10), 1);
        }
        case TimeIntervalKind.Day: {
            const [, yearText, monthText, dayText] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(timeIntervalValue) ?? [];
            if(yearText === undefined || monthText === undefined || dayText === undefined) return undefined;
            return momentOnWallClock(timeZone, parseInt(yearText, 10), parseInt(monthText, 10), parseInt(dayText, 10));
        }
        case TimeIntervalKind.Week: {
            // Formatted as `YYYY-Www`, the ISO week-numbering year and week (`2026-W01`), read back as that week's Monday
            const [, yearText, weekText] = /^(\d{4})-W(\d{2})$/.exec(timeIntervalValue) ?? [];
            if(yearText === undefined || weekText === undefined) return undefined;
            const monday = mondayOfIsoWeek(parseInt(yearText, 10), parseInt(weekText, 10));
            if(monday === undefined) return undefined;
            return momentOnWallClock(timeZone, monday.year, monday.month, monday.day);
        }
        case TimeIntervalKind.Hour:
        case TimeIntervalKind.Minute: {
            /*
             * Formatted as `YYYY-MM-DDTHH:MM:00` on the zone's wall clock; anything else is read as Date reads it, as
             * the backend's `UTC` keys end in `.000Z`
             */
            const [, yearText, monthText, dayText, hourText, minuteText] =
                /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):00$/.exec(timeIntervalValue) ?? [];
            if(
                yearText === undefined ||
                monthText === undefined ||
                dayText === undefined ||
                hourText === undefined ||
                minuteText === undefined
            ) {
                return momentFromDateText(timeIntervalValue);
            }
            return momentOnWallClock(
                timeZone,
                parseInt(yearText, 10),
                parseInt(monthText, 10),
                parseInt(dayText, 10),
                parseInt(hourText, 10),
                parseInt(minuteText, 10),
            );
        }
        /*
         * A place in a cycle, which every Tuesday or every week 42 of the range shares, so there is no one moment to
         * answer. A chart places these keys by their order, which fillMissingTimeIntervalValuesWithZeroes sorts.
         */
        case TimeIntervalKind.MonthOfYear:
        case TimeIntervalKind.DayOfMonth:
        case TimeIntervalKind.DayOfWeek:
        case TimeIntervalKind.HourOfDay:
        case TimeIntervalKind.WeekOfYear:
            return undefined;
        default:
            throw new Error(`Invalid interval type: ${timeIntervalValue}`);
    }
}

// The first and last moments of the interval a key names, on the zone's calendar, or undefined when the key names no
// moment, as convertIntervalValueToDate says: a cyclic interval's key, or one not in its interval's shape.
export function calculateTimeIntervalValueStartAndEndDate(
    timeIntervalValue: string,
    timeInterval: TimeIntervalKindType,
    options?: TimeMathOptionsInterface,
): { startDate: Date; endDate: Date } | undefined {
    // The zone is read once, so the key, its start and its end are on one calendar.
    const zoneOptions = { timeZone: zoneOf(options) };
    const timeIntervalValueDate = convertIntervalValueToDate(timeIntervalValue, timeInterval, zoneOptions);
    if(timeIntervalValueDate === undefined) return undefined;

    switch(timeInterval) {
        case TimeIntervalKind.Minute:
            return {
                startDate: startOfMinute(timeIntervalValueDate, zoneOptions),
                endDate: endOfMinute(timeIntervalValueDate, zoneOptions),
            };
        case TimeIntervalKind.Hour:
            return {
                startDate: startOfHour(timeIntervalValueDate, zoneOptions),
                endDate: endOfHour(timeIntervalValueDate, zoneOptions),
            };
        case TimeIntervalKind.Day:
            return {
                startDate: startOfDay(timeIntervalValueDate, zoneOptions),
                endDate: endOfDay(timeIntervalValueDate, zoneOptions),
            };
        case TimeIntervalKind.Week:
            return {
                startDate: startOfWeek(timeIntervalValueDate, isoWeekOptions(zoneOptions)),
                endDate: endOfWeek(timeIntervalValueDate, isoWeekOptions(zoneOptions)),
            };
        case TimeIntervalKind.Month:
            return {
                startDate: startOfMonth(timeIntervalValueDate, zoneOptions),
                endDate: endOfMonth(timeIntervalValueDate, zoneOptions),
            };
        case TimeIntervalKind.Quarter:
            return {
                startDate: startOfQuarter(timeIntervalValueDate, zoneOptions),
                endDate: endOfQuarter(timeIntervalValueDate, zoneOptions),
            };
        case TimeIntervalKind.Year:
            return {
                startDate: startOfYear(timeIntervalValueDate, zoneOptions),
                endDate: endOfYear(timeIntervalValueDate, zoneOptions),
            };
        case TimeIntervalKind.HourOfDay:
        case TimeIntervalKind.DayOfWeek:
        case TimeIntervalKind.DayOfMonth:
        case TimeIntervalKind.WeekOfYear:
        case TimeIntervalKind.MonthOfYear:
            /*
             * A cyclic interval's key names a place in a cycle, so "week 42" or "Tuesday" has no one start and end.
             * convertIntervalValueToDate already answered undefined for it above; named here so the switch says so.
             */
            return undefined;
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

// Every bucket from startDate's interval to endDate's on the zone's calendar, each with data's total or zero.
export function fillMissingTimeIntervalValuesWithZeroes(
    data: TimeSeriesRawDataPointInterface[],
    startDate: Date,
    endDate: Date,
    interval: TimeIntervalKindType,
    options?: TimeMathOptionsInterface,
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

    // The zone is read once, so every bucket of the range is on one calendar.
    const zoneOptions = { timeZone: zoneOf(options) };

    // Check if expected data points would exceed the maximum limit
    // This prevents browser freezing when trying to generate too many data points
    const expectedDataPoints = differenceInTimeIntervals(startDate, endDate, interval, zoneOptions) + 1;
    if(exceedsMaximumDataPoints(expectedDataPoints)) {
        // Return empty array - the chart will show the error state
        return [];
    }

    if(!data || data.length === 0) {
        return generateEmptyDataPoints(startDate, endDate, interval, zoneOptions);
    }

    // Create a map of existing data points
    const dataMap = new Map<string, number>();
    data.forEach(function(point) {
        dataMap.set(String(point.timeIntervalValue), point.total);
    });

    // Generate all expected intervals
    const filledData: TimeSeriesRawDataPointInterface[] = [];
    let currentDate = getTimeIntervalStart(startDate, interval, zoneOptions);
    const endIntervalDate = getTimeIntervalEnd(endDate, interval, zoneOptions);

    // Iterate over each interval and fill missing data points with zeroes
    while(currentDate <= endIntervalDate) {
        const intervalKey = formatTimeIntervalKey(currentDate, interval, zoneOptions);
        filledData.push({
            timeIntervalValue: intervalKey,
            total: dataMap.get(intervalKey) ?? 0,
        });
        currentDate = addTimeInterval(currentDate, interval, 1, zoneOptions);
    }

    return filledData;
}
