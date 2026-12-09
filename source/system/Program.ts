/*
 * Program.run and Program.runAsynchronously return a completed command's output and exit status. Their runForBytes
 * counterparts preserve binary standard output. Arguments are passed directly to the executable.
 *
 * Program.runWithLiveOutput observes lines as they arrive and returns a transcript at exit. Program.startChild gives
 * the caller a running child to read, write, stop or wait for. Program.startInBackground returns a detached child's
 * process id. Program.pipeline connects commands with pipes and returns a result for each stage.
 *
 * Programs are a capability. `Program` is a door: each call asks currentProgram(), the Program runWithProgram handed
 * the work, or the entered environment's (see environment/Environment.ts), NativeProgram (NativeProgram.ts) in Node's,
 * the machine's own, outside every run, so a test can run its work
 * against a Program that records what it would run and answers as the test says, without one call site changing.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
// The native default, which stays until every entry enters an environment (#4pqzaac).
import { NativeProgram } from '@nexus/source/system/NativeProgram';
import type {
    ProgramBackgroundOptionsInterface,
    ProgramBackgroundResultType,
    ProgramLiveOutputOptionsInterface,
    ProgramLiveOutputResultType,
    ProgramPipelineOptionsInterface,
    ProgramPipelineResultType,
    ProgramResultType,
    ProgramRunAsynchronousOptionsInterface,
    ProgramRunOptionsInterface,
    ProgramStageInterface,
    ProgramStartOptionsInterface,
    ProgramStartResultType,
} from '@nexus/source/system/ProgramTypes';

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
     * await started.child.write(`${encodeJson(request)}\n`);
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
     * const started = await Program.startInBackground(process.execPath, [celebrationScript], {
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

const programs = defineCapability<ProgramInterface>(
    'Program',
    function(environment) {
        return environment.program;
    },
    // The native default stays until every entry enters an environment (#4pqzaac).
    function() {
        return NativeProgram;
    },
);

// The Program this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentProgram(): ProgramInterface {
    return programs.current();
}

// Runs work, and everything it awaits or schedules, against program, answering what work answers.
export function runWithProgram<Result>(program: ProgramInterface, work: () => Result): Result {
    return runWithEnvironment({ program }, work);
}

// The door: each call goes to the Program in effect.
export const Program: ProgramInterface = {
    runWithLiveOutput: function(command, commandArguments, options) {
        return currentProgram().runWithLiveOutput(command, commandArguments, options);
    },
    run: function(command, commandArguments, options) {
        return currentProgram().run(command, commandArguments, options);
    },
    runAsynchronously: function(command, commandArguments, options) {
        return currentProgram().runAsynchronously(command, commandArguments, options);
    },
    runForBytes: function(command, commandArguments, options) {
        return currentProgram().runForBytes(command, commandArguments, options);
    },
    runForBytesAsynchronously: function(command, commandArguments, options) {
        return currentProgram().runForBytesAsynchronously(command, commandArguments, options);
    },
    startChild: function(command, commandArguments, options) {
        return currentProgram().startChild(command, commandArguments, options);
    },
    startInBackground: function(command, commandArguments, options) {
        return currentProgram().startInBackground(command, commandArguments, options);
    },
    pipeline: function(stages, options) {
        return currentProgram().pipeline(stages, options);
    },
    findOnPath: function(name, path) {
        return currentProgram().findOnPath(name, path);
    },
};
