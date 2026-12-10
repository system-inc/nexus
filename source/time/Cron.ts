// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';

/**
 * Sentinel that causes a ScheduledExecutable to run on every trigger the
 * worker receives, regardless of which cron actually fired. Not a real cron
 * expression — handled as a special case by cronExpressionIsValid and the
 * ScheduledRunner.
 */
export const CronAnyTrigger = 'ANY_TRIGGER';

// Runs every minute
export const CronEveryMinute = '* * * * *';

// Runs every 5 minutes
export const CronEvery5Minutes = '*/5 * * * *';

// Runs every 10 minutes
export const CronEvery10Minutes = '*/10 * * * *';

// Runs every 15 minutes
export const CronEvery15Minutes = '*/15 * * * *';

// Runs every 30 minutes
export const CronEvery30Minutes = '*/30 * * * *';

// Runs at the start of every hour
export const CronEveryHour = '0 * * * *';

// Runs every 2 hours
export const CronEvery2Hours = '0 */2 * * *';

// Runs every 6 hours
export const CronEvery6Hours = '0 */6 * * *';

// Runs every 12 hours
export const CronEvery12Hours = '0 */12 * * *';

// Runs at midnight every day
export const CronEveryDayAtMidnight = '0 0 * * *';

// Runs at noon every day
export const CronEveryDayAtNoon = '0 12 * * *';

// Runs at 3am every day
export const CronEveryDayAt3am = '0 3 * * *';

// Runs at 6am every day
export const CronEveryDayAt6am = '0 6 * * *';

// Runs at midnight on Sunday (once a week)
export const CronEveryWeek = '0 0 * * 0';

// Runs every Monday at 9am
export const CronEveryMondayMorning = '0 9 * * 1';

// Runs every Friday at 6 PM
export const CronEveryFridayEvening = '0 18 * * 5';

// Runs at midnight on the first day of every month
export const CronEveryMonthFirstDay = '0 0 1 * *';
// Runs at midnight on the first Monday of the month
export const CronEveryMonthFirstMonday = '0 0 * * 1#1';

// Runs at midnight on January 1st every year
export const CronEveryYear = '0 0 1 1 *';

// Runs at 9am Monday through Friday
export const CronWeekdaysAt9am = '0 9 * * 1-5';

// Runs at 10am on Saturday and Sunday
export const CronWeekendsAt10am = '0 10 * * 6,7';

// Runs on the first day of each quarter
export const CronFirstDayEveryQuarter = '0 0 1 1,4,7,10 *';

// Runs at midnight on the last day of every month (if L is supported)
export const CronLastDayOfMonth = '0 0 L * *';

// Runs at midnight on the last weekday of every month
export const CronLastWeekdayOfMonth = '0 0 LW * *';

// Runs at midnight on the last Friday of every month
export const CronLastFridayOfMonth = '0 0 * * 5L';

// Common cron expression presets
export const CronPresets = [
    { translationKey: 'scheduleCronPresetEvery15Minutes', label: 'Every 15 minutes', expression: CronEvery15Minutes },
    { translationKey: 'scheduleCronPresetEveryHour', label: 'Every hour', expression: CronEveryHour },
    {
        translationKey: 'scheduleCronPresetDailyAtMidnight',
        label: 'Daily at midnight',
        expression: CronEveryDayAtMidnight,
    },
    {
        translationKey: 'scheduleCronPresetWeeklyOnMonday',
        label: 'Weekly on Monday',
        expression: CronEveryMondayMorning,
    },
    { translationKey: 'scheduleCronPresetFirstOfTheMonth', label: 'First of the month', expression: '0 9 1 * *' },
];

// Fixed values for displaying a schedule, with its original expression retained for evaluation.
export interface CronExpressionInterface {
    minute: number | '*';
    hour: number | '*';
    dayOfMonth: number | '*';
    month: number | '*';
    dayOfWeek: number | '*';
    raw: string; // The original expression
}

// The validator accepts the trigger sentinel and calendar tokens used by Cloudflare. The scheduler evaluates
// the cron-parser dialect, including comma lists of weekday modifiers.
type CronDialectType = 'Trigger' | 'Schedule';

class InvalidCronExpression extends Error {}

// A five-field schedule has one grammar for numeric fields and one place to interpret calendar modifiers.
type CronFieldTextsType = [string, string, string, string, string];

function cronFieldTexts(expression: string): CronFieldTextsType {
    const parts = expression.trim().split(/\s+/);
    const [minute, hour, dayOfMonth, month, dayOfWeek] = parts;
    if(
        parts.length !== 5 ||
        minute === undefined ||
        hour === undefined ||
        dayOfMonth === undefined ||
        month === undefined ||
        dayOfWeek === undefined
    ) {
        throw new InvalidCronExpression(
            `Invalid cron expression "${expression}": expected 5 fields, got ${parts.length}.`,
        );
    }
    return [minute, hour, dayOfMonth, month, dayOfWeek];
}

