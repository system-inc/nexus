/*
 * The host's own zone, as Node's environment hands it to the TimeZone capability: the zone the machine is set to, which
 * Node reads from `TZ` when it is set. It is the reader's zone for a command line, whose reader owns the machine, and
 * the only place in Node's world that reads the host's zone; code asks TimeZone.current() in time/TimeZone.ts instead,
 * so a test's zone or a request's reaches it.
 */

// Dependencies - Nexus
import type { TimeZoneAdapterInterface } from '@nexus/source/time/TimeZone';

export const TimeZoneNativeAdapter: TimeZoneAdapterInterface = {
    current: function() {
        return Intl.DateTimeFormat().resolvedOptions().timeZone;
    },
};
