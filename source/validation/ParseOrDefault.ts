// Readers of an unknown value that never throw: each parses the value as one type, or falls back to what it is
// given, so a row or a query string read from outside the program becomes a typed value in one call.

/**
 * Parses an unknown value as a number, or returns the default.
 * A number that is not NaN is itself, and a string is read with `parseFloat`; anything else is the default.
 *
 * @param value - The value to parse
 * @param defaultValue - The default value to return if parsing fails
 * @returns The parsed number or the default value
 */
export function parseNumberOrDefault(value: unknown, defaultValue: number): number {
    if(value === null || value === undefined) {
        return defaultValue;
    }
    if(typeof value === 'number') {
        return isNaN(value) ? defaultValue : value;
    }
    if(typeof value === 'string') {
        const parsed = parseFloat(value);
        return isNaN(parsed) ? defaultValue : parsed;
    }
    return defaultValue;
}

/**
 * Parses an unknown value as an integer, or returns the default.
 * A number is floored, and a string is read with `parseInt` in base 10; anything else is the default.
 *
 * @param value - The value to parse
 * @param defaultValue - The default value to return if parsing fails
 * @returns The parsed integer or the default value
 */
export function parseIntegerOrDefault(value: unknown, defaultValue: number): number {
    if(value === null || value === undefined) {
        return defaultValue;
    }
    if(typeof value === 'number') {
        return isNaN(value) ? defaultValue : Math.floor(value);
    }
    if(typeof value === 'string') {
        const parsed = parseInt(value, 10);
        return isNaN(parsed) ? defaultValue : parsed;
    }
    return defaultValue;
}

/**
 * Parses an unknown value as a Date, or returns undefined.
 * Takes no default, so a caller supplies its own with `??`: `parseDateOrUndefined(row.createdAt) ?? new Date()`.
 *
 * @param value - The value to parse
 * @returns The parsed Date or undefined
 */
export function parseDateOrUndefined(value: unknown): Date | undefined {
    if(value === null || value === undefined) {
        return undefined;
    }
    if(value instanceof Date) {
        return isNaN(value.getTime()) ? undefined : value;
    }
    if(typeof value === 'string' || typeof value === 'number') {
        const date = new Date(value);
        return isNaN(date.getTime()) ? undefined : date;
    }
    return undefined;
}

/**
 * Reads an unknown value as a string, or returns the default.
 * Anything that is not already a string is the default; nothing is converted.
 *
 * @param value - The value to parse
 * @param defaultValue - The default value to return if parsing fails
 * @returns The string value or the default value
 */
export function parseStringOrDefault(value: unknown, defaultValue: string): string {
    if(value === null || value === undefined) {
        return defaultValue;
    }
    if(typeof value === 'string') {
        return value;
    }
    return defaultValue;
}

/**
 * Reads an unknown value as a string, or returns null.
 * Anything that is not already a string is null; nothing is converted.
 *
 * @param value - The value to parse
 * @returns The string value or null
 */
export function parseStringOrNull(value: unknown): string | null {
    if(value === null || value === undefined) {
        return null;
    }
    if(typeof value === 'string') {
        return value;
    }
    return null;
}

/**
 * Parses an unknown value as a boolean, or returns the default.
 * A boolean is itself, a number is true unless zero, and the strings "true", "false", "1" and "0" (in any case) are
 * read; anything else is the default.
 *
 * @param value - The value to parse
 * @param defaultValue - The default value to return if parsing fails
 * @returns The boolean value or the default value
 */
export function parseBooleanOrDefault(value: unknown, defaultValue: boolean): boolean {
    if(value === null || value === undefined) {
        return defaultValue;
    }
    if(typeof value === 'boolean') {
        return value;
    }
    if(typeof value === 'number') {
        return value !== 0;
    }
    if(typeof value === 'string') {
        const lower = value.toLowerCase();
        if(lower === 'true' || lower === '1') {
            return true;
        }
        if(lower === 'false' || lower === '0') {
            return false;
        }
    }
    return defaultValue;
}

/**
 * The member of a closed set of strings, an enum object or a list of its members, that equals a value, or the default.
 *
 * The member found is returned rather than the value itself, so the result carries the member's type with no cast.
 *
 * @param members - The enum object, or the list of members, to validate against
 * @param value - The value to parse
 * @param defaultValue - The default value to return if parsing fails
 * @returns The member or the default value
 *
 * @example
 * enumMemberOrDefault(['Lower', 'Higher'], 'Higher', 'Lower') // Returns "Higher"
 * enumMemberOrDefault(['Lower', 'Higher'], 'Sideways', 'Lower') // Returns "Lower"
 */
export function enumMemberOrDefault<T extends string>(
    members: Record<string, T> | readonly T[],
    value: unknown,
    defaultValue: T,
): T {
    return Object.values(members).find((member) => member === value) ?? defaultValue;
}