/**
 * A single parsed cron field, expanded into the exact set of values it matches.
 *
 * `wildcard` records whether the field was written as a bare `*`. The day-of-month and
 * day-of-week fields need that distinction because standard cron unions them only when
 * both are restricted, and intersects nothing when either is a wildcard.
 */
interface CronFieldInterface {
    values: Set<number>;
    wildcard: boolean;
}

/**
 * The day-of-month field's special tokens, which the plain numeric set cannot express.
 * `L` matches the final day of whichever month is being tested.
 */
interface CronDayOfMonthFieldInterface extends CronFieldInterface {
    lastDayOfMonth: boolean;
}

/**
 * The day-of-week field's special tokens.
 *
 * `lastWeekdays` holds the weekdays written as `nL` (the last Friday of the month is `5L`).
 * `nthWeekdays` holds the weekdays written as `n#m` (the second Tuesday is `2#2`).
 */
interface CronDayOfWeekFieldInterface extends CronFieldInterface {
    lastWeekdays: Set<number>;
    nthWeekdays: { weekday: number; nth: number }[];
}

// A cron expression split into matchers, one per field, ready to test candidate wall-clock times.
interface ParsedCronExpressionInterface {
    minute: CronFieldInterface;
    hour: CronFieldInterface;
    dayOfMonth: CronDayOfMonthFieldInterface;
    month: CronFieldInterface;
    dayOfWeek: CronDayOfWeekFieldInterface;
}

// A wall-clock instant in some time zone, with no offset attached.
interface WallClockTimeInterface {
    year: number;
    month: number; // 1 through 12
    day: number;
    hour: number;
    minute: number;
}

/**
 * Expands a single numeric cron field into the set of values it matches.
 * Handles the full grammar the validator accepts: `*`, comma lists, ranges, steps,
 * and range plus step (`9-17/2`).
 *
 * Throws when the field does not parse, so a bad expression fails loudly at schedule time
 * rather than silently never firing.
 *
 * @param {string} field - One space-delimited piece of a cron expression
 * @param {number} minimum - Lowest legal value for this field
 * @param {number} maximum - Highest legal value for this field
 * @returns {CronFieldInterface} The matched values plus whether the field was a bare wildcard
 *
 * @example
 * cronFieldFromString('9-17/2', 0, 23, 'Schedule') // { values: Set(5) {9, 11, 13, 15, 17}, wildcard: false }
 */
function cronFieldFromString(
    field: string,
    minimum: number,
    maximum: number,
    dialect: CronDialectType,
): CronFieldInterface {
    const values = new Set<number>();
    const wildcard = field === '*';

    for(const subField of field.split(',')) {
        if(subField === '') throw new InvalidCronExpression(`Invalid cron field "${field}": empty value in list.`);

        // Split the optional step off the range, so "9-17/2" becomes "9-17" and "2"
        const slashParts = subField.split('/');
        if(slashParts.length > 2) throw new InvalidCronExpression(`Invalid cron field "${field}": more than one step.`);

        const rangePart = Assert.exists(slashParts[0], 'Splitting a string always returns at least one part.');
        const stepPart = slashParts[1];

        let step = 1;
        if(stepPart !== undefined) {
            if(!/^\d+$/.test(stepPart))
                throw new InvalidCronExpression(`Invalid cron field "${field}": step is not a number.`);
            step = Number(stepPart);
            if(dialect === 'Trigger' && step > maximum)
                throw new InvalidCronExpression(`Invalid cron field "${field}": step exceeds ${maximum}.`);
            if(step < 1) throw new InvalidCronExpression(`Invalid cron field "${field}": step must be at least 1.`);
        }

        let rangeStart: number;
        let rangeEnd: number;

        if(rangePart === '*') {
            rangeStart = minimum;
            rangeEnd = maximum;
        }
        else if(rangePart.includes('-')) {
            const [rangeStartPart, rangeEndPart, ...extraDashParts] = rangePart.split('-');
            if(rangeStartPart === undefined || rangeEndPart === undefined || extraDashParts.length > 0) {
                throw new InvalidCronExpression(`Invalid cron field "${field}": malformed range.`);
            }
            if(!/^\d+$/.test(rangeStartPart) || !/^\d+$/.test(rangeEndPart)) {
                throw new InvalidCronExpression(`Invalid cron field "${field}": range bounds must be numbers.`);
            }
            rangeStart = Number(rangeStartPart);
            rangeEnd = Number(rangeEndPart);
            if(rangeStart > rangeEnd)
                throw new InvalidCronExpression(`Invalid cron field "${field}": range start exceeds end.`);
        }
        else {
            if(!/^\d+$/.test(rangePart))
                throw new InvalidCronExpression(`Invalid cron field "${field}": not a number.`);
            rangeStart = Number(rangePart);
            // A bare value with a step ("5/10") runs from the value to the field maximum,
            // matching the behavior of standard cron implementations.
            rangeEnd = stepPart === undefined ? rangeStart : maximum;
        }

        if(rangeStart < minimum || rangeStart > maximum || rangeEnd > maximum) {
            throw new InvalidCronExpression(
                `Invalid cron field "${field}": value outside range ${minimum}-${maximum}.`,
            );
        }

        for(let value = rangeStart; value <= rangeEnd; value += step) {
            values.add(value);
        }
    }

    if(values.size === 0) throw new InvalidCronExpression(`Invalid cron field "${field}": matches nothing.`);

    return { values, wildcard };
}

