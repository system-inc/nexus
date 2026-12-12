/*
 * Which time zone we write for: the reader's, never silently the machine's. The zone is a capability, and TimeZone is
 * how code reaches it: TimeZone.current() answers an IANA name, 'America/Denver' or 'UTC', from currentTimeZone(), the
 * zone runWithTimeZone handed the work, or the entered environment's (see environment/Environment.ts) outside every
 * run. Each world provides its own, in time-zone/:
 * - Node's, TimeZoneNativeAdapter.ts: the host's zone, right for a command line, whose reader owns the machine.
 * - A page's, TimeZoneWebBrowserAdapter.ts: the zone of the person reading it.
 * - A Cloudflare Worker's, TimeZoneCloudflareWorkerAdapter.ts: UTC, until a request's work is run under its reader's.
 * - A fixed one, timeZoneFixedAdapter('America/Denver') in TimeZoneFixedAdapter.ts: the test environment's UTC, a
 *   server request's reader, or a test case's chosen zone.
 *
 * Everything else here is the same in every world and is built over a zone name: the offset at a moment, the
 * abbreviation, the calendar date and wall-clock time of a moment in the zone and the moment a wall-clock time shows,
 * the names a person reads, and the picker's menu items. Each takes a zone and reads the zone in effect when it is left
 * out, and reads the moment from the clock in effect. `UTC` is answered without asking Intl.
 *
 * This module imports no adapter, so it loads in a browser and a Worker as it does in Node.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { Clock } from '@nexus/source/time/Clock';
import { MillisecondsPerDay, MillisecondsPerMinute } from '@nexus/source/time/TimeUnits';

// The zone a world writes for, as a world provides it.
export interface TimeZoneAdapterInterface {
    // The IANA name of the zone: 'America/Denver', or 'UTC'.
    readonly current: () => string;
}

const timeZoneCapability = defineCapability<TimeZoneAdapterInterface>('TimeZone', function(environment) {
    return environment.timeZone;
});

// The zone this work was handed, the innermost when runs nest, or the entered environment's outside every run.
export function currentTimeZone(): TimeZoneAdapterInterface {
    return timeZoneCapability.currentAdapter();
}

// Runs work, and everything it awaits or schedules, writing for timeZone, answering what work answers.
export function runWithTimeZone<Result>(timeZone: TimeZoneAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ timeZone }, work);
}

// A calendar date as a zone's wall calendar reads it: month 1 is January.
export interface TimeZoneCalendarDateInterface {
    readonly year: number;
    readonly month: number;
    readonly day: number;
}

// A wall-clock time as a zone's clocks show it: its calendar date, and the time of day from 00:00:00.000 to
// 23:59:59.999.
export interface TimeZoneWallClockInterface extends TimeZoneCalendarDateInterface {
    readonly hours: number;
    readonly minutes: number;
    readonly seconds: number;
    readonly milliseconds: number;
}

// One choice in a time zone picker: the zone's IANA name and the label a person reads.
export interface TimeZoneMenuItemInterface {
    value: string;
    children: string;
}

// Formatters made once per zone and kind, since making one is far slower than formatting with it.
const formatters = new Map<string, Intl.DateTimeFormat>();

// A formatter for timeZone with options, the same one each time it is asked.
function formatterFor(localeCode: string, timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    const key = `${localeCode}|${timeZone}|${Object.entries(options).join(';')}`;
    let formatter = formatters.get(key);
    if(formatter === undefined) {
        formatter = new Intl.DateTimeFormat(localeCode, { ...options, timeZone });
        formatters.set(key, formatter);
    }
    return formatter;
}

// The text of one part of moment as formatter writes it, or undefined when it writes none of that type.
function partOf(formatter: Intl.DateTimeFormat, moment: Date, type: Intl.DateTimeFormatPartTypes): string | undefined {
    return formatter.formatToParts(moment).find(function(part) {
        return part.type === type;
    })?.value;
}

// Whether timeZone is a zone the host's time zone database knows, as Intl accepts it.
function isKnown(timeZone: string): boolean {
    try {
        formatterFor('en-US', timeZone, {});
        return true;
    }
    catch(error) {
        // Intl says a zone it doesn't know with a RangeError, and making the formatter is all the try holds.
        if(error instanceof RangeError) {
            return false;
        }
        throw error;
    }
}

// The zone in effect, for every member below that is handed no zone.
function zoneInEffect(): string {
    return currentTimeZone().current();
}

/*
 * How far timeZone's wall clock is from UTC at moment, in minutes, east positive: -360 for Denver in summer, 330 for
 * Kolkata. Read from Intl's long offset, 'GMT-06:00', which says the offset itself rather than a name for it.
 */
