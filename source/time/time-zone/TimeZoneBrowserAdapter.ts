/*
 * The zone of the person reading a page, as the browser's environment hands it to the TimeZone capability: the zone
 * their device is set to, which the browser answers through Intl. It is the only place in a page that reads it; code
 * asks TimeZone.current() in time/TimeZone.ts instead.
 */

// Dependencies - Nexus
import type { TimeZoneAdapterInterface } from '@nexus/source/time/TimeZone';

export const TimeZoneBrowserAdapter: TimeZoneAdapterInterface = {
    current: function() {
        return Intl.DateTimeFormat().resolvedOptions().timeZone;
    },
};
