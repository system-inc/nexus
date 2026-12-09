/*
 * The environment: everything outside the code that the code depends on, as one value holding every door's real
 * answer, the clock the program reads, the random it draws from, its file system, the programs it runs, and so on. A
 * program enters one as it starts, before anything reaches through a door:
 *
 *     enterEnvironment(NodeEnvironment);
 *
 * and each door (capabilities/Capability.ts) answers from it from then on. A door never chooses its own
 * implementation, since only a program's entry knows which world it runs in, Node, a browser or a Cloudflare Worker,
 * and so a door loads wherever the code runs. The environments live in environments/: NodeEnvironment.ts,
 * BrowserEnvironment.ts, CloudflareWorkerEnvironment.ts and TestEnvironment.ts; importing EnterNodeEnvironment.ts enters Node's, as a launcher's `--import` does.
 *
 * Work runs against other answers for some doors with runWithEnvironment: an overlay over the entered environment,
 * held through everything the work awaits or schedules, the innermost first when runs nest. A test hands its manual
 * clock this way, or a fake Program, which an overlay may add to an environment that lacks one; every runWithClock and
 * its kin is runWithEnvironment underneath. The environment itself is entered once: a second one would change every
 * door under code already running, so a test nests its own instead.
 *
 * This module imports only the doors' types, never an implementation, so it loads in a browser as it does in Node.
 */

// Dependencies - Nexus
import { AsynchronousContext } from '@nexus/source/coordination/AsynchronousContext';
import type { FileSystemInterface } from '@nexus/source/file-system/FileSystem';
import type { DnsInterface } from '@nexus/source/protocols/dns/Dns';
import type { FetchableInterface } from '@nexus/source/protocols/http/Fetchable';
import type { Http2ClientInterface } from '@nexus/source/protocols/http/Http2Client';
import type { HttpServerInterface } from '@nexus/source/protocols/http/HttpServer';
import type { DatagramInterface } from '@nexus/source/protocols/socket/Datagram';
import type { SocketInterface } from '@nexus/source/protocols/socket/Socket';
import type { RandomInterface } from '@nexus/source/security/random/Random';
import type { MachineInterface } from '@nexus/source/system/Machine';
import type { ModulesInterface } from '@nexus/source/system/Modules';
import type { ProcessInterface } from '@nexus/source/system/Process';
import type { ProcessesInterface } from '@nexus/source/system/Processes';
import type { ProgramInterface } from '@nexus/source/system/Program';
import type { PosixInterface } from '@nexus/source/system/posix/Posix';
import type { ClockInterface } from '@nexus/source/time/Clock';

// Which world an environment is, said in a refusal so a reader knows where the code ran.
export type EnvironmentNameType = 'Node' | 'Browser' | 'CloudflareWorker' | 'Test';

/*
 * Every door's real answer, one field per door named for it. Every world has a clock and a random, so those two are
 * always there; any other door a world lacks, as a browser lacks a process table, is left out, and the door refuses by
 * name when asked.
 */
export interface EnvironmentInterface {
    readonly name: EnvironmentNameType;
    readonly clock: ClockInterface;
    readonly random: RandomInterface;
    readonly fileSystem?: FileSystemInterface;
    readonly machine?: MachineInterface;
    readonly process?: ProcessInterface;
    readonly processes?: ProcessesInterface;
    readonly program?: ProgramInterface;
    readonly modules?: ModulesInterface;
    readonly dns?: DnsInterface;
    readonly socket?: SocketInterface;
    readonly datagram?: DatagramInterface;
    readonly fetchable?: FetchableInterface;
    readonly http2Client?: Http2ClientInterface;
    readonly httpServer?: HttpServerInterface;
    // A POSIX host's signal and errno numbering: macOS and Linux have one, and Windows, a browser and a Worker none.
    readonly posix?: PosixInterface;
}

// What runWithEnvironment lays over the entered environment: any of its doors, and never its name, which stays the
// entered environment's.
export type EnvironmentOverlayType = Partial<Omit<EnvironmentInterface, 'name'>>;

// How a door reads its own answer from an environment or an overlay, undefined when that one doesn't hold it.
export type EnvironmentDoorSelectType<Interface> = (environment: EnvironmentOverlayType) => Interface | undefined;

// The overlays a piece of work runs under, the innermost first, each linked to the one it nests in.
interface EnvironmentOverlayLinkInterface {
    readonly overlay: EnvironmentOverlayType;
    readonly outer: EnvironmentOverlayLinkInterface | undefined;
}

