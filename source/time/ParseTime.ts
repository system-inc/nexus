/*
 * Reading a moment out of something that is not yet a Date.
 *
 * The inverse of `FormatTime`, and separate from it because parsing untrusted input and rendering
 * a known value fail in opposite directions: one returns null, the other never does.
 */

// ================================================================================================
// Date Parsing
// ================================================================================================
/**
 * Parses a timestamp as UTC. Accepts:
 *   - ISO 8601 strings (`2026-04-23T08:10:32Z`)
 *   - Space-separated SQL-style strings (`2026-04-23 08:10:32[.ffffff]`),
 *     which the native `Date` constructor would otherwise parse as *local*
 *     time and shift by the local offset
 *   - Numeric epochs as `number` or all-digit string, seconds vs.
 *     milliseconds chosen by magnitude (`< 1e12` → seconds, `>= 1e12` → ms).
 *     Stripe and a lot of REST APIs emit epoch seconds as plain ints, so
 *     `nextBillingAt: 1779454800` reaches the client without a string form.
 *
 * Returns `null` for empty/invalid input.
 *
 * @example
 * parseUtcTimestamp('2026-04-23 08:10:32.962000')
 * // → Date representing 2026-04-23T08:10:32.962Z
 * parseUtcTimestamp(1779454800)
 * // → Date representing 2026-05-22T17:00:00.000Z (seconds)
 * parseUtcTimestamp(1779454800000)
 * // → same instant (milliseconds)
 */
export function parseUtcTimestamp(value: string | number | null | undefined): Date | null {
    if(value === null || value === undefined || value === '') return null;

    if(typeof value === 'number' || /^-?\d+$/.test(value)) {
        const numeric = typeof value === 'number' ? value : Number(value);
        if(!Number.isFinite(numeric)) return null;
        /*
         * `>= 1e12` → milliseconds, smaller → seconds. The crossover sits
         * between any plausible epoch-seconds value (10-digit ≈ today,
         * 11-digit ≈ year 5138) and any plausible epoch-milliseconds value
         * (13-digit ≈ today). Anything past it is too far in the future to
         * mistake for seconds in practice.
         */
        const milliseconds = Math.abs(numeric) >= 1e12 ? numeric : numeric * 1000;
        const date = new Date(milliseconds);
        return isNaN(date.getTime()) ? null : date;
    }

    // Space-separated SQL-style timestamps are assumed UTC. MySQL, Postgres,
    // SQLite, and PlanetScale all serialize `datetime`/`timestamp` columns
    // this way when the stored value is UTC.
    const spaceSeparatedUtcPattern = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/;
    const normalized = spaceSeparatedUtcPattern.test(value) ? value.replace(' ', 'T') + 'Z' : value;

    const date = new Date(normalized);
    return isNaN(date.getTime()) ? null : date;
}
