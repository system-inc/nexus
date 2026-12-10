/*
 * The WebBrowser environment: what a page has, the clock (Date.now, performance.now and setTimeout), Web Crypto's
 * random, the zone of the person reading (TimeZoneWebBrowserAdapter.ts), the page's own fetch, the console for standard
 * output and error and for the log, files held in memory for as long as the page is open, and environment variables, of
 * which a page has none (EnvironmentVariablesWebBrowserAdapter.ts). A page's client root enters it as the page starts,
 * `enterEnvironment(WebBrowserEnvironment)`.
 *
 * Every other capability is absent, since a page has none of them: no machine, process, process table, programs to run
 * or module system to hook, and no DNS, sockets, datagrams, HTTP/2 connection of its own or server. Asked for one, a
 * capability refuses by name, "Program isn't in the WebBrowser environment". Nothing this imports loads a module built
 * into Node, which Environment.test.ts holds it to.
 */

// Dependencies - Nexus
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';
import { EnvironmentVariablesWebBrowserAdapter } from '@nexus/source/environment/environment-variables/EnvironmentVariablesWebBrowserAdapter';
import type { FileSystemAdapterInterface } from '@nexus/source/file-system/FileSystem';
import { fileSystemMemoryAdapter } from '@nexus/source/file-system/FileSystemMemoryAdapter';
import { LogConsoleAdapter } from '@nexus/source/log/LogConsoleAdapter';
import { HttpNativeAdapter } from '@nexus/source/protocols/http/HttpNativeAdapter';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';
import { StandardErrorConsoleAdapter } from '@nexus/source/system/standard-error/StandardErrorConsoleAdapter';
import { StandardOutputConsoleAdapter } from '@nexus/source/system/standard-output/StandardOutputConsoleAdapter';
import { ClockNativeAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';
import { TimeZoneWebBrowserAdapter } from '@nexus/source/time/time-zone/TimeZoneWebBrowserAdapter';

// The page's files, made the first time a capability asks for them.
let pageFileSystem: FileSystemAdapterInterface | undefined;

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
    // Made when first asked, once the page has entered this, rather than as this loads: a memory file system reads the
    // clock in effect as it makes its root, and before the page enters an environment there is none to read.
    get fileSystem(): FileSystemAdapterInterface {
        pageFileSystem ??= fileSystemMemoryAdapter();
        return pageFileSystem;
    },
};
