/*
 * Program.run and Program.runAsynchronously return a completed command's output and exit status. Their runForBytes
 * counterparts preserve binary standard output. Arguments are passed directly to the executable.
 *
 * Program.runWithLiveOutput observes lines as they arrive and returns a transcript at exit. Program.startChild gives
 * the caller a running child to read, write, stop or wait for. Program.startInBackground returns a detached child's
 * process id. Program.pipeline connects commands with pipes and returns a result for each stage.
 *
 * Programs are a capability. A world gives two things, through ProgramAdapterInterface: starting a process and hearing
 * it (startProcess), and running one while this thread waits (runBlocking), which no asynchronous start can stand in
 * for. Everything else is built here once, over the adapter in effect, the same in every world: options checked,
 * the environment and the output files, timeouts and stops on the clock in effect, the children this process holds
 * (process/ProcessEnding.ts), byte bounds, decoding and the answer. Each call asks currentProgram(), the Program
 * runWithProgram handed the work, or the entered environment's (see environment/Environment.ts), ProgramNativeAdapter
 * (ProgramNativeAdapter.ts) in Node's, the machine's own, outside every run, so a test can run its work against a
 * Program that records what it would start and answers as the test says, without one call site changing.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import type {
    ProgramBackgroundOptionsInterface,
    ProgramBackgroundResultType,
    ProgramLiveOutputOptionsInterface,
    ProgramLiveOutputResultType,
    ProgramPipelineOptionsInterface,
    ProgramPipelineResultType,
    ProgramProcessBlockingResultType,
    ProgramProcessBlockingSpecificationInterface,
    ProgramProcessInterface,
    ProgramProcessStartSpecificationInterface,
    ProgramResultType,
    ProgramRunAsynchronousOptionsInterface,
    ProgramRunOptionsInterface,
    ProgramStageInterface,
    ProgramStartOptionsInterface,
    ProgramStartResultType,
} from '@nexus/source/system/ProgramTypes';
import { startChild, startInBackground } from '@nexus/source/system/program/ProgramChild';
import { runPipeline } from '@nexus/source/system/program/ProgramPipeline';
import { withTextOutput } from '@nexus/source/system/program/ProgramResult';
import { runForBytes, runForBytesAsynchronously, runWithLiveOutput } from '@nexus/source/system/program/ProgramRun';
import { findOnPath } from '@nexus/source/system/program/ProgramSearch';

/*
 * What a world gives Program: a process started and heard, and a process run to its end while this thread waits. A
 * world keeps its own defects behind these two, and Program signals a process only through the handle its world gave.
 */
export interface ProgramAdapterInterface {
    /*
     * Starts the process and answers its handle at once, before it is known whether it started: a pipeline starts
     * every stage before it waits on any, so no stage's output is read away before the next is given it, and a file
     * Program opened for it is closed once it returns, the process holding its own copy. The handle's started says
     * whether it ran.
     */
    readonly startProcess: (specification: ProgramProcessStartSpecificationInterface) => ProgramProcessInterface;
    // Runs the process to its end, blocking this thread until it exits, and answers how it ended.
    readonly runBlocking: (
        specification: ProgramProcessBlockingSpecificationInterface,
    ) => ProgramProcessBlockingResultType;
}

const programs = defineCapability<ProgramAdapterInterface>('Program', function(environment) {
    return environment.program;
});

// The Program this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentProgram(): ProgramAdapterInterface {
    return programs.currentAdapter();
}

// Runs work, and everything it awaits or schedules, against program, answering what work answers.
export function runWithProgram<Result>(program: ProgramAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ program }, work);
}

