// Dependencies - Nexus
import { TimeIntervalKind, type TimeIntervalKindType } from '@nexus/source/utilities/time/TimeInterval';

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
