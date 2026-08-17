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
