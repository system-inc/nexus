/*
 * The transport an HTTP request goes over: a fetch, as the Fetch API's. Fetching is a capability: the requests in
 * HttpRequest.ts ask through currentFetchable(), the fetch runWithFetchable handed the work, or NativeFetchable
 * (NativeFetchable.ts), the platform's own, outside every run, so a test can run its work against a fetch that answers
 * without the network, and a host without a fetch of its own can be handed one.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { NativeFetchable } from '@nexus/source/protocols/http/NativeFetchable';

export interface FetchableInterface {
    fetch: (input: Request | string | URL, initial?: RequestInit) => Promise<Response>;
}

const fetchables = defineCapability<FetchableInterface>('Fetchable', function() {
    return NativeFetchable;
});

// The fetch this work was handed, the innermost when runs are nested, or the platform's own outside every run.
export function currentFetchable(): FetchableInterface {
    return fetchables.current();
}

// Runs work, and everything it awaits or schedules, against fetchable, answering what work answers.
export function runWithFetchable<Result>(fetchable: FetchableInterface, work: () => Result): Result {
    return fetchables.runWith(fetchable, work);
}
