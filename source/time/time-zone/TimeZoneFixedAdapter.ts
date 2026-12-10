/*
 * A zone chosen by name rather than read from where the code runs: the test environment's UTC, the reader's zone a
 * server's request carries, or the zone one test case writes for, handed to work with runWithTimeZone.
 */

// Dependencies - Nexus
import type { TimeZoneAdapterInterface } from '@nexus/source/time/TimeZone';
import { TimeZone } from '@nexus/source/time/TimeZone';

/**
 * A zone that always answers timeZone. Throws when the host's time zone database doesn't know timeZone, so a zone
 * misspelled, or sent by a browser that knows one the host doesn't, is refused where it is chosen rather than where it
 * is first formatted with.
 *
 * @example
 * const date = runWithTimeZone(timeZoneFixedAdapter('Asia/Tokyo'), function() {
 *     return dateFull(moment);
 * });
 */
export function timeZoneFixedAdapter(timeZone: string): TimeZoneAdapterInterface {
    if(!TimeZone.isKnown(timeZone)) {
        throw new RangeError(
            `"${timeZone}" isn't a time zone this host knows; a zone is an IANA name, as 'America/Denver'`,
        );
    }
    return {
        current: function() {
            return timeZone;
        },
    };
}
