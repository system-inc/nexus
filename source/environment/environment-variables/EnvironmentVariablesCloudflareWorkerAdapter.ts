/*
 * A Cloudflare Worker's environment variables: its variables and secrets, the bindings that are text, as OpenNext
 * hands them to the code it bundles. A Worker is given its bindings with each request rather than as it loads, and
 * OpenNext's init copies every one that is text into `process.env`, which the runtime's Node compatibility provides,
 * on the isolate's first request, before the request's own code runs. So each read is of `process.env` as it is when
 * asked, never as this module loads, when it is still empty.
 *
 * Setting one is refused. The variables are the Worker's configuration, and an isolate serves many requests from many
 * people in turn, so a variable one request set would still be set for every request after it.
 */

// Dependencies - Nexus
import type {
    EnvironmentVariablesAdapterInterface,
    EnvironmentVariablesType,
} from '@nexus/source/environment/EnvironmentVariables';

// The Worker's variables as OpenNext copied them in, or none where the runtime gives no `process`.
function workerVariables(): EnvironmentVariablesType {
    return typeof process === 'object' ? process.env : {};
}

export const EnvironmentVariablesCloudflareWorkerAdapter: EnvironmentVariablesAdapterInterface = {
    get: function(name) {
        return workerVariables()[name];
    },
    all: function() {
        return workerVariables();
    },
    set: function(name) {
        throw new Error(
            `EnvironmentVariables.set('${name}') isn't in the CloudflareWorker environment, whose variables are its ` +
                "bindings, the same for every request an isolate serves; set them in the Worker's configuration, or " +
                'hand work variables of its own with runWithEnvironmentVariables',
        );
    },
};
