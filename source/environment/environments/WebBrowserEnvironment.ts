/*
 * The WebBrowser environment: what a page has, the clock (Date.now, performance.now and setTimeout), Web Crypto's
 * random, hash and HMAC (HashWebCryptoAdapter.ts, HmacWebCryptoAdapter.ts), the zone of the person reading (TimeZoneWebBrowserAdapter.ts), the page's own fetch, the console for standard
 * output and error and for the log, environment variables, of which a page has none
 * (EnvironmentVariablesWebBrowserAdapter.ts), and the browser's cookie jar, document.cookie
 * (CookiesWebBrowserAdapter.ts), which a worker in this world, having no document, refuses. A page's client root enters
 * it as the page starts, `enterEnvironment(WebBrowserEnvironment)`.
 *
 * Files are a page's to ask for. The environment carries no file system, so the browser's file system's code enters
 * only a bundle that imports it: a page that wants files runs its work under runWithFileSystem with
 * FileSystemWebBrowserRoots.privateStorage() or pickFolder() (FileSystemWebBrowserAdapter.ts), and FileSystem asked
 * outside such a run refuses, saying so.
 *
 * Every other capability is absent, since a page has none of them: no machine, process, process table, programs to run
 * or module system to hook, and no DNS, sockets, datagrams, HTTP/2 connection of its own or server. Asked for one, a
 * capability refuses by name, "Program isn't in the WebBrowser environment". Nothing this imports loads a module built
 * into Node, which Environment.test.ts holds it to.
 */

// Dependencies - Nexus
import { HashWebCryptoAdapter } from '@nexus/source/encoding/hashing/hash/HashWebCryptoAdapter';
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';
import { EnvironmentVariablesWebBrowserAdapter } from '@nexus/source/environment/environment-variables/EnvironmentVariablesWebBrowserAdapter';
import { LogConsoleAdapter } from '@nexus/source/log/LogConsoleAdapter';
import { HttpNativeAdapter } from '@nexus/source/protocols/http/HttpNativeAdapter';
import { CookiesWebBrowserAdapter } from '@nexus/source/protocols/http/cookies/CookiesWebBrowserAdapter';
import { HmacWebCryptoAdapter } from '@nexus/source/security/cryptography/authentication/hmac/HmacWebCryptoAdapter';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';
import { StandardErrorConsoleAdapter } from '@nexus/source/system/standard-error/StandardErrorConsoleAdapter';
import { StandardOutputConsoleAdapter } from '@nexus/source/system/standard-output/StandardOutputConsoleAdapter';
import { ClockNativeAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';
import { TimeZoneWebBrowserAdapter } from '@nexus/source/time/time-zone/TimeZoneWebBrowserAdapter';

// Each adapter is read when asked rather than as this loads: a page bundle names this through
// BuildWebBrowserEnvironment.ts, which loads it inside the cycle Environment.ts and the capabilities make, so a
// capability's module may still be loading.
export const WebBrowserEnvironment: EnvironmentInterface = {
    name: 'WebBrowser',
    get clock() {
        return ClockNativeAdapter;
    },
    get random() {
        return RandomNativeAdapter;
    },
    get timeZone() {
        return TimeZoneWebBrowserAdapter;
    },
    get hash() {
        return HashWebCryptoAdapter;
    },
    get hmac() {
        return HmacWebCryptoAdapter;
    },
    get http() {
        return HttpNativeAdapter;
    },
    get standardOutput() {
        return StandardOutputConsoleAdapter;
    },
    get standardError() {
        return StandardErrorConsoleAdapter;
    },
    get log() {
        return LogConsoleAdapter;
    },
    get environmentVariables() {
        return EnvironmentVariablesWebBrowserAdapter;
    },
    get cookies() {
        return CookiesWebBrowserAdapter;
    },
    capabilitiesAskedFor: {
        FileSystem:
            "run it under runWithFileSystem with FileSystemWebBrowserRoots.privateStorage(), the site's own files, or " +
            'FileSystemWebBrowserRoots.pickFolder(), a folder the person picks',
    },
};
