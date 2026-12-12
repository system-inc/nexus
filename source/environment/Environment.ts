/*
 * The environment: everything outside the code that the code depends on, as one value holding every capability's
 * adapter, the clock the program reads, the random it draws from, the time zone it writes for, its file system, the
 * programs it runs, and so on. A program enters one as it starts, before anything reaches a capability:
 *
 *     enterEnvironment(NodeEnvironment);
 *
 * and each capability (capabilities/Capability.ts) answers from it from then on. A capability never chooses its own
 * adapter, since only a program's entry knows which world it runs in, Node, a browser or a Cloudflare Worker, and so a
 * capability loads wherever the code runs. The environments live in environments/: NodeEnvironment.ts,
 * WebBrowserEnvironment.ts, CloudflareWorkerEnvironment.ts and TestEnvironment.ts; importing EnterNodeEnvironment.ts
 * enters Node's, as a launcher's `--import` does. A bundle is entered by its build instead, which names its world
 * through BuildEnvironment.ts. Asked with nothing entered, a capability refuses, naming the program and the fix.
 *
 * Work runs against other adapters for some capabilities with runWithEnvironment: an overlay over the entered
 * environment, held through everything the work awaits or schedules, the innermost first when runs nest. A test hands
 * its manual clock this way, or a fake Program, which an overlay may add to an environment that lacks one; every
 * runWithClock and its kin is runWithEnvironment underneath. The environment itself is entered once: a second one would
 * change every capability under code already running, so a test nests its own instead.
 *
 * This module imports only the capabilities' types, never an adapter, so it loads in a browser as it does in Node.
 */

// Dependencies - Nexus
import { AsynchronousContext } from '@nexus/source/coordination/AsynchronousContext';
import type { DatabaseSqliteAdapterInterface } from '@nexus/source/databases/DatabaseSqlite';
import type { HashAdapterInterface } from '@nexus/source/encoding/hashing/Hash';
import { buildEnvironment } from '@nexus/source/environment/BuildEnvironment';
import type { EnvironmentVariablesAdapterInterface } from '@nexus/source/environment/EnvironmentVariables';
import type { FileSystemAdapterInterface } from '@nexus/source/file-system/FileSystem';
import type { LogAdapterInterface } from '@nexus/source/log/Log';
import type { DatagramAdapterInterface } from '@nexus/source/protocols/Datagram';
import type { DnsAdapterInterface } from '@nexus/source/protocols/Dns';
import type { HttpAdapterInterface } from '@nexus/source/protocols/Http';
import type { SocketAdapterInterface } from '@nexus/source/protocols/Socket';
import type { CookiesAdapterInterface } from '@nexus/source/protocols/http/Cookies';
import type { Http2ClientAdapterInterface } from '@nexus/source/protocols/http/Http2Client';
import type { HttpServerAdapterInterface } from '@nexus/source/protocols/http/HttpServer';
import type { RandomAdapterInterface } from '@nexus/source/security/Random';
import type { HmacAdapterInterface } from '@nexus/source/security/cryptography/authentication/Hmac';
import type { MachineAdapterInterface } from '@nexus/source/system/Machine';
import type { ModulesAdapterInterface } from '@nexus/source/system/Modules';
import type { PosixAdapterInterface } from '@nexus/source/system/Posix';
import type { ProcessAdapterInterface } from '@nexus/source/system/Process';
import type { ProcessesAdapterInterface } from '@nexus/source/system/Processes';
import type { ProgramAdapterInterface } from '@nexus/source/system/Program';
import type { StandardErrorAdapterInterface } from '@nexus/source/system/StandardError';
import type { StandardOutputAdapterInterface } from '@nexus/source/system/StandardOutput';
import type { ClockAdapterInterface } from '@nexus/source/time/Clock';
import type { TimeZoneAdapterInterface } from '@nexus/source/time/TimeZone';

// Which world an environment is, said in a refusal so a reader knows where the code ran.
export type EnvironmentNameType = 'Node' | 'WebBrowser' | 'CloudflareWorker' | 'Test';

/*
 * Every capability's adapter, one field per capability named for it. Every world has a clock, a random, a time zone, a
 * hash and an HMAC, so those five are always there; any other capability a world lacks, as a browser lacks a process
 * table, is left out, and the capability refuses by name when asked.
 */
