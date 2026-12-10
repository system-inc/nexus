/*
 * The named date formats a caller can ask `formatDate` for.
 *
 * A union and its static subset, both erased at compile time, kept beside the formatter that reads
 * them rather than inside it so a caller can name a format without importing the implementation.
 */

// Type - TimeFormat
export type TimeFormatType =
    // Date only
    | 'DateIso8601' // "2025-01-15"
    | 'DateFull' // "January 15, 2025"
    | 'DateCompact' // "Jan 15, 2025"
    | 'DateWeekday' // "Wednesday, January 15, 2025"
    | 'DateWeekdayCompact' // "Wed, Jan 15, 2025"
    | 'DateMonthYear' // "January 2025"
    | 'DateTodayYesterdayOrDate' // "Today" / "Yesterday" / "Wednesday, March 26"
    | 'DateTimeIfTodayOrDate' // "2:30 PM" (if today) / "Jan 15" (if not today)

    // Date and time
    | 'DateTimeIso8601' // "2025-01-15 2:30 PM"
    | 'DateTimeWeekday' // "Thursday, March 19, 2026 at 3:20 PM MDT"
    | 'DateTimeFull' // "January 15, 2025 at 2:30 PM"
    | 'DateTimeCompact' // "Jan 15, 2025, 2:30 PM"
    | 'DateTimeAtTime' // "Today at 2:30 PM" / "Jan 15, 2025, 2:30 PM"
    | 'DateTimeTodayOrYesterday' // "Today, 2:30 PM" / "2:30 PM"

    // Time only
    | 'TimeOnly' // "2:30 PM"
    | 'TimeOnlyWithSecondsAndZone' // "2:30:45 PM Mountain Time"
    | 'TimeHourCompact' // "3pm"

    // Live-updating formats (client-side only)
    | 'TimeFromNow' // "5 minutes ago" (updates every second)
    | 'TimeFromNowAbbreviated' // "5m" (updates every second)
    | 'TimeFromNowCasual' // "tomorrow", "in a couple days", "in 3 weeks" (updates every minute)
    | 'TimeDuration';

// Static formats that can be used in server components
export type TimeFormatStaticType = Exclude<
    TimeFormatType,
    'TimeFromNow' | 'TimeFromNowAbbreviated' | 'TimeFromNowCasual' | 'TimeDuration'
>;
