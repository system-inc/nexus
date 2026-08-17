// Dependencies - Nexus
import {
    dateIso8601,
    dateFull,
    dateCompact,
    dateWeekday,
    dateWeekdayCompact,
    dateMonthYear,
    dateTodayYesterdayOrDate,
    dateTimeIfTodayOrDate,
    dateTimeIso8601,
    dateTimeWeekday,
    dateTimeFull,
    dateTimeCompact,
    dateTimeAtTime,
    timeOnly,
    timeOnlyWithSecondsAndZone,
    dateTimeTodayOrYesterday,
    timeHourCompact,
    timeFromNow,
    timeFromNowCasual,
    timeDuration,
} from '@nexus/source/utilities/time/Time';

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
    | 'TimeDuration'; // "1:30" (updates every second)

// Static formats that can be used in server components
export type TimeFormatStaticType = Exclude<
    TimeFormatType,
    'TimeFromNow' | 'TimeFromNowAbbreviated' | 'TimeFromNowCasual' | 'TimeDuration'
>;

// Format a date based on the format type and locale
export function formatDate(date: Date, format: TimeFormatType, localeCode: string): string {
    switch(format) {
        // Date only
        case 'DateIso8601':
            return dateIso8601(date);
        case 'DateFull':
            return dateFull(date, localeCode);
        case 'DateCompact':
            return dateCompact(date, localeCode);
        case 'DateWeekday':
            return dateWeekday(date, localeCode);
        case 'DateWeekdayCompact':
            return dateWeekdayCompact(date, localeCode);
        case 'DateMonthYear':
            return dateMonthYear(date, localeCode);
        case 'DateTodayYesterdayOrDate':
            return dateTodayYesterdayOrDate(date, localeCode);
        case 'DateTimeIfTodayOrDate':
            return dateTimeIfTodayOrDate(date, localeCode);

        // Date and time
        case 'DateTimeIso8601':
            return dateTimeIso8601(date, true, localeCode);
        case 'DateTimeWeekday':
            return dateTimeWeekday(date, localeCode);
        case 'DateTimeFull':
            return dateTimeFull(date, localeCode);
        case 'DateTimeCompact':
            return dateTimeCompact(date, localeCode);
        case 'DateTimeAtTime':
            return dateTimeAtTime(date, localeCode);
        case 'DateTimeTodayOrYesterday':
            return dateTimeTodayOrYesterday(date, localeCode);

        // Time only
        case 'TimeOnly':
            return timeOnly(date, localeCode);
        case 'TimeOnlyWithSecondsAndZone':
            return timeOnlyWithSecondsAndZone(date, localeCode);
        case 'TimeHourCompact':
            return timeHourCompact(date.getHours());

        // Live-updating formats
        case 'TimeFromNow':
            return timeFromNow(date.getTime(), false, localeCode);
        case 'TimeFromNowAbbreviated':
            return timeFromNow(date.getTime(), true, localeCode);
        case 'TimeFromNowCasual':
            return timeFromNowCasual(date);
        case 'TimeDuration':
            return timeDuration(Date.now() - date.getTime());
    }
}