export interface EnvironmentInterface {
    readonly name: EnvironmentNameType;
    readonly clock: ClockAdapterInterface;
    readonly random: RandomAdapterInterface;
    // The zone the world writes dates for: the host's, a page reader's, or UTC in a Worker until a request says whose.
    readonly timeZone: TimeZoneAdapterInterface;
    // How the world hashes, node:crypto in Node and Web Crypto in a Worker or a page, and how it hashes under a key.
    readonly hash: HashAdapterInterface;
    readonly hmac: HmacAdapterInterface;
    readonly fileSystem?: FileSystemAdapterInterface;
    // Where records are kept in SQL: the machine's database files in Node, databases in memory in a simulated world.
    readonly databaseSqlite?: DatabaseSqliteAdapterInterface;
    readonly machine?: MachineAdapterInterface;
    readonly process?: ProcessAdapterInterface;
    readonly processes?: ProcessesAdapterInterface;
    readonly program?: ProgramAdapterInterface;
    readonly modules?: ModulesAdapterInterface;
    readonly dns?: DnsAdapterInterface;
    readonly socket?: SocketAdapterInterface;
    readonly datagram?: DatagramAdapterInterface;
    readonly http?: HttpAdapterInterface;
    readonly http2Client?: Http2ClientAdapterInterface;
    readonly httpServer?: HttpServerAdapterInterface;
    // A POSIX host's signal and errno numbering: macOS and Linux have one, and Windows, a browser and a Worker none.
    readonly posix?: PosixAdapterInterface;
    // Where a program answers, and where it says what went wrong: a process's descriptors, or a page's console.
    readonly standardOutput?: StandardOutputAdapterInterface;
    readonly standardError?: StandardErrorAdapterInterface;
    // Where a program says what it is doing, at its level: the streams console writes to, a page's console, or a
    // Worker's log.
    readonly log?: LogAdapterInterface;
    // The configuration a world hands the code by name: a process's variables, a Worker's bindings, a page's none.
    readonly environmentVariables?: EnvironmentVariablesAdapterInterface;
    // The browser's cookie jar, which a page has and a server doesn't: a server reads each request's cookies instead.
    readonly cookies?: CookiesAdapterInterface;
    /*
     * The capabilities this world leaves out until work asks for one, by name, each with how work asks, which the
     * refusal says in place of the general way: a page's file system, which it asks the browser for, or a server's
     * cookie jar, which it has none of and reads the request's cookies instead.
     */
    readonly capabilitiesAskedFor?: Readonly<Partial<Record<string, string>>>;
}

// What runWithEnvironment lays over the entered environment: any of its adapters, and never its name or what it says
// of the capabilities it leaves out, which stay the entered environment's.
export type EnvironmentOverlayType = Partial<Omit<EnvironmentInterface, 'name' | 'capabilitiesAskedFor'>>;

// How a capability reads its own adapter from an environment or an overlay, undefined when that one doesn't hold it.
export type EnvironmentCapabilitySelectType<Interface> = (environment: EnvironmentOverlayType) => Interface | undefined;

// The overlays a piece of work runs under, the innermost first, each linked to the one it nests in.
interface EnvironmentOverlayLinkInterface {
    readonly overlay: EnvironmentOverlayType;
    readonly outer: EnvironmentOverlayLinkInterface | undefined;
}

// An environment entered and the overlays over it: the program's own, below, and any a test makes to enter
// environments of its own without touching the program's.
export interface EnvironmentHoldInterface {
    // Enters environment. Entering the world already entered again does nothing, through any copy of nexus; entering
    // a different one throws.
    readonly enter: (environment: EnvironmentInterface) => void;
    // The environment entered, or undefined before one is.
    readonly entered: () => EnvironmentInterface | undefined;
    // Runs work, and everything it awaits or schedules, with overlay over what it was in, answering what work answers.
    readonly runWith: <Result>(overlay: EnvironmentOverlayType, work: () => Result) => Result;
    // The capability's adapter: the innermost overlay's that holds one, else the entered environment's. Throws, naming
    // the capability and the fix, when neither answers.
    readonly answer: <Interface>(capability: string, select: EnvironmentCapabilitySelectType<Interface>) => Interface;
}

// Node's own process, as much of it as a refusal reads, where the host has one.
interface HostProcessInterface {
    readonly argv?: readonly string[];
}

/*
 * The script this process was started to run, as a refusal names it, or a phrase saying there is none. Read from Node's
 * own `process`, not Process, since the refusal is said when no environment is entered and Process has no answer. It
 * is reached through globalThis by name, never written `process.argv`, since Next refuses that text in any bundle bound
 * for its Edge runtime, a middleware's included, whatever guards it.
 */
