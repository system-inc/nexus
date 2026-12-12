/*
 * The units time is counted in: how many milliseconds a second, minute, hour and day hold, a moment as seconds since
 * the Unix epoch and back, and the vocabulary of interval kinds. A day here is 24 hours, the same in every zone; a
 * calendar day, which daylight saving time makes 23 or 25 hours, is TimeMath's.
 *
 * The file imports nothing, so it loads wherever the code runs.
 */

export const MillisecondsPerSecond = 1000;
export const MillisecondsPerMinute = 60 * 1000;
export const MillisecondsPerHour = 60 * MillisecondsPerMinute;
export const MillisecondsPerDay = 24 * MillisecondsPerHour;

// The moment of a Date in whole seconds since the Unix epoch, the milliseconds dropped.
export function secondsSinceEpochOf(date: Date): number {
    return Math.floor(date.getTime() / MillisecondsPerSecond);
}

// The Date at a moment in seconds since the Unix epoch, or null when there is none (null, undefined or zero).
export function dateFromSecondsSinceEpoch(secondsSinceEpoch: number | null | undefined): Date | null {
    if(!secondsSinceEpoch) {
        return null;
    }
    return new Date(secondsSinceEpoch * MillisecondsPerSecond);
}

// The Date ISO 8601 text names, as Date reads it, or null when there is no text (null, undefined or empty).
export function dateFromIsoText(isoText: string | null | undefined): Date | null {
    return isoText ? new Date(isoText) : null;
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

export function millisecondsToMinutes(milliseconds: number): number {
    return milliseconds / MillisecondsPerMinute;
}