// Maps a cron weekday onto the 0 through 6 range that Date uses, where 7 also means Sunday.
function normalizeWeekday(weekday: number, cronExpression: string): number {
    if(weekday < 0 || weekday > 7) {
        throw new InvalidCronExpression(`Invalid cron expression "${cronExpression}": weekday must be 0 through 7.`);
    }
    return weekday === 7 ? 0 : weekday;
}

// Parse the five original fields once for validation, a fixed-field view, or the wall-clock search.
function parseCronExpressionFields(
    cronExpression: string,
    fields: CronFieldTextsType,
    dialect: CronDialectType,
): ParsedCronExpressionInterface {
    const [minuteField, hourField, dayOfMonthField, monthField, dayOfWeekField] = fields;

    // Day of month, which additionally accepts the L token for the last day of the month.
    // LW (last weekday) and nW (nearest weekday) are validated by cronExpressionIsValid but
    // are rejected here, matching cron-parser, which threw on both.
    let lastDayOfMonth = false;
    let dayOfMonth: CronFieldInterface;
    if(dayOfMonthField === 'L') {
        lastDayOfMonth = true;
        dayOfMonth = { values: new Set<number>(), wildcard: false };
    }
    else if(dayOfMonthField === 'LW' || /^\d+W$/.test(dayOfMonthField)) {
        if(dialect === 'Schedule')
            throw new InvalidCronExpression(
                `Invalid cron expression "${cronExpression}": the W day-of-month token is not supported.`,
            );
        const day = dayOfMonthField === 'LW' ? 1 : Number(dayOfMonthField.slice(0, -1));
        if(day < 1 || day > 31)
            throw new InvalidCronExpression(`Invalid cron field "${dayOfMonthField}": day must be 1 through 31.`);
        dayOfMonth = { values: new Set<number>(), wildcard: false };
    }
    else {
        dayOfMonth = cronFieldFromString(dayOfMonthField, 1, 31, dialect);
    }

    // Day of week, which additionally accepts nL (last given weekday) and n#m (mth given weekday).
    // A standalone L is rejected, matching cron-parser.
    const lastWeekdays = new Set<number>();
    const nthWeekdays: { weekday: number; nth: number }[] = [];
    const plainDayOfWeekParts: string[] = [];

    for(const subField of dayOfWeekField.split(',')) {
        const lastWeekdayMatch = /^(\d+)L$/.exec(subField);
        const nthWeekdayMatch = /^(\d+)#(\d+)$/.exec(subField);

        if(
            dialect === 'Trigger' &&
            dayOfWeekField !== subField &&
            (subField === 'L' || lastWeekdayMatch || nthWeekdayMatch)
        ) {
            throw new InvalidCronExpression(
                `Invalid cron field "${dayOfWeekField}": a trigger weekday modifier must stand alone.`,
            );
        }
        if(subField === 'L') {
            if(dialect === 'Trigger') continue;
            throw new InvalidCronExpression(
                `Invalid cron expression "${cronExpression}": a standalone L is not a valid day of week.`,
            );
        }
        else if(lastWeekdayMatch) {
            lastWeekdays.add(normalizeWeekday(Number(lastWeekdayMatch[1]), cronExpression));
        }
        else if(nthWeekdayMatch) {
            const nth = Number(nthWeekdayMatch[2]);
            if(nth < 1 || nth > 5) {
                throw new InvalidCronExpression(
                    `Invalid cron expression "${cronExpression}": nth occurrence must be 1 through 5.`,
                );
            }
            nthWeekdays.push({ weekday: normalizeWeekday(Number(nthWeekdayMatch[1]), cronExpression), nth });
        }
        else {
            plainDayOfWeekParts.push(subField);
        }
    }

    // Only parse the plain portion when there is one, so "5L" alone does not read as an empty field
    const plainDayOfWeek =
        plainDayOfWeekParts.length > 0
            ? cronFieldFromString(plainDayOfWeekParts.join(','), 0, 7, dialect)
            : { values: new Set<number>(), wildcard: false };

    // Cron writes Sunday as both 0 and 7, while Date.getUTCDay only ever returns 0
    const dayOfWeekValues = new Set<number>();
    for(const value of plainDayOfWeek.values) {
        dayOfWeekValues.add(value === 7 ? 0 : value);
    }

    return {
        minute: cronFieldFromString(minuteField, 0, 59, dialect),
        hour: cronFieldFromString(hourField, 0, 23, dialect),
        dayOfMonth: { ...dayOfMonth, lastDayOfMonth },
        month: cronFieldFromString(monthField, 1, 12, dialect),
        dayOfWeek: {
            values: dayOfWeekValues,
            wildcard: plainDayOfWeek.wildcard,
            lastWeekdays,
            nthWeekdays,
        },
    };
}

