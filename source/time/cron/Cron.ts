/*
 * Cron expression parsing and occurrence math.
 *
 * Pure date arithmetic over the 5-field cron grammar, with no localization, formatting, or UI
 * dependency, so it runs the same from a scheduler, a script, or a worker. Turning an expression into
 * readable prose is a separate, locale-aware concern layered on top.
 *
 * Expressions are interpreted as UTC.
 */

// Common cron expression presets
export const CronPresets = [
    { translationKey: 'scheduleCronPresetEvery15Minutes', label: 'Every 15 minutes', expression: '*/15 * * * *' },
    { translationKey: 'scheduleCronPresetEveryHour', label: 'Every hour', expression: '0 * * * *' },
    { translationKey: 'scheduleCronPresetDailyAtMidnight', label: 'Daily at midnight', expression: '0 0 * * *' },
    { translationKey: 'scheduleCronPresetWeeklyOnMonday', label: 'Weekly on Monday', expression: '0 9 * * 1' },
    { translationKey: 'scheduleCronPresetFirstOfTheMonth', label: 'First of the month', expression: '0 9 1 * *' },
];

// Interface - CronExpressionInterface
// Represents the parsed fields of a 5-part cron expression
// Each field is either a specific number or '*' (wildcard)
export interface CronExpressionInterface {
    minute: number | '*';
    hour: number | '*';
    dayOfMonth: number | '*';
    month: number | '*';
    dayOfWeek: number | '*';
    raw: string; // The original expression
}

/**
 * Parses a 5-part cron expression into its individual fields.
 * Returns null if the expression is not a valid 5-part cron string.
 * Note: Step values like "every N" syntax are returned as '*' -- only fixed numeric values are parsed.
 *
 * @param {string} cronExpression - The cron expression (minute hour day-of-month month day-of-week)
 * @returns {CronExpressionInterface | null} The parsed fields, or null if invalid
 *
 * @example
 * parseCronExpression("57 8 * * *")  // { minute: 57, hour: 8, dayOfMonth: '*', month: '*', dayOfWeek: '*', raw: '57 8 * * *' }
 * parseCronExpression("0 9 * * 1")   // { minute: 0, hour: 9, dayOfMonth: '*', month: '*', dayOfWeek: 1, raw: '0 9 * * 1' }
 * parseCronExpression("bad")         // null
 */
export function parseCronExpression(cronExpression: string): CronExpressionInterface | null {
    const parts = cronExpression.trim().split(/\s+/);
    if(parts.length !== 5) return null;

    function parseField(field: string | undefined): number | '*' {
        if(!field || field === '*') return '*';
        // Step values like */15 are treated as wildcards
        if(field.includes('/')) return '*';
        const value = parseInt(field, 10);
        return isNaN(value) ? '*' : value;
    }

    return {
        minute: parseField(parts[0]),
        hour: parseField(parts[1]),
        dayOfMonth: parseField(parts[2]),
        month: parseField(parts[3]),
        dayOfWeek: parseField(parts[4]),
        raw: cronExpression.trim(),
    };
}

// Interface - CronOccurrencesOptions
export interface CronOccurrencesOptions {
    // When true, each occurrence is floored to the start of its hour (default: false)
    floorToHour?: boolean;
    // Maximum number of occurrences to return (default: 10000, safety limit)
    maximumOccurrences?: number;
}

/**
 * Generates all future UTC timestamps matching a cron expression within a time range.
 * Currently supports fixed daily schedules (specific minute and hour with wildcard day/month/weekday)
 * and fixed weekly schedules (specific minute, hour, and day of week).
 *
 * Cron expressions are interpreted as UTC times.
 *
 * @param {string} expression - The cron expression
 * @param {Date} startTime - Start of the range (inclusive)
 * @param {Date} endTime - End of the range (inclusive)
 * @param {CronOccurrencesOptions} options - Optional configuration
 * @returns {Date[]} Array of matching UTC timestamps
 *
 * @example
 * // Daily at 8:57 UTC, floored to hour buckets
 * getNextCronOccurrences("57 8 * * *", new Date('2026-03-01'), new Date('2026-03-05'), { floorToHour: true })
 * // Returns: [2026-03-01T08:00Z, 2026-03-02T08:00Z, 2026-03-03T08:00Z, 2026-03-04T08:00Z, 2026-03-05T08:00Z]
 */