// Program as callers reach it: each call built over the adapter in effect.
export interface ProgramInterface {
    // Captures a transcript at process exit. Lines written later to inherited pipes still reach the console or
    // callback. Use startChild to control their lifetime directly.
    readonly runWithLiveOutput: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramLiveOutputOptionsInterface,
    ) => Promise<ProgramLiveOutputResultType>;
    // Runs the program to its end, blocking this process until it exits.
    readonly run: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramRunOptionsInterface,
    ) => ProgramResultType;
    // Runs the program to its end without blocking. Settles when it has exited and its captured output has ended.
    readonly runAsynchronously: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramRunAsynchronousOptionsInterface,
    ) => Promise<ProgramResultType>;
    /**
     * Runs the program as run does, and answers its standard output as the bytes it wrote, for output that isn't text:
     * an archive, an image, a blob.
     *
     * @example
     * const blob = Program.runForBytes('git', ['cat-file', 'blob', objectName], { maximumOutputBytes: Infinity });
     * if(blob.outcome === 'Failure') return blob;
     */
    readonly runForBytes: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramRunOptionsInterface,
    ) => ProgramResultType<Uint8Array>;
    // Runs the program as runAsynchronously does, and answers its standard output as the bytes it wrote.
    readonly runForBytesAsynchronously: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramRunAsynchronousOptionsInterface,
    ) => Promise<ProgramResultType<Uint8Array>>;
    /**
     * Starts the program and answers once it is running, with a handle to it, or why it couldn't start.
     *
     * @example
     * const started = await Program.startChild('codex', ['app-server'], { input: 'Written' });
     * if(started.outcome === 'Failure') return started;
     * await started.child.write(`${Json.encode(request)}\n`);
     * for await(const read of started.child.standardOutput.lines()) {
     *     if(read.outcome === 'Failure') return read;
     *     handle(read.line);
     * }
     */
    readonly startChild: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramStartOptionsInterface,
    ) => Promise<ProgramStartResultType>;
    /**
     * Starts the program in the background, to outlive this process: in its own session, so a signal to this
     * process's group never reaches it, with its input closed, and let go, so this process ends when its own work
     * does. Answers once it is running with the process id its spawn returned, the handle anything that later stops it
     * names it by, or why it couldn't start.
     *
     * @example
     * const started = await Program.startInBackground(Process.runtimePath(), [celebrationScript], {
     *     standardOutput: { file: logPath, append: true },
     *     standardError: { file: logPath, append: true },
     * });
     * if(started.outcome === 'Failure') return started;
     */
    readonly startInBackground: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramBackgroundOptionsInterface,
    ) => Promise<ProgramBackgroundResultType>;
    /**
     * Runs the stages each reading the one before it, joined by pipes this process never reads, and settles when every
     * stage has ended. At least one stage, or it throws a RangeError.
     *
     * @example
     * const archived = await Program.pipeline([
     *     { command: 'tar', commandArguments: ['-cf', '-', '-C', parentDirectory, folderName] },
     *     { command: 'zstd', commandArguments: ['-3', '-T0', '-f', '-o', archivePath] },
     * ]);
     */
    readonly pipeline: (
        stages: readonly ProgramStageInterface[],
        options?: ProgramPipelineOptionsInterface,
    ) => Promise<ProgramPipelineResultType>;
    /**
     * Finds a program as a shell would, the question before running it: a name holding a separator is taken as it is,
     * and any other is looked for in each directory of path, a list as `PATH` holds, in turn, the first file this user
     * may run winning. A directory in the list that is relative is read from the working directory, as a shell reads
     * it, so what is found is an absolute path. Undefined when nothing runnable is found, or path is undefined.
     *
     * @example
     * const git = Program.findOnPath('git', process.env.PATH); // '/usr/bin/git'
     */
    readonly findOnPath: (name: string, path: string | undefined) => string | undefined;
}

// Program as callers reach it: each call built over the Program in effect.
export const Program: ProgramInterface = {
    runWithLiveOutput: function(command, commandArguments, options) {
        return runWithLiveOutput(currentProgram(), command, commandArguments, options);
    },
    run: function(command, commandArguments, options) {
        return withTextOutput(runForBytes(currentProgram(), command, commandArguments, options));
    },
    runAsynchronously: async function(command, commandArguments, options) {
        return withTextOutput(await runForBytesAsynchronously(currentProgram(), command, commandArguments, options));
    },
    runForBytes: function(command, commandArguments, options) {
        return runForBytes(currentProgram(), command, commandArguments, options);
    },
    runForBytesAsynchronously: function(command, commandArguments, options) {
        return runForBytesAsynchronously(currentProgram(), command, commandArguments, options);
    },
    startChild: function(command, commandArguments, options) {
        return startChild(currentProgram(), command, commandArguments, options);
    },
    startInBackground: function(command, commandArguments, options) {
        return startInBackground(currentProgram(), command, commandArguments, options);
    },
    pipeline: function(stages, options = {}) {
        return runPipeline(currentProgram(), stages, options);
    },
    findOnPath,
};
