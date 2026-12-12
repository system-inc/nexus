/*
 * Natural-language due-date parsing: turns the words a person types ("today",
 * "tomorrow", "friday", "2026-05-30", "friday 3pm") into a concrete instant.
 *
 * The everyday commitment is a day, so a bare day reference resolves to the end of
 * that day (23:59:59.999 on the reader's clock): "doing this today" means "due
 * before today runs out." A day plus an explicit time resolves to that exact moment
 * instead. All of this is on the calendar of the zone in effect, TimeZone.current(),
 * since the person means their own clock, not UTC and not a server's.
 */

// Dependencies - Nexus
import { Clock } from '@nexus/source/time/Clock';
import { addDays, atTimeOfDay, endOfDay, startOfDay } from '@nexus/source/time/TimeMath';
import { TimeZone } from '@nexus/source/time/TimeZone';

// Weekday names → the index Date.getDay() returns (0 = Sunday). Both the full name
// and the common three-letter short form resolve.
const weekdayIndexByName: Record<string, number> = {
    sunday: 0,
    sun: 0,
    monday: 1,
    mon: 1,
    tuesday: 2,
    tue: 2,
    tues: 2,
    wednesday: 3,
    wed: 3,
    thursday: 4,
    thu: 4,
    thurs: 4,
    friday: 5,
    fri: 5,
    saturday: 6,
    sat: 6,
};

// The next calendar date that falls on the given weekday, counting from `from`.
// Today counts only if it is that weekday; otherwise it walks forward up to 7 days.
// "friday" said on a Friday means today; said on a Saturday means six days out.
function nextWeekday(from: Date, weekdayIndex: number): Date {
    const wall = TimeZone.wallClock(from);
    const fromWeekday = new Date(Date.UTC(wall.year, wall.month - 1, wall.day)).getUTCDay();
    const offset = (weekdayIndex - fromWeekday + 7) % 7;
    return addDays(from, offset);
}

// Parse a clock fragment like "3pm", "3:30pm", "15:00", "9am" into hours+minutes on
// a 24-hour clock. Returns null when the fragment is not a recognizable time.
function parseClockFragment(fragment: string): { hours: number; minutes: number } | null {
    const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(fragment.trim().toLowerCase());
    if(!match) return null;

    let hours = Number(match[1]);
    const minutes = match[2] ? Number(match[2]) : 0;
    const meridiem = match[3];

    if(hours > 23 || minutes > 59) return null;

    if(meridiem === 'pm' && hours < 12) hours += 12;
    if(meridiem === 'am' && hours === 12) hours = 0;

    return { hours, minutes };
}

/**
 * Parse a natural due-date expression into milliseconds since the epoch, or null
 * when the input is empty or unrecognized. All resolution is in the zone in effect.
 *
 * Accepts (case-insensitive):
 *   - `today`, `tomorrow`, `yesterday` → end of that day
 *   - weekday names (`friday`, `fri`) → end of the next such day (today if it matches)
 *   - ISO date (`2026-05-30`) → end of that day
 *   - any of the above plus a time (`friday 3pm`, `2026-05-30 15:00`, `tomorrow 9am`)
 *     → that exact instant
 *
 * A bare day resolves to end-of-day because the everyday unit of commitment is a
 * day; a day with an explicit time resolves to the moment.
 *
 * @example
 * parseDueDate('today')          // → end of today, local
 * parseDueDate('friday 3pm')     // → next Friday at 15:00 local
 * parseDueDate('2026-05-30')     // → end of 2026-05-30, local
 */
export function parseDueDate(input: string, now: Date = Clock.nowAsDate()): number | null {
    const trimmed = input.trim().toLowerCase();
    if(trimmed === '') return null;

    // Split off a trailing time fragment, if any: "friday 3pm" → day "friday", time
    // "3pm". The day token is whatever precedes the last whitespace-separated chunk
    // that parses as a clock; if nothing parses as a clock, the whole input is the
    // day reference and the time defaults to end-of-day.
    const parts = trimmed.split(/\s+/);
    let time: { hours: number; minutes: number } | null = null;
    let dayTokens = parts;

    if(parts.length > 1) {
        const maybeTime = parseClockFragment(parts[parts.length - 1] ?? '');
        if(maybeTime) {
            time = maybeTime;
            dayTokens = parts.slice(0, -1);
        }
    }
    const dayReference = dayTokens.join(' ');

    // Resolve the day reference to a calendar day (still at local midnight).
    let day: Date | null = null;

    if(dayReference === 'today') {
        day = startOfDay(now);
    }
    else if(dayReference === 'tomorrow') {
        day = startOfDay(addDays(now, 1));
    }
    else if(dayReference === 'yesterday') {
        day = startOfDay(addDays(now, -1));
    }
    else if(dayReference in weekdayIndexByName) {
        day = nextWeekday(startOfDay(now), weekdayIndexByName[dayReference] ?? 0);
    }
    else {
        // An ISO-ish date (`YYYY-MM-DD`). Construct on the zone's wall clock so the day
        // is the day the person typed, not shifted by the UTC offset.
        const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayReference);
        if(isoMatch) {
            const year = Number(isoMatch[1]);
            const month = Number(isoMatch[2]);
            const dayOfMonth = Number(isoMatch[3]);
            const candidate = TimeZone.momentFromWallClock({
                year,
                month,
                day: dayOfMonth,
                hours: 0,
                minutes: 0,
                seconds: 0,
                milliseconds: 0,
            });
            // Guard against rollover from impossible dates (e.g. 2026-02-31).
            const landed = TimeZone.calendarDate(candidate);
            if(landed.year === year && landed.month === month && landed.day === dayOfMonth) {
                day = candidate;
            }
        }
    }

    if(day === null) return null;

    const resolved = time ? atTimeOfDay(day, { hours: time.hours, minutes: time.minutes }) : endOfDay(day);
    return resolved.getTime();
}
