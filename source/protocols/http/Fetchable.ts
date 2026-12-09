/*
 * The transport an HTTP request goes over: a fetch, as the Fetch API's. Fetching is a capability: the requests in
 * HttpRequest.ts ask through currentFetchable(), the fetch runWithFetchable handed the work, or the entered
 * environment's (see environment/Environment.ts), NativeFetchable (NativeFetchable.ts), the platform's own, in each
 * one so far, outside every run, so a test can run its work against a fetch that answers
 * without the network, and a host without a fetch of its own can be handed one.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
// The native default, which stays until every entry enters an environment (#4pqzaac).
import { NativeFetchable } from '@nexus/source/protocols/http/NativeFetchable';

export interface FetchableInterface {
    fetch: (input: Request | string | URL, initial?: RequestInit) => Promise<Response>;
}

const fetchables = defineCapability<FetchableInterface>(
    'Fetchable',
    function(environment) {
        return environment.fetchable;
    },
    // The native default stays until every entry enters an environment (#4pqzaac).
    function() {
        return NativeFetchable;
    },
);

// The fetch this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentFetchable(): FetchableInterface {
    return fetchables.current();
}

// Runs work, and everything it awaits or schedules, against fetchable, answering what work answers.
export function runWithFetchable<Result>(fetchable: FetchableInterface, work: () => Result): Result {
    return runWithEnvironment({ fetchable }, work);
}
