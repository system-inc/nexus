/*
 * A Cloudflare Worker's environment: what its runtime gives every isolate, the clock (Date.now, performance.now and
 * setTimeout, which the runtime moves only as the Worker waits on its input and output), Web Crypto's random, its hash
 * and its HMAC (HashWebCryptoAdapter.ts, HmacWebCryptoAdapter.ts), UTC for its time zone until a request's work is run under its reader's (TimeZoneCloudflareWorkerAdapter.ts), the runtime's
 * fetch, asked without the options it refuses (HttpCloudflareWorkerAdapter.ts), its log, the console, for standard
 * output and error, and for the log in Base's envelope (LogCloudflareWorkerAdapter.ts), and its variables and secrets
 * as OpenNext copies them in (EnvironmentVariablesCloudflareWorkerAdapter.ts). A Worker's entry enters it as the Worker
 * starts, `enterEnvironment(CloudflareWorkerEnvironment)`, and a Worker bundled by a build, as OpenNext bundles a Next
 * server, enters it through BuildCloudflareWorkerEnvironment.ts.
 *
 * Every other capability is absent, and one asked for refuses by name, "Program isn't in the CloudflareWorker
 * environment":
 * - fileSystem: a Worker has no disk, and files held in an isolate's memory would pass from one request to the next,
 *   whoever made them, and be lost whenever the runtime recycles the isolate.
 * - machine, process, processes, program and modules: a Worker runs no other program, owns no process it can end, and
 *   loads no module but the ones bundled into it.
 * - dns, datagram, http2Client and httpServer: the runtime looks names up and holds connections inside its own fetch,
 *   sends no datagram, and serves through the Worker's fetch handler rather than a server it listens with.
 * - socket: the runtime's TCP sockets, cloudflare:sockets' connect, have no adapter for the Socket capability yet.
 * - cookies: a cookie jar is a browser's, and a Worker reads each request's cookies from its `Cookie` header, which
 *   Cookies' refusal here says.
 *
 * Nothing this imports loads a module built into Node, which Environment.test.ts holds it to.
 */

// Dependencies - Nexus
import { HashWebCryptoAdapter } from '@nexus/source/encoding/hashing/hash/HashWebCryptoAdapter';
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';
import { EnvironmentVariablesCloudflareWorkerAdapter } from '@nexus/source/environment/environment-variables/EnvironmentVariablesCloudflareWorkerAdapter';
import { LogCloudflareWorkerAdapter } from '@nexus/source/log/LogCloudflareWorkerAdapter';
import { HttpCloudflareWorkerAdapter } from '@nexus/source/protocols/http/HttpCloudflareWorkerAdapter';
import { HmacWebCryptoAdapter } from '@nexus/source/security/cryptography/authentication/hmac/HmacWebCryptoAdapter';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';
import { StandardErrorConsoleAdapter } from '@nexus/source/system/standard-error/StandardErrorConsoleAdapter';
import { StandardOutputConsoleAdapter } from '@nexus/source/system/standard-output/StandardOutputConsoleAdapter';
import { ClockNativeAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';
import { TimeZoneCloudflareWorkerAdapter } from '@nexus/source/time/time-zone/TimeZoneCloudflareWorkerAdapter';

// Each adapter is read when asked rather than as this loads: a Worker's bundle names this through
// BuildCloudflareWorkerEnvironment.ts, which loads it inside the cycle Environment.ts and the capabilities make, so a
// capability's module may still be loading.
export const CloudflareWorkerEnvironment: EnvironmentInterface = {
    name: 'CloudflareWorker',
    get clock() {
        return ClockNativeAdapter;
    },
    get random() {
        return RandomNativeAdapter;
    },
    get timeZone() {
        return TimeZoneCloudflareWorkerAdapter;
    },
    get hash() {
        return HashWebCryptoAdapter;
    },
    get hmac() {
        return HmacWebCryptoAdapter;
    },
    get http() {
        return HttpCloudflareWorkerAdapter;
    },
    get standardOutput() {
        return StandardOutputConsoleAdapter;
    },
    get standardError() {
        return StandardErrorConsoleAdapter;
    },
    get log() {
        return LogCloudflareWorkerAdapter;
    },
    get environmentVariables() {
        return EnvironmentVariablesCloudflareWorkerAdapter;
    },
    capabilitiesAskedFor: {
        Cookies:
            "a server has no cookie jar; read the request's cookies, CookieHeaders.parse of its Cookie header, or run " +
            "a page's work under runWithCookies",
    },
};