// Returns the original fields when they form a valid trigger schedule. A configured trigger and a
// date to evaluate differ on empty input and the W and standalone L calendar tokens.
function validCronFieldTexts(expression: string): CronFieldTextsType | null {
    try {
        const fields = cronFieldTexts(expression);
        parseCronExpressionFields(expression, fields, 'Trigger');
        return fields;
    }
    catch(error) {
        if(error instanceof InvalidCronExpression) return null;
        throw error;
    }
}

export function cronExpressionIsValid(cronExpression: string): boolean {
    return cronExpression === CronAnyTrigger || validCronFieldTexts(cronExpression) !== null;
}

// A compact view for fixed schedules. A step or a nonnumeric token is shown as a wildcard; a list,
// range, or numeric calendar modifier shows its leading number. The full expression stays in raw.
export function parseCronExpression(expression: string): CronExpressionInterface | null {
    const fields = validCronFieldTexts(expression);
    if(fields === null) return null;
    function fixedValue(field: string): number | '*' {
        if(field.includes('/')) return '*';
        const number = Number.parseInt(field, 10);
        return Number.isNaN(number) ? '*' : number;
    }
    return {
        minute: fixedValue(fields[0]),
        hour: fixedValue(fields[1]),
        dayOfMonth: fixedValue(fields[2]),
        month: fixedValue(fields[3]),
        dayOfWeek: fixedValue(fields[4]),
        raw: expression.trim(),
    };
}

export interface CronOccurrencesOptions {
    // Round each returned date down to its UTC hour.
    floorToHour?: boolean;
    // The most dates to return. Defaults to 10,000.
    maximumOccurrences?: number;
}

// Lists a fixed daily, weekly or monthly UTC schedule inside the inclusive bounds. Filtering uses the
// scheduled minute before an optional floor to its hour. Other schedule shapes give an empty list.
// A monthly cursor follows Date's UTC month rollover when a month lacks the requested day.
export function getNextCronOccurrences(
    expression: string,
    startTime: Date,
    endTime: Date,
    options?: CronOccurrencesOptions,
): Date[] {
    const parsed = parseCronExpression(expression);
    if(
        parsed === null ||
        typeof parsed.hour !== 'number' ||
        typeof parsed.minute !== 'number' ||
        parsed.month !== '*' ||
        (parsed.dayOfMonth !== '*' && parsed.dayOfWeek !== '*')
    )
        return [];
    const { dayOfWeek, dayOfMonth } = parsed;
    const cursor = new Date(startTime);
    if(typeof dayOfMonth === 'number') cursor.setUTCDate(dayOfMonth);
    cursor.setUTCHours(parsed.hour, parsed.minute, 0, 0);
    if(typeof dayOfWeek === 'number') {
        cursor.setUTCDate(cursor.getUTCDate() + ((dayOfWeek - cursor.getUTCDay() + 7) % 7));
    }
    function advance(): void {
        if(typeof dayOfMonth === 'number') {
            cursor.setUTCMonth(cursor.getUTCMonth() + 1);
            cursor.setUTCDate(dayOfMonth);
        }
        else {
            cursor.setUTCDate(cursor.getUTCDate() + (typeof dayOfWeek === 'number' ? 7 : 1));
        }
    }
    if(cursor.getTime() < startTime.getTime()) advance();
    const maximumOccurrences = options?.maximumOccurrences ?? 10000;
    const dates: Date[] = [];
    while(cursor.getTime() <= endTime.getTime() && dates.length < maximumOccurrences) {
        const occurrence = new Date(cursor);
        if(options?.floorToHour) occurrence.setUTCMinutes(0, 0, 0);
        dates.push(occurrence);
        advance();
    }
    return dates;
}