// An environment entered and the overlays over it: the program's own, below, and any a test makes to enter
// environments of its own without touching the program's.
export interface EnvironmentHoldInterface {
    // Enters environment. Entering the one already entered again does nothing; entering a different one throws.
    readonly enter: (environment: EnvironmentInterface) => void;
    // The environment entered, or undefined before one is.
    readonly entered: () => EnvironmentInterface | undefined;
    // Runs work, and everything it awaits or schedules, with overlay over what it was in, answering what work answers.
    readonly runWith: <Result>(overlay: EnvironmentOverlayType, work: () => Result) => Result;
    /*
     * The door's answer: the innermost overlay's that holds one, else the entered environment's, else, until every
     * entry enters an environment (#4pqzaac), the door's native implementation when nothing is entered. Throws, naming
     * the door and the fix, when none of those answers.
     */
    readonly answer: <Interface>(
        door: string,
        select: EnvironmentDoorSelectType<Interface>,
        nativeUntilEveryEntryEnters?: () => Interface,
    ) => Interface;
}

// Writes a line to standard error on a host that has one, as Node does. A browser has no process, so nothing is
// written there.
function writeToStandardError(line: string): void {
    if(typeof process === 'object' && typeof process.stderr === 'object') {
        process.stderr.write(`${line}\n`);
    }
}

// The script this process was started to run, as a fallback line names it, or a phrase saying there is none.
function programEntry(): string {
    return (typeof process === 'object' ? process.argv[1] : undefined) ?? 'a program with no entry script';
}

/*
 * A hold of its own: the program keeps one, and a test makes another to enter environments without changing the
 * program's. writeLine says the fallback to a native default, once per hold, which is once per process for the
 * program's; it writes to standard error unless a test hands its own.
 */
export function environmentHold(writeLine: (line: string) => void = writeToStandardError): EnvironmentHoldInterface {
    let entered: EnvironmentInterface | undefined;
    let saidFallback = false;
    // Undefined on a host without AsyncLocalStorage, as a browser is today, where work runs in the entered environment.
    const overlays = AsynchronousContext.ifAvailable<EnvironmentOverlayLinkInterface>();

    return {
        enter: function(environment) {
            if(entered === environment) {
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
        answer: function(door, select, nativeUntilEveryEntryEnters) {
            for(let link = overlays?.get(); link !== undefined; link = link.outer) {
                const fromOverlay = select(link.overlay);
                if(fromOverlay !== undefined) {
                    return fromOverlay;
                }
            }
            if(entered !== undefined) {
                const fromEntered = select(entered);
                if(fromEntered === undefined) {
                    throw new Error(
                        `${door} isn't in the ${entered.name} environment; work that needs one is handed it with ` +
                            `runWith${door}`,
                    );
                }
                return fromEntered;
            }
            // The native default stays until every entry enters an environment (#4pqzaac); the line names the entry
            // that doesn't yet, so it can be found.
            if(nativeUntilEveryEntryEnters !== undefined) {
                if(!saidFallback) {
                    saidFallback = true;
                    writeLine(
                        `nexus: ${door} answered its native default with no environment entered; ${programEntry()} ` +
                            'enters none yet, and a program enters one as it starts (#4pqzaac)',
                    );
                }
                return nativeUntilEveryEntryEnters();
            }
            throw new Error(
                `${door} has no answer: no environment is entered; a program enters one as it starts: ` +
                    'enterEnvironment(NodeEnvironment)',
            );
        },
    };
}

// The program's own, which every door answers from.
const programHold = environmentHold();

// Enters environment as the program's, once, as the program starts. The same one again does nothing; a different one
// throws, since a test nests its own with runWithEnvironment.
export function enterEnvironment(environment: EnvironmentInterface): void {
    programHold.enter(environment);
}

// The environment the program entered, or undefined before it enters one.
export function enteredEnvironment(): EnvironmentInterface | undefined {
    return programHold.entered();
}

// Runs work, and everything it awaits or schedules, with overlay's doors over the ones it was in, answering what work
// answers.
export function runWithEnvironment<Result>(overlay: EnvironmentOverlayType, work: () => Result): Result {
    return programHold.runWith(overlay, work);
}

// A door's answer in the program's environment, as EnvironmentHoldInterface's answer says.
export function environmentAnswer<Interface>(
    door: string,
    select: EnvironmentDoorSelectType<Interface>,
    nativeUntilEveryEntryEnters?: () => Interface,
): Interface {
    return programHold.answer(door, select, nativeUntilEveryEntryEnters);
}