function programEntry(): string {
    const hostProcess: HostProcessInterface | undefined = Reflect.get(globalThis, 'process');
    return hostProcess?.argv?.[1] ?? 'a program with no entry script';
}

// A hold of its own: the program keeps one, and a test makes another to enter environments without changing the
// program's.
export function environmentHold(): EnvironmentHoldInterface {
    let entered: EnvironmentInterface | undefined;
    // Undefined on a host without AsyncLocalStorage, as a browser is today, where work runs in the entered environment.
    const overlays = AsynchronousContext.ifAvailable<EnvironmentOverlayLinkInterface>();

    return {
        enter: function(environment) {
            // Each copy of nexus in a realm makes its own object for the same world, so the same world entered through
            // another copy is the one already entered.
            if(entered === environment || entered?.name === environment.name) {
                return;
            }
            if(entered !== undefined) {
                throw new Error(
                    `the environment is entered once, as the program starts; ${entered.name} is already entered. ` +
                        'A test nests its own with runWithEnvironment',
                );
            }
            entered = environment;
        },
        entered: function() {
            return entered;
        },
        runWith: function(overlay, work) {
            if(overlays === undefined) {
                throw new Error(
                    'runWithEnvironment holds an overlay through the work it runs only on a host with AsyncLocalStorage',
                );
            }
            return overlays.run({ overlay, outer: overlays.get() }, work);
        },
        answer: function(capability, select) {
            for(let link = overlays?.get(); link !== undefined; link = link.outer) {
                const fromOverlay = select(link.overlay);
                if(fromOverlay !== undefined) {
                    return fromOverlay;
                }
            }
            if(entered !== undefined) {
                const fromEntered = select(entered);
                if(fromEntered === undefined) {
                    const askedFor = entered.capabilitiesAskedFor?.[capability];
                    throw new Error(
                        askedFor === undefined
                            ? `${capability} isn't in the ${entered.name} environment; work that needs one is handed ` +
                                  `it with runWith${capability}`
                            : `${capability} isn't in the ${entered.name} environment until work asks for one: ${askedFor}`,
                    );
                }
                return fromEntered;
            }
            throw new Error(
                `${capability} has no answer: ${programEntry()} entered no environment. A program enters one as it starts, ` +
                    "Node's by importing @nexus/source/environment/EnterNodeEnvironment first or preloading it with " +
                    "--import, and a bundle's build names one by aliasing @nexus/source/environment/BuildEnvironment",
            );
        },
    };
}

/*
 * The program's own, which every capability answers from: one per realm, kept on globalThis, since a realm can load
 * nexus more than once. A bundler gives each of its layers its own copy of this module, as Next's server does for its
 * route handlers, its server components and its instrumentation, and a CommonJS script loads a copy beside the ESM one,
 * and an environment entered through any copy is the program's for all of them.
 */
const programHoldKey = Symbol.for('nexus.environment.programHold');
const realm = globalThis as typeof globalThis & { [programHoldKey]?: EnvironmentHoldInterface };
const programHold = realm[programHoldKey] ?? environmentHold();
realm[programHoldKey] = programHold;

// Enters environment as the program's, once, as the program starts. The same one again does nothing; a different one
// throws, since a test nests its own with runWithEnvironment.
export function enterEnvironment(environment: EnvironmentInterface): void {
    programHold.enter(environment);
}

// Enters the world the build names (BuildEnvironment.ts), when the program has entered none and a build names one.
function enterBuildEnvironmentIfNoneEntered(): void {
    if(programHold.entered() === undefined && buildEnvironment !== undefined) {
        programHold.enter(buildEnvironment());
    }
}

// The environment the program entered, or the one its build names, or undefined before it enters one.
export function enteredEnvironment(): EnvironmentInterface | undefined {
    enterBuildEnvironmentIfNoneEntered();
    return programHold.entered();
}

// Runs work, and everything it awaits or schedules, with overlay's adapters over the ones it was in, answering what
// work answers.
export function runWithEnvironment<Result>(overlay: EnvironmentOverlayType, work: () => Result): Result {
    return programHold.runWith(overlay, work);
}

// A capability's adapter in the program's environment, as EnvironmentHoldInterface's answer says.
export function environmentAnswer<Interface>(
    capability: string,
    select: EnvironmentCapabilitySelectType<Interface>,
): Interface {
    enterBuildEnvironmentIfNoneEntered();
    return programHold.answer(capability, select);
}
