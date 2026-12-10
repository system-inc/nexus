/*
 * A Cloudflare Worker's zone, as its environment hands it to the TimeZone capability: UTC. A Worker serves readers
 * everywhere from no place of its own, so outside a request it writes for none of them and says so in UTC, and a
 * request's work runs under its reader's zone with runWithTimeZone and timeZoneFixedAdapter (TimeZoneFixedAdapter.ts).
 * The runtime's own zone is UTC as well, but it is named here rather than read, so the answer never rests on it.
 */

// Dependencies - Nexus
import type { TimeZoneAdapterInterface } from '@nexus/source/time/TimeZone';

export const TimeZoneCloudflareWorkerAdapter: TimeZoneAdapterInterface = {
    current: function() {
        return 'UTC';
    },
};