// Number of days in a month, using UTC arithmetic so no local time zone leaks in.
function daysInMonth(year: number, month: number): number {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// Day of the week (0 for Sunday) for a wall-clock calendar date, computed with UTC arithmetic.
function weekdayForDate(year: number, month: number, day: number): number {
    return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * Decides whether a candidate wall-clock time satisfies every field of a cron expression.
 *
 * The day-of-month and day-of-week fields follow the standard cron rule: when both are
 * restricted the match is a union (either one firing is enough), and when either is a
 * wildcard only the other one constrains the day.
 *
 * @param {ParsedCronExpressionInterface} parsedCronExpression - The parsed matchers
 * @param {WallClockTimeInterface} wallClockTime - The candidate time to test
 * @returns {boolean} True when the expression fires at this wall-clock time
 */
function wallClockTimeMatchesCronExpression(
    parsedCronExpression: ParsedCronExpressionInterface,
    wallClockTime: WallClockTimeInterface,
): boolean {
    if(!parsedCronExpression.minute.values.has(wallClockTime.minute)) return false;
    if(!parsedCronExpression.hour.values.has(wallClockTime.hour)) return false;
    if(!parsedCronExpression.month.values.has(wallClockTime.month)) return false;

    const weekday = weekdayForDate(wallClockTime.year, wallClockTime.month, wallClockTime.day);
    const lastDay = daysInMonth(wallClockTime.year, wallClockTime.month);

    // Whether the day-of-month field constrains anything at all
    const dayOfMonthRestricted =
        parsedCronExpression.dayOfMonth.lastDayOfMonth || !parsedCronExpression.dayOfMonth.wildcard;
    const dayOfMonthMatches = parsedCronExpression.dayOfMonth.lastDayOfMonth
        ? wallClockTime.day === lastDay
        : parsedCronExpression.dayOfMonth.wildcard || parsedCronExpression.dayOfMonth.values.has(wallClockTime.day);

    // Whether the day-of-week field constrains anything at all
    const dayOfWeekRestricted =
        parsedCronExpression.dayOfWeek.lastWeekdays.size > 0 ||
        parsedCronExpression.dayOfWeek.nthWeekdays.length > 0 ||
        !parsedCronExpression.dayOfWeek.wildcard;

    let dayOfWeekMatches = parsedCronExpression.dayOfWeek.values.has(weekday);

    // nL fires only when the date is the final occurrence of that weekday in the month,
    // which is true exactly when there is no room for another one seven days later
    if(!dayOfWeekMatches && parsedCronExpression.dayOfWeek.lastWeekdays.has(weekday)) {
        dayOfWeekMatches = wallClockTime.day + 7 > lastDay;
    }

    // n#m fires on the mth occurrence of that weekday, so days 1-7 are the first, 8-14 the second
    if(!dayOfWeekMatches) {
        const occurrence = Math.floor((wallClockTime.day - 1) / 7) + 1;
        dayOfWeekMatches = parsedCronExpression.dayOfWeek.nthWeekdays.some(function(nthWeekday) {
            return nthWeekday.weekday === weekday && nthWeekday.nth === occurrence;
        });
    }

    if(!dayOfWeekRestricted) return dayOfMonthMatches;
    if(!dayOfMonthRestricted) return dayOfWeekMatches;

    // Both restricted, so either one firing is enough
    return dayOfMonthMatches || dayOfWeekMatches;
}

/*
 * Formatter cache, because constructing an Intl.DateTimeFormat is the expensive part and the
 * scheduler asks for the same handful of time zones over and over.
 */
const wallClockFormatters = new Map<string, Intl.DateTimeFormat>();

// Returns a cached formatter that renders an instant as numeric wall-clock parts in a time zone.
function wallClockFormatterForTimeZone(timeZone: string): Intl.DateTimeFormat {
    const cached = wallClockFormatters.get(timeZone);
    if(cached) return cached;

    let formatter: Intl.DateTimeFormat;
    try {
        formatter = new Intl.DateTimeFormat('en-US', {
            timeZone,
            hourCycle: 'h23',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            era: 'short',
        });
    }
    catch(error) {
        // Intl says a time zone it doesn't know with a RangeError, and its constructor is all the try holds.
        if(error instanceof RangeError) {
            throw new Error(`Invalid time zone "${timeZone}".`, { cause: error });
        }
        throw error;
    }

    wallClockFormatters.set(timeZone, formatter);
    return formatter;
}

/**
 * Reads the wall-clock time a time zone was showing at a given instant.
 *
 * Intl is the only dependency-free way to reach the IANA time zone database from both
 * workerd and Node, so every offset question in this file routes through it.
 *
 * @param {number} timestamp - Milliseconds since the epoch
 * @param {string} timeZone - IANA time zone identifier, or UTC
 * @returns {WallClockTimeInterface} The wall-clock fields that time zone was showing
 *
 * @example
 * wallClockTimeFromTimestamp(Date.UTC(2023, 5, 15, 14, 30), 'America/New_York')
 * // { year: 2023, month: 6, day: 15, hour: 10, minute: 30 }
 */
function wallClockTimeFromTimestamp(timestamp: number, timeZone: string): WallClockTimeInterface {
    const parts = wallClockFormatterForTimeZone(timeZone).formatToParts(new Date(timestamp));

    const partValues: Record<string, string> = {};
    for(const part of parts) {
        partValues[part.type] = part.value;
    }

    // Years before year 1 come back as a BC era, which has to flip the sign to stay comparable
    const year = Number(partValues.year);

    return {
        year: partValues.era === 'BC' ? -(year - 1) : year,
        month: Number(partValues.month),
        day: Number(partValues.day),
        hour: Number(partValues.hour),
        minute: Number(partValues.minute),
    };
}

// The offset in milliseconds that a time zone was applying at a given instant (positive east of UTC).
function timeZoneOffsetAtTimestamp(timestamp: number, timeZone: string): number {
    const wallClockTime = wallClockTimeFromTimestamp(timestamp, timeZone);
    const asIfUtc = Date.UTC(
        wallClockTime.year,
        wallClockTime.month - 1,
        wallClockTime.day,
        wallClockTime.hour,
        wallClockTime.minute,
    );
    // The formatter drops sub-minute precision, so compare against the minute the input landed in
    const flooredTimestamp = Math.floor(timestamp / 60000) * 60000;
    return asIfUtc - flooredTimestamp;
}

/**
 * Converts a wall-clock time in a time zone back into an absolute instant.
 *
 * The inversion is not a straight subtraction because the offset itself depends on the
 * instant being solved for. Probing the offset well before, at, and well after the naive
 * instant produces every candidate, since no time zone shifts by more than fourteen hours.
 *
 * Returns every instant whose wall clock reads exactly the requested time. A normal time
 * yields one, an ambiguous time on fall back yields two, and a nonexistent time inside a
 * spring-forward gap yields none.
 *
 * @param {WallClockTimeInterface} wallClockTime - The wall-clock time to resolve
 * @param {string} timeZone - IANA time zone identifier, or UTC
 * @returns {number[]} Matching instants in ascending order, empty when the time does not exist
 */
function timestampsFromWallClockTime(wallClockTime: WallClockTimeInterface, timeZone: string): number[] {
    const naiveTimestamp = Date.UTC(
        wallClockTime.year,
        wallClockTime.month - 1,
        wallClockTime.day,
        wallClockTime.hour,
        wallClockTime.minute,
    );

    // Fourteen hours covers the widest offset any zone has ever used, so probing at that
    // distance on both sides catches every offset that could apply to this wall-clock time
    const probeDistance = 14 * 60 * 60 * 1000;
    const candidates = new Set<number>();
    for(const probe of [naiveTimestamp - probeDistance, naiveTimestamp, naiveTimestamp + probeDistance]) {
        candidates.add(naiveTimestamp - timeZoneOffsetAtTimestamp(probe, timeZone));
    }

    // Keep only the candidates that actually read back as the requested wall-clock time
    const matching: number[] = [];
    for(const candidate of candidates) {
        const readBack = wallClockTimeFromTimestamp(candidate, timeZone);
        if(
            readBack.year === wallClockTime.year &&
            readBack.month === wallClockTime.month &&
            readBack.day === wallClockTime.day &&
            readBack.hour === wallClockTime.hour &&
            readBack.minute === wallClockTime.minute
        ) {
            matching.push(candidate);
        }
    }

    return matching.sort(function(first, second) {
        return first - second;
    });
}

/**
 * Resolves a wall-clock time to the instant a cron job should fire at.
 *
 * Ambiguous times (fall back, where 01:30 happens twice) resolve to the first pass, so a
 * job pinned to that hour fires once rather than twice. Nonexistent times (spring forward,
 * where 02:30 never happens) resolve to the instant the clock reached after the jump, so a
 * job pinned to that hour still fires that day. Both match what cron-parser did.
 *
 * @param {WallClockTimeInterface} wallClockTime - The wall-clock time to resolve
 * @param {string} timeZone - IANA time zone identifier, or UTC
 * @returns {number} Milliseconds since the epoch
 */
function timestampFromWallClockTime(wallClockTime: WallClockTimeInterface, timeZone: string): number {
    const [firstMatchingTimestamp] = timestampsFromWallClockTime(wallClockTime, timeZone);
    if(firstMatchingTimestamp !== undefined) return firstMatchingTimestamp;

    // The wall-clock time fell inside a spring-forward gap, so roll to the end of the gap,
    // which is the latest of the candidate instants
    const naiveTimestamp = Date.UTC(
        wallClockTime.year,
        wallClockTime.month - 1,
        wallClockTime.day,
        wallClockTime.hour,
        wallClockTime.minute,
    );
    const probeDistance = 14 * 60 * 60 * 1000;
    let gapEnd = Number.NEGATIVE_INFINITY;
    for(const probe of [naiveTimestamp - probeDistance, naiveTimestamp, naiveTimestamp + probeDistance]) {
        gapEnd = Math.max(gapEnd, naiveTimestamp - timeZoneOffsetAtTimestamp(probe, timeZone));
    }
    return gapEnd;
}

// Advances a wall-clock time by one minute, rolling over hours, days, months, and years.
function nextWallClockMinute(wallClockTime: WallClockTimeInterface): WallClockTimeInterface {
    let { year, month, day, hour, minute } = wallClockTime;

    minute += 1;
    if(minute > 59) {
        minute = 0;
        hour += 1;
    }
    if(hour > 23) {
        hour = 0;
        day += 1;
    }
    if(day > daysInMonth(year, month)) {
        day = 1;
        month += 1;
    }
    if(month > 12) {
        month = 1;
        year += 1;
    }

    return { year, month, day, hour, minute };
}

// Advances a wall-clock time to 00:00 on the first day of the following month.
function nextWallClockMonth(wallClockTime: WallClockTimeInterface): WallClockTimeInterface {
    const month = wallClockTime.month === 12 ? 1 : wallClockTime.month + 1;
    const year = wallClockTime.month === 12 ? wallClockTime.year + 1 : wallClockTime.year;
    return { year, month, day: 1, hour: 0, minute: 0 };
}

// Advances a wall-clock time to 00:00 on the following day.
function nextWallClockDay(wallClockTime: WallClockTimeInterface): WallClockTimeInterface {
    const rolled = nextWallClockMinute({ ...wallClockTime, hour: 23, minute: 59 });
    return { ...rolled, hour: 0, minute: 0 };
}

// Advances a wall-clock time to the top of the following hour.
function nextWallClockHour(wallClockTime: WallClockTimeInterface): WallClockTimeInterface {
    const rolled = nextWallClockMinute({ ...wallClockTime, minute: 59 });
    return { ...rolled, minute: 0 };
}

/**
 * Decides whether a local day begins inside a daylight saving time gap.
 *
 * A handful of zones (Havana, Cairo, Santiago, Lord Howe) spring forward at midnight rather
 * than in the small hours, so the day has no 00:00 at all. cron-parser skipped such a day
 * outright instead of rolling the missing hour forward, and this reproduces that.
 *
 * @param {WallClockTimeInterface} wallClockTime - Any wall-clock time on the day in question
 * @param {string} timeZone - IANA time zone identifier, or UTC
 * @returns {boolean} True when midnight does not exist on that local day
 */
function wallClockDayStartsInAGap(wallClockTime: WallClockTimeInterface, timeZone: string): boolean {
    const midnight = { ...wallClockTime, hour: 0, minute: 0 };
    return timestampsFromWallClockTime(midnight, timeZone).length === 0;
}

/*
 * How many candidate minutes to consider before giving up.
 *
 * The wall-clock search skips whole months, days, and hours that cannot match, so this is a
 * ceiling on pathological expressions rather than a real iteration count. Five thousand steps
 * covers an expression like "0 0 29 2 *", which has to walk forward four years to reach a leap day.
 */
const maximumCronSearchSteps = 5000;

/*
 * How many absolute-timeline steps to consider when the hour field is a wildcard.
 *
 * That walk reads the local wall clock at each step, so it cannot pre-compute skips the way the
 * wall-clock walk does, but it does jump over days and hours the expression rules out. Ten
 * thousand steps covers an expression like "0 * 29 2 *", which walks four years of skipped days
 * to reach a leap day.
 */
const maximumCronMinuteSteps = 10000;

/**
 * Computes the next time a cron expression fires strictly after a given instant.
 *
 * The expression is evaluated against the given time zone's wall clock, so `0 9 * * *` in
 * America/New_York means 9am in New York across both halves of the year rather than a fixed
 * UTC offset.
 *
 * Supports the standard 5-field grammar (wildcards, comma lists, ranges, steps, and range
 * plus step) along with `L` in the day-of-month field and `nL` / `n#m` in the day-of-week
 * field. The `LW` and `nW` day-of-month tokens are rejected.
 *
 * Daylight saving time is handled by choosing the walk that matches the expression's intent:
 *
 * - A wildcard hour field means "every hour on the real timeline", so the search walks
 *   absolute minutes. Through a fall-back it fires on both passes of the repeated hour, and
 *   through a spring forward it never sees the hour that did not happen.
 * - A restricted hour field pins a wall-clock hour, so the search walks the wall clock. A
 *   repeated hour fires once, and an hour swallowed by a spring forward rolls to the instant
 *   the clock reached after the jump.
 *
 * Both behaviors match what cron-parser did.
 *
 * @param {string} cronExpression - A 5-field cron expression
 * @param {number | Date} now - The instant to search forward from, exclusive
 * @param {string} [timeZone] - IANA time zone identifier, defaulting to UTC
 * @returns {Date} The next instant the expression fires
 * @throws {Error} When the expression or time zone is invalid, or nothing matches within the search horizon
 *
 * @example
 * dateFromCronExpression('30 9 * * *', new Date('2023-06-15T14:30:25Z'))
 * // 2023-06-16T09:30:00.000Z
 *
 * @example
 * dateFromCronExpression('0 9 * * *', new Date('2023-06-15T14:30:25Z'), 'America/New_York')
 * // 2023-06-16T13:00:00.000Z (9am eastern daylight time)
 */
export function dateFromCronExpression(cronExpression: string, now: number | Date, timeZone?: string): Date {
    // An unset schedule fires every minute, as cron-parser did.
    const expression = cronExpression.trim() === '' ? CronEveryMinute : cronExpression;
    const parsedCronExpression = parseCronExpressionFields(cronExpression, cronFieldTexts(expression), 'Schedule');
    const resolvedTimeZone = timeZone ?? 'UTC';

    // Validate the time zone up front so a bad one throws here rather than mid-search
    wallClockFormatterForTimeZone(resolvedTimeZone);

    const startTimestamp = typeof now === 'number' ? now : now.getTime();
    if(!Number.isFinite(startTimestamp)) throw new Error('Invalid start time for cron expression.');

    // Cron has minute resolution, so the search starts at the minute after the one containing now.
    // Flooring first means a `now` already sitting exactly on a firing minute moves past it,
    // which is what "next" means for a scheduler that just ran.
    const flooredStartTimestamp = Math.floor(startTimestamp / 60000) * 60000;

    // Any hour and minute the expression accepts, used to test a candidate day on its own
    const firstAcceptedHourForDayTest = Assert.exists(
        parsedCronExpression.hour.values.values().next().value,
        'Parsing throws on a field that matches nothing, so the hour field holds at least one value.',
    );
    const firstAcceptedMinuteForDayTest = Assert.exists(
        parsedCronExpression.minute.values.values().next().value,
        'Parsing throws on a field that matches nothing, so the minute field holds at least one value.',
    );

    if(parsedCronExpression.hour.wildcard) {
        let timestamp = flooredStartTimestamp + 60000;
        for(let step = 0; step < maximumCronMinuteSteps; step += 1) {
            const wallClockTime = wallClockTimeFromTimestamp(timestamp, resolvedTimeZone);

            if(wallClockTimeMatchesCronExpression(parsedCronExpression, wallClockTime)) {
                return new Date(timestamp);
            }

            /*
             * Jump over stretches that cannot match instead of testing every minute. A day is
             * only ever skipped whole, so a jump to its final minute is safe even though the
             * local offset may shift inside it, and the loop re-reads the wall clock afterwards.
             * Without this an expression like "0 * 1 1 *" would read the wall clock a minute at
             * a time for most of a year.
             */
            const dayIsPossible = wallClockTimeMatchesCronExpression(parsedCronExpression, {
                ...wallClockTime,
                hour: firstAcceptedHourForDayTest,
                minute: firstAcceptedMinuteForDayTest,
            });
            if(!dayIsPossible) {
                /*
                 * Jump to the start of the next local day. Computing it from the wall clock
                 * rather than adding a fixed number of minutes matters, because a day containing
                 * a daylight saving transition is 23 or 25 hours long, and assuming 24 would
                 * either overshoot the next day's first matching minute or stall inside this one.
                 */
                const nextDayStart = timestampFromWallClockTime(nextWallClockDay(wallClockTime), resolvedTimeZone);
                // Step back one minute so the shared step below lands exactly on the day start
                timestamp = Math.max(timestamp, nextDayStart - 60000);
            }
            else {
                /*
                 * Advance to the minute before the next one the minute field accepts, or to the
                 * end of the hour when none is left. Stopping one minute short lets the shared
                 * step below land exactly on the candidate.
                 */
                let nextAcceptedMinute = 60;
                for(const minute of parsedCronExpression.minute.values) {
                    if(minute > wallClockTime.minute && minute < nextAcceptedMinute) nextAcceptedMinute = minute;
                }
                timestamp += (nextAcceptedMinute - 1 - wallClockTime.minute) * 60000;
            }

            timestamp += 60000;
        }
        throw new Error(`Cron expression "${cronExpression}" has no occurrence within the search horizon.`);
    }

    let candidate = nextWallClockMinute(wallClockTimeFromTimestamp(flooredStartTimestamp, resolvedTimeZone));

    for(let step = 0; step < maximumCronSearchSteps; step += 1) {
        // Skip whole months the expression can never match
        if(!parsedCronExpression.month.values.has(candidate.month)) {
            candidate = nextWallClockMonth(candidate);
            continue;
        }

        // Skip whole days the day-of-month and day-of-week fields rule out
        if(
            !wallClockTimeMatchesCronExpression(parsedCronExpression, {
                ...candidate,
                hour: firstAcceptedHourForDayTest,
                minute: firstAcceptedMinuteForDayTest,
            })
        ) {
            candidate = nextWallClockDay(candidate);
            continue;
        }

        // Skip whole hours the hour field rules out
        if(!parsedCronExpression.hour.values.has(candidate.hour)) {
            candidate = nextWallClockHour(candidate);
            continue;
        }

        if(wallClockTimeMatchesCronExpression(parsedCronExpression, candidate)) {
            // An ambiguous time on fall back fires on its first pass only
            const [firstMatchingTimestamp] = timestampsFromWallClockTime(candidate, resolvedTimeZone);

            if(firstMatchingTimestamp !== undefined) {
                if(firstMatchingTimestamp > startTimestamp) return new Date(firstMatchingTimestamp);
            }
            else if(!wallClockDayStartsInAGap(candidate, resolvedTimeZone)) {
                /*
                 * The wall-clock time fell inside a spring-forward gap. When the gap opens later
                 * in the day the job rolls forward to the instant the clock reached after the
                 * jump, so it still fires. When the gap opens at midnight the whole local day is
                 * skipped instead, because there is no midnight to count the day's hours from.
                 * Both behaviors match what cron-parser did.
                 */
                const timestamp = timestampFromWallClockTime(candidate, resolvedTimeZone);
                if(timestamp > startTimestamp) return new Date(timestamp);
            }
        }

        candidate = nextWallClockMinute(candidate);
    }

    throw new Error(`Cron expression "${cronExpression}" has no occurrence within the search horizon.`);
}
