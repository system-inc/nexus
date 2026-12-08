// The one place this library reads the real process: its variables, streams, clock, machine and outside programs.
// A project's own steward runs on it:
//
//     await main(project);

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { File } from '@nexus/source/file-system/File';
import type { EnvironmentInterface, ProjectInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import { stewardCommandRun } from '@nexus/source/steward/commands/StewardCommandRun';
import { DefaultHeldOutputBoundMilliseconds, runToolCommand } from '@nexus/source/steward/commands/StewardCommandTools';
import { Machine } from '@nexus/source/system/Machine';
import { Program } from '@nexus/source/system/Program';
import { Run } from '@nexus/source/system/Run';
import { SystemClock } from '@nexus/source/time/Clock';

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
    const environment: Record<string, string> = {};
    for(const [variable, value] of Object.entries(process.env)) {
        if(value !== undefined) {
            environment[variable] = value;
        }
    }
    for(const [variable, value] of variables) {
        environment[variable] = value;
    }
    const decoder = new TextDecoder();
    let printed = '';
    const end = await Run.runChild(name, argumentsGiven, {
        environment,
        standardInput: new Uint8Array(0),
        output: {
            standardOutput: function(bytes: Uint8Array): void {
                printed += decoder.decode(bytes, { stream: true });
            },
            standardError: function(): void {
                // A read's standard error is dropped: the read answers with what it printed, or nothing.
            },
        },
        stop: signal,
        heldOutputBoundMilliseconds: DefaultHeldOutputBoundMilliseconds,
    });
    if(end.code !== 0) {
        throw new Error(`steward: ${name} exited with ${end.code === null ? String(end.signal) : String(end.code)}`);
    }
    return printed + decoder.decode();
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
export function fromProcess(): EnvironmentInterface {
    const variables = new Map<string, string>();
    for(const [name, value] of Object.entries(process.env)) {
        if(value !== undefined) {
            variables.set(name, value);
        }
    }
    let workingDirectory = '';
    try {
        workingDirectory = process.cwd();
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
        standardOutput: {
            write: function(bytes: Uint8Array): void {
                process.stdout.write(bytes);
            },
        },
        standardError: {
            write: function(bytes: Uint8Array): void {
                process.stderr.write(bytes);
            },
        },
        variables,
        executionArguments: [...process.execArgv],
        workingDirectory,
        standardOutputIsTerminal: process.stdout.isTTY,
        clock: SystemClock,
        // A temporary directory the machine can't find is left out, so a step that asks for scratch is refused.
        ...(temporary.outcome === 'Success' ? { temporaryDirectory: temporary.path } : {}),
        machine: {
            system: process.platform,
            command: runMachineCommand,
            readFile: readMachineFile,
            cores: () => Machine.processorCount(),
        },
        tools: {
            find: (name) => Program.findOnPath(name, process.env.PATH),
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