function offsetInMinutes(timeZone: string = zoneInEffect(), moment: Date = Clock.nowAsDate()): number {
    if(timeZone === 'UTC') {
        return 0;
    }
    const offset = partOf(formatterFor('en-US', timeZone, { timeZoneName: 'longOffset' }), moment, 'timeZoneName');
    const match = /^GMT([+-])(\d{2}):(\d{2})/u.exec(offset ?? '');
    // Intl writes the offset of a zone at UTC as 'GMT' alone, with no sign or digits.
    if(match === null) {
        return 0;
    }
    const [, sign, hours = '0', minutes = '0'] = match;
    const magnitude = Number.parseInt(hours, 10) * 60 + Number.parseInt(minutes, 10);
    return sign === '-' ? -magnitude : magnitude;
}

/**
 * timeZone's offset from UTC at moment as a person reads it, the same in every locale.
 *
 * @example
 * TimeZone.offsetLabel('America/New_York') // 'UTC-5', or 'UTC-4' in summer
 * TimeZone.offsetLabel('Asia/Kolkata')     // 'UTC+5:30'
 * TimeZone.offsetLabel('UTC')              // 'UTC+0'
 */
function offsetLabel(timeZone: string = zoneInEffect(), moment: Date = Clock.nowAsDate()): string {
    const minutes = offsetInMinutes(timeZone, moment);
    const sign = minutes < 0 ? '-' : '+';
    const hours = Math.floor(Math.abs(minutes) / 60);
    const remainder = Math.abs(minutes) % 60;
    return remainder === 0
        ? `UTC${sign}${String(hours)}`
        : `UTC${sign}${String(hours)}:${String(remainder).padStart(2, '0')}`;
}

/**
 * timeZone's abbreviation at moment, or its IANA name where Intl has none.
 *
 * @example
 * TimeZone.abbreviation('America/Denver') // 'MST', or 'MDT' in summer
 * TimeZone.abbreviation('UTC')            // 'UTC'
 */
function abbreviation(timeZone: string = zoneInEffect(), moment: Date = Clock.nowAsDate()): string {
    const name = partOf(formatterFor('en-US', timeZone, { timeZoneName: 'short' }), moment, 'timeZoneName');
    // An empty name means Intl gave nothing usable, so the identifier stands in.
    return name === undefined || name === '' ? timeZone : name;
}

/**
 * The wall-clock time moment shows in timeZone: the moment moved by the zone's offset then, read from Date's `UTC`
 * fields, never its local ones, which read the host's zone. Throws a RangeError for an invalid Date, a caller's defect.
 *
 * @example
 * TimeZone.wallClock(new Date('2025-01-15T03:00:00Z'), 'America/Denver')
 * // { year: 2025, month: 1, day: 14, hours: 20, minutes: 0, seconds: 0, milliseconds: 0 }
 */
function wallClock(moment: Date, timeZone: string = zoneInEffect()): TimeZoneWallClockInterface {
    if(Number.isNaN(moment.getTime())) {
        throw new RangeError('TimeZone.wallClock takes a valid Date, and was handed an invalid one');
    }
    const shifted = new Date(moment.getTime() + offsetInMinutes(timeZone, moment) * MillisecondsPerMinute);
    return {
        year: shifted.getUTCFullYear(),
        month: shifted.getUTCMonth() + 1,
        day: shifted.getUTCDate(),
        hours: shifted.getUTCHours(),
        minutes: shifted.getUTCMinutes(),
        seconds: shifted.getUTCSeconds(),
        milliseconds: shifted.getUTCMilliseconds(),
    };
}

// The milliseconds since the epoch at which `UTC`'s clocks show wall. setUTCFullYear takes the year as it is, where
// Date.UTC would read a year below 100 as one in the 1900s.
function wallClockTime(wall: TimeZoneWallClockInterface): number {
    const time = new Date(0);
    time.setUTCFullYear(wall.year, wall.month - 1, wall.day);
    time.setUTCHours(wall.hours, wall.minutes, wall.seconds, wall.milliseconds);
    return time.getTime();
}

