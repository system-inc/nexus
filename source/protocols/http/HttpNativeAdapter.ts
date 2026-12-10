/*
 * The platform's own fetch, which Node, browsers and Workers all provide: the adapter every Http request asks through
 * outside every run of runWithHttp (protocols/Http.ts). It reads globalThis.fetch at each call rather than once as this
 * loads, so a host that sets its fetch after nexus has loaded is asked through all the same.
 */

// Dependencies - Nexus
import type { HttpAdapterInterface } from '@nexus/source/protocols/Http';

export const HttpNativeAdapter: HttpAdapterInterface = {
    fetch: function(input, initial) {
        return globalThis.fetch(input, initial);
    },
};
