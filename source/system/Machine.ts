/*
 * The machine this process runs on, as its system tells it: `Machine`, its home directory, its temporary directory, its
 * name, the user and group the process runs as, how many processors it may use, and the addresses its network
 * interfaces hold. It is the proving ground for Adamic's `adamic:system/Machine`, a const value typed by an interface,
 * as File is.
 *
 * The machine is a capability. `Machine` is what code calls: each call asks currentMachine(), the Machine
 * runWithMachine handed the work, or the entered environment's (see environment/Environment.ts), MachineNativeAdapter
 * (MachineNativeAdapter.ts) in Node's, the machine's own, outside every run, so code that must stand in another home,
 * user or network runs against a machine of a test's making without one call site changing. A Machine adapter answers
 * what the system says, as the system says it; what is made of those answers is built here once, for every world.
 *
 * Each call asks the system when it is called, never once at load, so a case that points `HOME` or `TMPDIR` at its own
 * temporary directory is answered from there. A question the system can't answer is a failure in Adamic's host shape,
 * `{ outcome: 'Failure', failure, message, code }`, rather than a throw or an empty string.
 *
 * Where the system's own answers are poor, Machine answers better:
 * - `HOME` may be empty, which reads as unset, or relative, which builds paths under wherever the process runs. Here an
 *   empty `HOME` reads the user database, as an unset one does, and a relative one fails.
 * - `TMPDIR` on macOS runs through /var, a link to /private/var, so a path made under it never equals the real path a
 *   child or a watcher reports. Here it is the real path, through the file system in effect, with the path as the
 *   system names it beside it, for a caller that must recognize paths built either way.
 * - The host name is the full name, and callers cut `.local` off by hand. Here both forms come together.
 * - The user database has no entry for a user it doesn't know, as in a container run under an unknown identifier, and
 *   Node has no call for a group's name at all, which Machine reads by running `id -gn` through the Program in effect.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { File } from '@nexus/source/file-system/File';
import { fileSystemFailureCause } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';

/*
 * Why the machine couldn't answer, as a closed set:
 * - NotAbsolute: `HOME` or `TMPDIR` names a relative path, which would put every path built on it under wherever the
 *   process happens to run.
 * - NotFound: nothing is at the path `TMPDIR` names, so it has no real path.
 * - Unnamed: the user database names no user, or no group, for the identifier the process runs as.
 * - Sealed: the test's seal refused to read the temporary directory's real path (see FileSystemScopedAdapter.ts).
 * - Other: every other reason, named in the message and in code.
 */
export type MachineFailureKindType = 'NotAbsolute' | 'NotFound' | 'Unnamed' | 'Sealed' | 'Other';

export interface MachineFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: MachineFailureKindType;
    // Says what couldn't be found and why: "cannot find the home directory: HOME is home, which is not an absolute
    // path".
    readonly message: string;
    // The system's name for the error (`ENOENT`, `EACCES`), byte for byte as it gave it; undefined when none was given.
    readonly code: string | undefined;
}

// A call's answer: a success carrying the call's own fields, or a failure saying why.
export type MachineResultType<Fields extends object> =
    ({ readonly outcome: 'Success' } & Fields) | MachineFailureInterface;

// The machine's name, in both the forms callers use.
export interface MachineHostNameInterface {
    // The name as the system gives it: 'studio.local', 'build.example.com'.
    readonly full: string;
    // The name up to its first dot, as `hostname -s` gives it: 'studio', 'build'.
    readonly short: string;
}

// The system's temporary directory, in both the spellings a path under it may arrive in.
export interface MachineTemporaryDirectoryInterface {
    // The real path, every link in it followed: '/private/var/folders/xy/abc/T' on macOS. A path made under it equals
    // the real path a child or a watcher reports.
    readonly path: string;
    /*
     * The path as the system names it, its links kept: '/var/folders/xy/abc/T' on macOS, where `TMPDIR` names it
     * through the /var link. A path another program builds from `TMPDIR` begins with this one, not with path.
     */
    readonly namedPath: string;
}