/**
 * The moment at which timeZone's clocks show wall, parts out of range carrying over as Date's own setters carry them.
 * Where daylight saving time makes that other than one moment, it resolves as Temporal's 'compatible' does:
 * - A wall time the change skips moves forward past the gap, by as long as it was into it, as if read with the offset
 *   from before the change: 02:30 on the March night Denver springs forward is 03:30 daylight time.
 * - A wall time the change repeats is the earlier of its two moments: 01:30 on the November night Denver falls back is
 *   01:30 daylight time, an hour before 01:30 standard time.
 *
 * @example
 * TimeZone.momentFromWallClock(
 *     { year: 2025, month: 1, day: 14, hours: 20, minutes: 0, seconds: 0, milliseconds: 0 },
 *     'America/Denver',
 * ) // 2025-01-15T03:00:00.000Z
 */
function momentFromWallClock(wall: TimeZoneWallClockInterface, timeZone: string = zoneInEffect()): Date {
    const wallTime = wallClockTime(wall);
    if(timeZone === 'UTC') {
        return new Date(wallTime);
    }

    /*
     * A wall time's moment is the wall time less the zone's offset at that moment. The offsets a day either side bound
     * every offset in play, since no zone changes its offset twice in two days, so each is tried and kept where the
     * zone does show that offset at the moment it gives: one kept is the only moment, two are a repeated time, and none
     * is a skipped one.
     */
    const offsetBefore = offsetInMinutes(timeZone, new Date(wallTime - MillisecondsPerDay)) * MillisecondsPerMinute;
    const offsetAfter = offsetInMinutes(timeZone, new Date(wallTime + MillisecondsPerDay)) * MillisecondsPerMinute;
    const moments = [...new Set([offsetBefore, offsetAfter])]
        .map(function(offset) {
            return wallTime - offset;
        })
        .filter(function(moment) {
            return offsetInMinutes(timeZone, new Date(moment)) * MillisecondsPerMinute === wallTime - moment;
        });
    if(moments.length === 0) {
        return new Date(wallTime - offsetBefore);
    }
    return new Date(Math.min(...moments));
}

/**
 * The calendar date moment falls on in timeZone, read from its wall clock there rather than Date's own getters, which
 * read the host's zone.
 *
 * @example
 * TimeZone.calendarDate(new Date('2025-01-15T03:00:00Z'), 'America/Denver') // { year: 2025, month: 1, day: 14 }
 */
function calendarDate(moment: Date, timeZone: string = zoneInEffect()): TimeZoneCalendarDateInterface {
    const wall = wallClock(moment, timeZone);
    return { year: wall.year, month: wall.month, day: wall.day };
}

/**
 * The city of timeZone's IANA name, as a person reads it.
 *
 * @example
 * TimeZone.cityName('America/New_York') // 'New York'
 */
function cityName(timeZone: string): string {
    const lastPart = timeZone.split('/').at(-1);
    // An empty last segment (a trailing slash) means no city, so the whole identifier stands in.
    const city = lastPart === undefined || lastPart === '' ? timeZone : lastPart;
    return city.replace(/_/gu, ' ');
}

/**
 * timeZone's whole IANA name, as a person reads it.
 *
 * @example
 * TimeZone.label('America/New_York') // 'America / New York'
 * TimeZone.label('Asia/Ho_Chi_Minh') // 'Asia / Ho Chi Minh'
 */
