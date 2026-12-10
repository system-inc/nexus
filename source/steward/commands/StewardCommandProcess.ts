// The one place this library reads the real process: its variables, streams, clock, machine and outside programs.
// A project's own steward runs on it:
//
//     await main(project);

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { File } from '@nexus/source/file-system/File';
import type {
    ProjectInterface,
    StewardEnvironmentInterface,
} from '@nexus/source/steward/commands/StewardCommandProject';
import { stewardCommandRun } from '@nexus/source/steward/commands/StewardCommandRun';
import { DefaultHeldOutputBoundMilliseconds, runToolCommand } from '@nexus/source/steward/commands/StewardCommandTools';
import { Machine } from '@nexus/source/system/Machine';
import {
    processEnvironmentVariable,
    processEnvironmentVariables,
    processWorkingDirectory,
} from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { StandardError } from '@nexus/source/system/standard-streams/StandardError';
import { StandardOutput } from '@nexus/source/system/standard-streams/StandardOutput';
import { currentClock } from '@nexus/source/time/Clock';

// Hands each exception nothing caught and each rejection nothing handled to onCrash, in place of the process dying
// with a report cut off, and answers how to stop.
function listenForCrashes(onCrash: (error: unknown) => void): () => void {
    const heard = function(error: unknown): void {
        onCrash(error);
    };
    process.on('uncaughtException', heard);
    process.on('unhandledRejection', heard);
    return function(): void {
        process.off('uncaughtException', heard);
        process.off('unhandledRejection', heard);
    };
}

// Runs one of the machine's reads with its standard input empty, its standard error dropped and the process's own
// variables beside the read's, and stops it when signal is aborted. Answers what it printed, and rejects when it
// couldn't start or exited with any code but 0.
async function runMachineCommand(
    signal: AbortSignal,
    name: string,
    variables: ReadonlyMap<string, string>,
    argumentsGiven: readonly string[],
): Promise<string> {
    const result = await Program.runAsynchronously(name, argumentsGiven, {
        environmentChanges: Object.fromEntries(variables),
        input: { bytes: new Uint8Array(0) },
        standardError: 'Ignore',
        maximumOutputBytes: Infinity,
        stop: signal,
        outputCloseTimeoutInMilliseconds: DefaultHeldOutputBoundMilliseconds,
    });
    if(result.outcome === 'Success') return result.standardOutput;
    if(result.processIdentifier === undefined) throw new Error(result.message, { cause: result });
    throw new Error(`steward: ${name} exited with ${result.exitCode ?? result.signal}`, { cause: result });
}

// Reads one of the machine's files whole, as /proc/cpuinfo, rejecting with the failure's message when it can't be
// read, which leaves its field out.
function readMachineFile(path: string): Promise<string> {
    const read = File.readText(path);
    if(read.outcome === 'Failure') {
        return Promise.reject(new Error(read.message));
    }
    return Promise.resolve(read.text);
}

// The Environment of the running process.
export function fromProcess(): StewardEnvironmentInterface {
    const variables = new Map<string, string>();
    for(const [name, value] of Object.entries(processEnvironmentVariables())) {
        if(value !== undefined) {
            variables.set(name, value);
        }
    }
    let workingDirectory = '';
    try {
        workingDirectory = processWorkingDirectory();
    }
    catch(error) {
        // A working directory that can't be read, as one removed under the process, is a system error, and stays empty,
        // and run refuses rather than guess one.
        if(!isErrorNumberException(error) || typeof error.code !== 'string') {
            throw error;
        }
    }
    const temporary = Machine.temporaryDirectory();
    return {
        standardOutput: StandardOutput,
        standardError: StandardError,
        variables,
        executionArguments: [...process.execArgv],
        workingDirectory,
        standardOutputIsTerminal: StandardOutput.isTerminal(),
        clock: currentClock(),
        // A temporary directory the machine can't find is left out, so a step that asks for scratch is refused.
        ...(temporary.outcome === 'Success' ? { temporaryDirectory: temporary.path } : {}),
        machine: {
            system: process.platform,
            command: runMachineCommand,
            readFile: readMachineFile,
            cores: () => Machine.processorCount(),
        },
        tools: {
            find: (name) => Program.findOnPath(name, processEnvironmentVariable('PATH')),
            run: runToolCommand,
        },
        crashes: { listen: listenForCrashes },
    };
}

// Runs the standard command the process's command line names, then exits with its code once everything written has
// reached the streams, so a runner reads the steward's own exit code and the whole report. A step still running past
// the command's deadline is left behind: the process exits rather than waiting on it.
export async function main(project: ProjectInterface): Promise<void> {
    const code = await stewardCommandRun(project, process.argv.slice(2), fromProcess());
    await new Promise<void>(function(resolve) {
        process.stdout.write('', function() {
            resolve();
        });
    });
    await new Promise<void>(function(resolve) {
        process.stderr.write('', function() {
            resolve();
        });
    });
    process.exit(code);
}
