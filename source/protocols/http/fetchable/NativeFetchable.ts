/*
 * The platform's own fetch, which Node, browsers and Workers all provide: the fetch every request in HttpRequest.ts
 * asks through outside every run of runWithFetchable. It reads globalThis.fetch at each call rather than once as this
 * loads, so a host that sets its fetch after nexus has loaded is asked through all the same.
 */

// Dependencies - Nexus
import type { FetchableInterface } from '@nexus/source/protocols/http/Fetchable';

export const NativeFetchable: FetchableInterface = {
    fetch: function(input, initial) {
        return globalThis.fetch(input, initial);
    },
};