function label(timeZone: string): string {
    return timeZone.replace(/_/gu, ' ').replace(/\//gu, ' / ');
}

/**
 * timeZone's name at moment in localeCode, or its label where Intl has none.
 *
 * @example
 * TimeZone.localizedName('America/Denver', 'ko') // '미 산지 하계 표준시'
 * TimeZone.localizedName('Asia/Tokyo', 'ja')     // '日本標準時'
 */
function localizedName(timeZone: string = zoneInEffect(), localeCode = 'en', moment: Date = Clock.nowAsDate()): string {
    if(timeZone === 'UTC') {
        return 'UTC';
    }
    const name = partOf(formatterFor(localeCode, timeZone, { timeZoneName: 'long' }), moment, 'timeZoneName');
    // An empty name means Intl gave nothing usable, so the readable identifier stands in.
    return name === undefined || name === '' ? label(timeZone) : name;
}

// IANA region prefixes and the UN M49 continent codes Intl names them by in each locale.
const ianaRegionToM49: Record<string, string> = {
    Africa: '002',
    America: '019',
    Antarctica: '010',
    Arctic: '019',
    Asia: '142',
    Atlantic: '019',
    Australia: '009',
    Europe: '150',
    Indian: '142',
    Pacific: '009',
};

/**
 * timeZone's IANA name with its region in localeCode. City names are proper nouns and stay as they are.
 *
 * @example
 * TimeZone.localizedPath('America/Denver', 'ko') // '아메리카 대륙 / Denver'
 * TimeZone.localizedPath('Asia/Tokyo', 'ja')     // 'アジア / Tokyo'
 */
function localizedPath(timeZone: string, localeCode = 'en'): string {
    const parts = timeZone.split('/');
    // A zone needs a region and a city, so anything shorter comes back as it arrived
    const [ianaRegion] = parts;
    const lastPart = parts.at(-1);
    if(ianaRegion === undefined || lastPart === undefined || parts.length < 2) {
        return timeZone;
    }

    const city = lastPart.replace(/_/gu, ' ');
    const m49Code = ianaRegionToM49[ianaRegion];

    if(m49Code) {
        let localizedRegion: string | undefined;
        try {
            localizedRegion = new Intl.DisplayNames(localeCode, { type: 'region' }).of(m49Code);
        }
        catch(error) {
            // Intl says a locale it can't read with a RangeError, and its two calls are all the try holds; the IANA
            // region name below stands in.
            if(!(error instanceof RangeError)) {
                throw error;
            }
        }
        // Verify it actually localized (some browsers return the code as-is)
        if(localizedRegion && localizedRegion !== m49Code) {
            return `${localizedRegion} / ${city}`;
        }
    }

    return `${ianaRegion.replace(/_/gu, ' ')} / ${city}`;
}

/**
 * Every zone the host knows, UTC among them, as choices for a picker, sorted by their offset now, then by their name
 * in localeCode. Each label names the offset, the zone and its region, since several zones share a name.
 *
 * @example
 * TimeZone.menuItems('en')[0]
 * // { value: 'Pacific/Midway', children: 'UTC-11 · American Samoa Standard Time (Oceania / Midway)' }
 */
function menuItems(localeCode = 'en'): TimeZoneMenuItemInterface[] {
    // UTC is added, since Intl's own list leaves it out
    const timeZones = ['UTC', ...Intl.supportedValuesOf('timeZone')];
    const moment = Clock.nowAsDate();

    const items = timeZones.map(function(timeZone) {
        const name = localizedName(timeZone, localeCode, moment);
        return {
            value: timeZone,
            children:
                timeZone === 'UTC'
                    ? 'UTC+0 · UTC'
                    : `${offsetLabel(timeZone, moment)} · ${name} (${localizedPath(timeZone, localeCode)})`,
            offset: offsetInMinutes(timeZone, moment),
            name,
        };
    });

    items.sort(function(left, right) {
        return left.offset !== right.offset
            ? left.offset - right.offset
            : left.name.localeCompare(right.name, localeCode);
    });

    return items.map(function(item) {
        return { value: item.value, children: item.children };
    });
}

// The zone as callers reach it: the zone in effect, and what is built over a zone name.
export interface TimeZoneInterface extends TimeZoneAdapterInterface {
    readonly isKnown: typeof isKnown;
    readonly offsetInMinutes: typeof offsetInMinutes;
    readonly offsetLabel: typeof offsetLabel;
    readonly abbreviation: typeof abbreviation;
    readonly calendarDate: typeof calendarDate;
    readonly wallClock: typeof wallClock;
    readonly momentFromWallClock: typeof momentFromWallClock;
    readonly cityName: typeof cityName;
    readonly label: typeof label;
    readonly localizedName: typeof localizedName;
    readonly localizedPath: typeof localizedPath;
    readonly menuItems: typeof menuItems;
}

/**
 * The TimeZone capability: TimeZone.current(), the zone in effect, where code read the host's zone from Intl, and the
 * members built over a zone name, each reading the zone in effect when handed none.
 *
 * @example
 * const today = TimeZone.calendarDate(Clock.nowAsDate());
 */
export const TimeZone: TimeZoneInterface = {
    current: zoneInEffect,
    isKnown,
    offsetInMinutes,
    offsetLabel,
    abbreviation,
    calendarDate,
    wallClock,
    momentFromWallClock,
    cityName,
    label,
    localizedName,
    localizedPath,
    menuItems,
};
