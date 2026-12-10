/*
 * A browser's environment: what a page has, the clock (Date.now, performance.now and setTimeout), Web Crypto's random,
 * the page's own fetch, the console for standard output and error, and files held in memory for as long as the page is
 * open. A page's client root enters it as
 * the page starts, `enterEnvironment(BrowserEnvironment)`.
 *
 * Every other capability is absent, since a page has none of them: no machine, process, process table, programs to run
 * or module system to hook, and no DNS, sockets, datagrams, HTTP/2 connection of its own or server. Asked for one, a
 * capability refuses by name, "Program isn't in the Browser environment". Nothing this imports loads a module built
 * into Node, which Environment.test.ts holds it to.
 */

// Dependencies - Nexus
import type { EnvironmentInterface } from '@nexus/source/environment/Environment';
import type { FileSystemInterface } from '@nexus/source/file-system/FileSystem';
import { memoryFileSystem } from '@nexus/source/file-system/MemoryFileSystem';
import { NativeFetchable } from '@nexus/source/protocols/http/fetchable/NativeFetchable';
import { NativeRandom } from '@nexus/source/security/random/NativeRandom';
import {
    NativeConsoleStandardError,
    NativeConsoleStandardOutput,
} from '@nexus/source/system/standard-streams/NativeConsoleStandardStreams';
import { NativeClock } from '@nexus/source/time/clock/NativeClock';

// The page's files, made the first time a capability asks for them.
let pageFileSystem: FileSystemInterface | undefined;

// Each adapter is read when asked rather than as this loads: a page bundle names this through
// BuildBrowserEnvironment.ts, which loads it inside the cycle Environment.ts and the capabilities make, so a
// capability's module may still be loading.
export const BrowserEnvironment: EnvironmentInterface = {
    name: 'Browser',
    get clock() {
        return NativeClock;
    },
    get random() {
        return NativeRandom;
    },
    get fetchable() {
        return NativeFetchable;
    },
    get standardOutput() {
        return NativeConsoleStandardOutput;
    },
    get standardError() {
        return NativeConsoleStandardError;
    },
    // Made when first asked, once the page has entered this, rather than as this loads: a memory file system reads the
    // clock in effect as it makes its root, and before the page enters an environment there is none to read.
    get fileSystem(): FileSystemInterface {
        pageFileSystem ??= memoryFileSystem();
        return pageFileSystem;
    },
};
