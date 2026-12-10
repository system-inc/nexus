/*
 * The machine's own Machine, over the system's answers in NativeMachineBindings (NativeMachineBindings.ts): what Node's
 * environment holds as its machine. It lives apart from the capability, Machine.ts, so it loads where Node's calls
 * don't, as in a browser.
 */

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { File } from '@nexus/source/file-system/File';
import { fileSystemFailureCause } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import type {
    MachineAdapterInterface,
    MachineFailureInterface,
    MachineFailureKindType,
    MachineHostNameInterface,
    MachineResultType,
    MachineTemporaryDirectoryInterface,
    MachineUserInterface,
} from '@nexus/source/system/Machine';
import { shortHostName } from '@nexus/source/system/Machine';
import { Program } from '@nexus/source/system/Program';
import { NativeMachineBindings } from '@nexus/source/system/machine/NativeMachineBindings';

// A failure with its message, as each call names its own.
function machineFailure(failure: MachineFailureKindType, message: string, code?: string): MachineFailureInterface {
    return { outcome: 'Failure', failure, message, code };
}

/*
 * The code a system error carries. A failed user database lookup throws Node's `ERR_SYSTEM_ERROR`, whose own code names
 * only that, with the system's code in its info, so the info's is read first.
 */
function systemErrorCode(error: NodeJS.ErrnoException): string | undefined {
    if('info' in error && typeof error.info === 'object' && error.info !== null && 'code' in error.info) {
        return typeof error.info.code === 'string' ? error.info.code : undefined;
    }
    return error.code;
}

// The failure a thrown user database lookup means: Unnamed for a system error, which says the database has no entry.
function userDatabaseFailure(error: unknown, words: string): MachineFailureInterface {
    if(!isErrorNumberException(error)) {
        throw error;
    }
    return machineFailure('Unnamed', words, systemErrorCode(error));
}

// The machine's own, over the system's answers: the Machine every Machine call asks outside every run of
// runWithMachine.
export const MachineNativeAdapter: MachineAdapterInterface = {
    homeDirectory: function(): MachineResultType<{ readonly path: string }> {
        const home = NativeMachineBindings.homeDirectory();
        if(home === '') {
            // An empty `HOME` means none was given, as every shell's `${HOME:-...}` reads it, so the database answers.
            try {
                return {
                    outcome: 'Success',
                    path: Path.absolute(NativeMachineBindings.userEntry().homeDirectory || '.', process.cwd()),
                };
            }
            catch(error) {
                rethrowIfBug(error);
                return userDatabaseFailure(
                    error,
                    'cannot find the home directory: HOME is empty and the user database names no home for this user',
                );
            }
        }
        if(!Path.isAbsolute(home)) {
            return machineFailure(
                'NotAbsolute',
                `cannot find the home directory: HOME is ${home}, which is not an absolute path`,
            );
        }
        // Resolving an absolute path only normalizes it, so '/Users/someone/' answers as '/Users/someone' does.
        return { outcome: 'Success', path: Path.absolute('.', home) };
    },
    temporaryDirectory: function(): MachineResultType<MachineTemporaryDirectoryInterface> {
        // Node reads `TMPDIR`, then `TMP` and `TEMP`, or answers /tmp when none is set, without a separator at its end.
        const temporary = NativeMachineBindings.temporaryDirectory();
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
        const failure = resolved.failure === 'Missing' || resolved.failure === 'Refused' ? resolved.failure : 'Other';
        return machineFailure(
            failure,
            `cannot resolve the temporary directory ${temporary}: ${fileSystemFailureCause(resolved)}`,
            resolved.code,
        );
    },
    hostName: function(): MachineHostNameInterface {
        const full = NativeMachineBindings.hostName();
        return { full, short: shortHostName(full) };
    },
    user: function(): MachineResultType<MachineUserInterface> {
        try {
            const entry = NativeMachineBindings.userEntry();
            return {
                outcome: 'Success',
                name: entry.name,
                userIdentifier: entry.userIdentifier,
                groupIdentifier: entry.groupIdentifier,
            };
        }
        catch(error) {
            rethrowIfBug(error);
            return userDatabaseFailure(
                error,
                'cannot find the user: the user database names no user this process runs as',
            );
        }
    },
    groupName: function(): MachineResultType<{ readonly groupName: string }> {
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
    },
    processorCount: function(): number {
        return NativeMachineBindings.processorCount();
    },
    resources: function() {
        return NativeMachineBindings.resources();
    },
    networkInterfaceAddresses: function() {
        return NativeMachineBindings.networkInterfaceAddresses();
    },
};
