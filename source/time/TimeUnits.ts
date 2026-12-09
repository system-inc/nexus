// Dependencies - Nexus
import { currentDate } from '@nexus/source/time/Clock';

export const MillisecondsPerSecond = 1000;
export const MillisecondsPerMinute = 60 * 1000;
export const MillisecondsPerHour = 60 * MillisecondsPerMinute;
export const MillisecondsPerDay = 24 * MillisecondsPerHour;

// The moment of a Date in whole seconds since the Unix epoch, the milliseconds dropped.
export function atInSecondsFromDate(date: Date): number {
    return Math.floor(date.getTime() / MillisecondsPerSecond);
}

// The Date at a moment in seconds since the Unix epoch, or null when there is none (null, undefined or zero).
export function dateFromAtInSeconds(atInSeconds: number | null | undefined): Date | null {
    if(!atInSeconds) {
        return null;
    }
    return new Date(atInSeconds * MillisecondsPerSecond);
}

// Converts an ISO date string to a Date object, returning null when there is no string (null, undefined or empty).
export function dateFromString(value: string | null | undefined): Date | null {
    return value ? new Date(value) : null;
}

export const DateIntervalKind = {
    Second: 'Second',
    Minute: 'Minute',
    Hour: 'Hour',
    Day: 'Day',
    Week: 'Week',
    Month: 'Month',
    Quarter: 'Quarter',
    Year: 'Year',
} as const;
export type DateIntervalKindType = (typeof DateIntervalKind)[keyof typeof DateIntervalKind];

// The date value intervals from date, which is now on the clock in effect unless given.
export function dateWithInterval(interval: DateIntervalKindType, value: number, date: Date = currentDate()): Date {
    switch(interval) {
        case DateIntervalKind.Second:
            return new Date(date.getTime() + value * MillisecondsPerSecond);
        case DateIntervalKind.Minute:
            return new Date(date.getTime() + value * MillisecondsPerMinute);
        case DateIntervalKind.Hour:
            return new Date(date.getTime() + value * MillisecondsPerHour);
        case DateIntervalKind.Day:
            return new Date(date.getTime() + value * MillisecondsPerDay);
        case DateIntervalKind.Week:
            return new Date(date.getTime() + value * MillisecondsPerDay * 7);
        // Month/Quarter/Year need calendar arithmetic (setMonth/setFullYear),
        // which mutate their receiver — so operate on a copy and leave the
        // caller's `date` untouched, matching the other branches above.
        case DateIntervalKind.Month: {
            const copy = new Date(date.getTime());
            copy.setMonth(copy.getMonth() + value);
            return copy;
        }
        case DateIntervalKind.Quarter: {
            const copy = new Date(date.getTime());
            copy.setMonth(copy.getMonth() + value * 3);
            return copy;
        }
        case DateIntervalKind.Year: {
            const copy = new Date(date.getTime());
            copy.setFullYear(copy.getFullYear() + value);
            return copy;
        }
    }
}

export function millisecondsToMinutes(milliseconds: number): number {
    return milliseconds / MillisecondsPerMinute;
}

/**
 * Displays the milliseconds as a human-readable string.
 * If the milliseconds are less than a minute, it returns "less than a minute".
 * It formats the output as "X days, Y hours, Z minutes".
 */
export function millisecondsToDayDisplay(milliseconds: number): string {
    let displayString = '';
    if(milliseconds < MillisecondsPerMinute) {
        return 'less than a minute';
    }
    // Start from days, then hours, then minutes
    let remainingMilliseconds = milliseconds;
    if(remainingMilliseconds >= MillisecondsPerDay) {
        displayString += `${Math.floor(remainingMilliseconds / MillisecondsPerDay)} days`;
        remainingMilliseconds %= MillisecondsPerDay;
    }
    if(remainingMilliseconds >= MillisecondsPerHour) {
        if(displayString.length > 0) {
            displayString += ', ';
        }
        displayString += `${Math.floor(remainingMilliseconds / MillisecondsPerHour)} hours`;
        remainingMilliseconds %= MillisecondsPerHour;
    }
    if(remainingMilliseconds >= MillisecondsPerMinute) {
        if(displayString.length > 0) {
            displayString += ', ';
        }
        displayString += `${Math.floor(remainingMilliseconds / MillisecondsPerMinute)} minutes`;
    }
    return displayString;
}

/**
 * Formats a Date to an ISO string with timezone offset.
 * The format is "yyyy-mm-ddThh:mm:ss.sss+|-hh:mm".
 * Example: "2023-10-01T12:00:00.000+02:00".
 */
export function dateToISOStringWithTimezone(date: Date): string {
    const tzOffset = -date.getTimezoneOffset(); // Offset in minutes
    const diffSymbol = tzOffset >= 0 ? '+' : '-';
    const pad = (value: number) => `${Math.floor(Math.abs(value))}`.padStart(2, '0');

    const year = date.getFullYear();
    const month = pad(date.getMonth() + 1);
    const day = pad(date.getDate());
    const hours = pad(date.getHours());
    const minutes = pad(date.getMinutes());
    const seconds = pad(date.getSeconds());
    const milliseconds = pad(date.getMilliseconds()).padStart(3, '0'); // Ensure 3 digits for milliseconds

    const offsetHours = pad(tzOffset / 60);
    const offsetMinutes = pad(tzOffset % 60);

    return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}.${milliseconds}${diffSymbol}${offsetHours}:${offsetMinutes}`;
}