// Who the process runs as.
export interface MachineUserInterface {
    // The user's name in the user database, never the `USER` variable, which a process may set to anything.
    readonly name: string;
    readonly userIdentifier: number;
    // The identifier of the user's primary group, whose name Machine.groupName answers.
    readonly groupIdentifier: number;
}

export type NetworkInterfaceFamilyType = 'IpV4' | 'IpV6';

// One address a network interface holds.
export interface NetworkInterfaceAddressInterface {
    // The interface's name, as the system calls it: `en0`, `eth0`, `lo0`.
    readonly interfaceName: string;
    readonly address: string;
    readonly netmask: string;
    readonly family: NetworkInterfaceFamilyType;
    // Whether the address is loopback, which reaches nothing off this machine.
    readonly internal: boolean;
}

export interface MachineResourcesInterface {
    readonly processorCount: number;
    readonly idleProcessorMilliseconds: number;
    readonly totalProcessorMilliseconds: number;
    readonly loadAverages: readonly [number, number, number];
    readonly totalMemoryBytes: number;
    readonly freeMemoryBytes: number;
}

// The user database's entry for the user the process runs as, or the system's code for why it has none.
export type MachineAdapterUserEntryType =
    | ({ readonly outcome: 'Success'; readonly homeDirectory: string } & MachineUserInterface)
    | { readonly outcome: 'Failure'; readonly code: string | undefined };

/*
 * What a world provides for the machine: the system's answers as it gives them, a home or temporary directory as the
 * environment names it, empty or relative as it may be, and the user database's entry or the code for why there is
 * none. MachineNativeAdapter (MachineNativeAdapter.ts) is the machine's own.
 */
export interface MachineAdapterInterface {
    // `HOME` as it is, or the user database's home when it is unset.
    readonly homeDirectory: () => string;
    // `TMPDIR`, then `TMP` and `TEMP`, or /tmp when none is set, without a separator at its end.
    readonly temporaryDirectory: () => string;
    // The full name, as 'studio.local'.
    readonly hostName: () => string;
    readonly userEntry: () => MachineAdapterUserEntryType;
    // How many processors the process may run on, at least one.
    readonly processorCount: () => number;
    readonly resources: () => MachineResourcesInterface;
    // Every address each network interface holds now.
    readonly networkInterfaceAddresses: () => readonly NetworkInterfaceAddressInterface[];
}

// The name up to its first dot, as `hostname -s` gives it: 'studio.local' is 'studio', 'build.example.com' is 'build'.
export function shortHostName(name: string): string {
    const dot = name.indexOf('.');
    return dot === -1 ? name : name.slice(0, dot);
}

const machines = defineCapability<MachineAdapterInterface>('Machine', function(environment) {
    return environment.machine;
});

// The machine this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentMachine(): MachineAdapterInterface {
    return machines.currentAdapter();
}

// Runs work, and everything it awaits or schedules, on machine, answering what work answers.
export function runWithMachine<Result>(machine: MachineAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ machine }, work);
}

// A failure with its message, as each call names its own.
function machineFailure(failure: MachineFailureKindType, message: string, code?: string): MachineFailureInterface {
    return { outcome: 'Failure', failure, message, code };
}

/*
 * The user's home directory, absolute, without a separator at its end. An empty `HOME` means none was given, as every
 * shell's `${HOME:-...}` reads it, so the user database answers, a home it gives as relative read against the process
 * in effect's working directory.
 */
function machineHomeDirectory(): MachineResultType<{ readonly path: string }> {
    const home = currentMachine().homeDirectory();
    if(home === '') {
        const entry = currentMachine().userEntry();
        if(entry.outcome === 'Failure') {
            return machineFailure(
                'Unnamed',
                'cannot find the home directory: HOME is empty and the user database names no home for this user',
                entry.code,
            );
        }
        return { outcome: 'Success', path: Path.absolute(entry.homeDirectory || '.', Process.workingDirectory()) };
    }
    if(!Path.isAbsolute(home)) {
        return machineFailure(
            'NotAbsolute',
            `cannot find the home directory: HOME is ${home}, which is not an absolute path`,
        );
    }
    // Resolving an absolute path only normalizes it, so '/Users/someone/' answers as '/Users/someone' does.
    return { outcome: 'Success', path: Path.absolute('.', home) };
}

