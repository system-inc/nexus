/*
 * Time-series grouping intervals.
 *
 * A shared vocabulary for bucketing time, not a generated GraphQL type. It was
 * previously emitted by the data-interaction schema; that module is gone, and
 * this concept is a property of how time gets grouped, not of any one API. Kept
 * in the exact `<Name>Kind` const + `<Name>KindType` shape the codegen used so
 * call sites read identically.
 */

// Possible time intervals used to group time-series data.
export const TimeIntervalKind = {
    Minute: 'Minute',
    Hour: 'Hour',
    HourOfDay: 'HourOfDay',
    Day: 'Day',
    DayOfWeek: 'DayOfWeek',
    DayOfMonth: 'DayOfMonth',
    Week: 'Week',
    WeekOfYear: 'WeekOfYear',
    Month: 'Month',
    MonthOfYear: 'MonthOfYear',
    Quarter: 'Quarter',
    Year: 'Year',
} as const;

export type TimeIntervalKindType = (typeof TimeIntervalKind)[keyof typeof TimeIntervalKind];

/*
 * The two readers of this vocabulary, which each lived in a file of their own for one
 * function. A caller reaching for an interval wants the whole set in one place: the kinds, the
 * question of whether one is specialized, and the format string it groups by.
 */

// Dependencies - Nexus

// Helper function to check if an interval is a specialized interval
// Specialized intervals represent aggregate data across a date range (e.g., all Mondays, all 3PM hours)
// rather than time series progression, so zooming/selection doesn't make conceptual sense
const specializedIntervals: readonly TimeIntervalKindType[] = [
    TimeIntervalKind.HourOfDay,
    TimeIntervalKind.DayOfWeek,
    TimeIntervalKind.DayOfMonth,
    TimeIntervalKind.MonthOfYear,
    TimeIntervalKind.WeekOfYear,
];
export function isSpecializedInterval(interval: TimeIntervalKindType): boolean {
    return specializedIntervals.includes(interval);
}

/*
 * The MySQL date-format string each interval groups by.
 *
 * The vocabulary itself lives in Nexus, where the frontend shares it. What stays here is
 * this function, because `%Y-%m-%v` is MySQL's dialect rather than a fact about time, and a
 * browser has no use for it. One vocabulary, two readers, and only the reader that talks to
 * the database carries the dialect.
 */
/**
 * Time intervals for grouping time series data.
 *
 * Intervals come in two categories:
 * - **Specific intervals**: Include full date/time context (Minute, Hour, Day, Month, Quarter, Year)
 * - **Aggregating intervals**: Extract only a portion of the date (HourOfDay, DayOfWeek, DayOfMonth, MonthOfYear)
 *
 * Aggregating intervals are useful for pattern analysis across time periods
 * (e.g., "traffic by hour of day" or "sales by day of week").
 */
export function timeIntervalToDateFormat(interval: TimeIntervalKindType): string {
    let dateFormat = `%Y-%m-%d`;
    switch(interval) {
        case TimeIntervalKind.Minute:
            dateFormat = `%Y-%m-%dT%H:%M:00Z`;
            break;
        case TimeIntervalKind.Hour:
            dateFormat = `%Y-%m-%dT%H:00:00Z`;
            break;
        case TimeIntervalKind.HourOfDay:
            dateFormat = `%H`;
            break;
        case TimeIntervalKind.Day:
            dateFormat = `%Y-%m-%d`;
            break;
        case TimeIntervalKind.DayOfWeek:
            dateFormat = `%w`;
            break;
        case TimeIntervalKind.Week:
            dateFormat = `%Y-%v`;
            break;
        case TimeIntervalKind.WeekOfYear:
            dateFormat = `%v`;
            break;
        case TimeIntervalKind.DayOfMonth:
            dateFormat = `%d`;
            break;
        case TimeIntervalKind.Month:
            dateFormat = `%Y-%m`;
            break;
        case TimeIntervalKind.MonthOfYear:
            dateFormat = `%m`;
            break;
        case TimeIntervalKind.Quarter:
            // Quarter is special, we would use `QUARTER` directly
            dateFormat = `%Y-%M`;
            break;
        case TimeIntervalKind.Year:
            dateFormat = `%Y`;
            break;
    }
    return dateFormat;
}