export function getNextCronOccurrences(
    expression: string,
    startTime: Date,
    endTime: Date,
    options?: CronOccurrencesOptions,
): Date[] {
    const cronExpression = parseCronExpression(expression);
    if(!cronExpression) return [];

    const floorToHour = options?.floorToHour ?? false;
    const maximumOccurrences = options?.maximumOccurrences ?? 10000;
    const results: Date[] = [];

    const startInMilliseconds = startTime.getTime();
    const endInMilliseconds = endTime.getTime();

    // Daily schedule: specific minute and hour, wildcard day/month/weekday
    if(
        typeof cronExpression.minute === 'number' &&
        typeof cronExpression.hour === 'number' &&
        cronExpression.dayOfMonth === '*' &&
        cronExpression.month === '*' &&
        cronExpression.dayOfWeek === '*'
    ) {
        // Start from the first occurrence at or after startTime
        const cursor = new Date(startTime);
        cursor.setUTCHours(cronExpression.hour, cronExpression.minute, 0, 0);

        // If the cursor is before startTime, advance to the next day
        if(cursor.getTime() < startInMilliseconds) {
            cursor.setUTCDate(cursor.getUTCDate() + 1);
        }

        while(cursor.getTime() <= endInMilliseconds && results.length < maximumOccurrences) {
            const occurrence = new Date(cursor);
            if(floorToHour) {
                occurrence.setUTCMinutes(0, 0, 0);
            }
            results.push(occurrence);
            cursor.setUTCDate(cursor.getUTCDate() + 1);
        }

        return results;
    }

    // Weekly schedule: specific minute, hour, and day of week
    if(
        typeof cronExpression.minute === 'number' &&
        typeof cronExpression.hour === 'number' &&
        cronExpression.dayOfMonth === '*' &&
        cronExpression.month === '*' &&
        typeof cronExpression.dayOfWeek === 'number'
    ) {
        const cursor = new Date(startTime);
        cursor.setUTCHours(cronExpression.hour, cronExpression.minute, 0, 0);

        // Advance to the target day of week
        const currentDay = cursor.getUTCDay();
        let daysUntilTarget = (cronExpression.dayOfWeek - currentDay + 7) % 7;
        // If same day but time already passed, go to next week
        if(daysUntilTarget === 0 && cursor.getTime() < startInMilliseconds) {
            daysUntilTarget = 7;
        }
        cursor.setUTCDate(cursor.getUTCDate() + daysUntilTarget);

        while(cursor.getTime() <= endInMilliseconds && results.length < maximumOccurrences) {
            const occurrence = new Date(cursor);
            if(floorToHour) {
                occurrence.setUTCMinutes(0, 0, 0);
            }
            results.push(occurrence);
            cursor.setUTCDate(cursor.getUTCDate() + 7);
        }

        return results;
    }

    // Monthly schedule: specific minute, hour, and day of month
    if(
        typeof cronExpression.minute === 'number' &&
        typeof cronExpression.hour === 'number' &&
        typeof cronExpression.dayOfMonth === 'number' &&
        cronExpression.month === '*' &&
        cronExpression.dayOfWeek === '*'
    ) {
        const cursor = new Date(startTime);
        cursor.setUTCDate(cronExpression.dayOfMonth);
        cursor.setUTCHours(cronExpression.hour, cronExpression.minute, 0, 0);

        // If the cursor is before startTime, advance to the next month
        if(cursor.getTime() < startInMilliseconds) {
            cursor.setUTCMonth(cursor.getUTCMonth() + 1);
            cursor.setUTCDate(cronExpression.dayOfMonth);
        }

        while(cursor.getTime() <= endInMilliseconds && results.length < maximumOccurrences) {
            const occurrence = new Date(cursor);
            if(floorToHour) {
                occurrence.setUTCMinutes(0, 0, 0);
            }
            results.push(occurrence);
            cursor.setUTCMonth(cursor.getUTCMonth() + 1);
            cursor.setUTCDate(cronExpression.dayOfMonth);
        }

        return results;
    }

    // Unsupported cron pattern — return empty
    return results;
}