// The system's temporary directory as its real path, every link in it followed, and as the system names it.
function machineTemporaryDirectory(): MachineResultType<MachineTemporaryDirectoryInterface> {
    const temporary = currentMachine().temporaryDirectory();
    if(temporary === '' || !Path.isAbsolute(temporary)) {
        return machineFailure(
            'NotAbsolute',
            `cannot find the temporary directory: TMPDIR is ${temporary}, which is not an absolute path`,
        );
    }
    const resolved = File.realPath(temporary);
    if(resolved.outcome === 'Success') {
        // Resolving an absolute path only normalizes it, so the named path keeps its links, as homeDirectory's does.
        return { outcome: 'Success', path: resolved.realPath, namedPath: Path.absolute('.', temporary) };
    }
    return machineFailure(
        resolved.failure === 'NotFound' || resolved.failure === 'Sealed' ? resolved.failure : 'Other',
        `cannot resolve the temporary directory ${temporary}: ${fileSystemFailureCause(resolved)}`,
        resolved.code,
    );
}

// The machine's name in both its forms. The system always has one, so this never fails.
function machineHostName(): MachineHostNameInterface {
    const full = currentMachine().hostName();
    return { full, short: shortHostName(full) };
}

// Who the process runs as, by the user database's entry.
function machineUser(): MachineResultType<MachineUserInterface> {
    const entry = currentMachine().userEntry();
    if(entry.outcome === 'Failure') {
        return machineFailure(
            'Unnamed',
            'cannot find the user: the user database names no user this process runs as',
            entry.code,
        );
    }
    return {
        outcome: 'Success',
        name: entry.name,
        userIdentifier: entry.userIdentifier,
        groupIdentifier: entry.groupIdentifier,
    };
}

/*
 * The name of the process's primary group, read by running `id -gn` through the Program in effect, since Node has no
 * call for it and the group database is more than /etc/group on macOS and wherever a directory service holds it. A call
 * apart from user, so only a caller that needs the name pays for the run.
 */
function machineGroupName(): MachineResultType<{ readonly groupName: string }> {
    const run = Program.run('id', ['-gn']);
    if(run.outcome === 'Success') {
        return { outcome: 'Success', groupName: run.standardOutput.trim() };
    }
    // id prints the group's number and exits with 1 when the database has no name for it.
    if(run.failure === 'ExitedWithCode') {
        return machineFailure(
            'Unnamed',
            "cannot find the group's name: the group database names no group this process runs as",
        );
    }
    return machineFailure('Other', `cannot find the group's name: ${run.message}`, run.code);
}

// Machine as callers reach it: the system's answers, and what Machine makes of them, each from the machine in effect.
export interface MachineInterface {
    readonly homeDirectory: typeof machineHomeDirectory;
    readonly temporaryDirectory: typeof machineTemporaryDirectory;
    readonly hostName: typeof machineHostName;
    readonly user: typeof machineUser;
    readonly groupName: typeof machineGroupName;
    // How many processors the process may run on, at least one: the bound for work done at once.
    readonly processorCount: () => number;
    readonly resources: () => MachineResourcesInterface;
    /*
     * Every address each network interface holds now, read when asked, since an interface comes and goes with its
     * network: what a broadcast to every network the machine is on, as Wake-on-LAN's, is worked out from.
     */
    readonly networkInterfaceAddresses: () => readonly NetworkInterfaceAddressInterface[];
}

// Machine as callers reach it: each call goes to the machine in effect.
export const Machine: MachineInterface = {
    homeDirectory: machineHomeDirectory,
    temporaryDirectory: machineTemporaryDirectory,
    hostName: machineHostName,
    user: machineUser,
    groupName: machineGroupName,
    processorCount: function() {
        return currentMachine().processorCount();
    },
    resources: function() {
        return currentMachine().resources();
    },
    networkInterfaceAddresses: function() {
        return currentMachine().networkInterfaceAddresses();
    },
};
