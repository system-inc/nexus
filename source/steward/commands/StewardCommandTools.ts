// How a step runs an outside program: found on the path, run under the step's signal with exactly the variables it
// is handed, what it says passed on line by line with the project's root taken out, and its end kept for a Failure.

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import type { ByteSinkInterface } from '@nexus/source/encoding/ByteSink';
import { File } from '@nexus/source/file-system/File';
import { failureLines } from '@nexus/source/steward/report/StewardReportText';
import { Run } from '@nexus/source/system/Run';
import { compareCodePoints } from '@nexus/source/text/String';
import { isRelativePath } from '@nexus/source/validation/StringForm';

// How much of what a tool said runTool keeps: its last 4 MiB, many times what a Failure's lines hold, and bounded so a
// tool that talks without end can't take the machine's memory with it.
export const ToolOutputKept = 4 * 1024 * 1024;

// How long runTool waits, once a tool has exited, for its output to end when the Tool names no bound of its own. A
// tool's output ends when every program holding it has closed it, and a program the tool started and left running may
// hold it long after the tool is gone.
export const DefaultHeldOutputBoundMilliseconds = 10000;

// How a program a ToolRunner ran exited, and how to wait for the rest of its output.
export interface ToolExitInterface {
    // The code it exited with: 0, another code, or -1 when a signal stopped it.
    readonly code: number;
    // Settles once nothing more of the program's output will be written to the command's sinks. Absent means it has
    // ended already, as it has for a runner that answers only once all of it is read.
    readonly outputEnded?: Promise<void>;
    // Gives up on output still held open: what is still being read stops, and outputEnded then settles promptly.
    // runTool calls it once the output has stayed open past the tool's bound, so a runner that sets outputEnded sets
    // this too, or a run whose output is never let go waits on it without end.
    readonly stopReading?: () => void;
}

// One program for a ToolRunner to run.
export interface ToolCommandInterface {
    // The program, as find answered it.
    readonly path: string;
    readonly arguments: readonly string[];
    // Where it runs, an absolute path under the project's root, or under the tree under test for a Tool marked underTest.
    readonly directory: string;
    // Every variable the program runs with, as name=value, sorted by name and each name once: the run's own variables
    // with the Tool's set over them and its unset taken out. A runner hands the program these, and nothing of its own
    // process's.
    readonly variables: readonly string[];
    // What the program reads on its standard input, empty when the Tool gives none, so a program never reads the
    // steward's own standard input.
    readonly standardInput: Uint8Array;
    // Take what the program writes on each stream. They may be the same sink.
    readonly standardOutput: ByteSinkInterface;
    readonly standardError: ByteSinkInterface;
}

// How a run starts outside programs for its steps. fromProcess wires the real ones; a test hands fakes, so no test
// starts a program.
export interface ToolRunnerInterface {
    // The path of the program a name names, looked up on the path the steward runs with, or undefined when it isn't
    // there.
    readonly find: (name: string) => string | undefined;
    // Runs one program until it exits and answers how it exited. It stops the program when signal is aborted, and
    // rejects only when the program couldn't be started or waited for. It may answer before the program's output has
    // ended, since something the program started can hold it open after the program is gone: the ToolExit says how
    // runTool waits for the rest, and how it stops waiting.
    readonly run: (signal: AbortSignal, command: ToolCommandInterface) => Promise<ToolExitInterface>;
}

// An outside program a step asks runTool to run.
export interface ToolInterface {
    // The program, found on the path the steward runs with.
    readonly name: string;
    readonly arguments?: readonly string[];
    // Where it runs, relative to the project's root with forward slashes, or to the tree under test when underTest is
    // set. Absent is that tree's root.
    readonly directory?: string;
    /*
     * Says the tool runs the candidate's own code as the thing under test, such as a build or a test run of it, so it
     * runs in the tree StewardCommandContext.treeUnderTest answers: built from the base, with STEWARD_CANDIDATE naming
     * the candidate, the run's work tree, the candidate's tree copied writable with its dependencies installed, since the
     * checkout holds the base's; on any other run the project's root, as without it. A work tree that can't be made
     * answers its refusal, hold or failure, as treeUnderTest does, and the tool isn't run. A tool that only reads the
     * steward's own settings leaves it unset, so on a run built from the base it reads the checkout's, which are landed
     * code.
     */
    readonly underTest?: boolean;
    // When set, takes what the tool writes on standard output, whole and as written, for a step that reads it, such as
    // one that parses a tool's report. The result's output then keeps standard error alone. Unset, both streams go to
    // the output.
    readonly standardOutput?: ByteSinkInterface;
    // What the tool reads on its standard input. Absent is none: the tool reads an empty input, never the steward's
    // own.
    readonly standardInput?: Uint8Array;
    // Set for the tool over the run's own variables, replacing any of the same name, and unset names variables of the
    // run's that the tool runs without. Neither ever reads the process's own variables. A name in both is an error to
    // the step, since the step asked for two things at once.
    readonly variables?: ReadonlyMap<string, string>;
    readonly unset?: readonly string[];
    // How long runTool waits, once the tool has exited, for its output to end. Past it runTool stops waiting, keeps
    // what was said, and the result's heldOutput says so. Absent is DefaultHeldOutputBoundMilliseconds.
    readonly heldOutputBoundMilliseconds?: number;
    // When set, stops the tool when it is aborted, as the step's own signal does at the command's deadline. A step that
    // runs tools side by side and fails fast hands each the same stop and aborts it when one goes red, so every stop is
    // still the runner's signal to the process its own start returned, and nothing else. A tool this stopped rejects
    // with the stop's reason.
    readonly stop?: AbortSignal;
}

// How a tool's run ended, and what it said.
export class ToolResult {
    // The program's name, as the step gave it.
    readonly tool: string;
    // The code the tool exited with, -1 when a signal stopped it.
    readonly exitCode: number;
    // The end of what the tool said, at most ToolOutputKept bytes, with the project's root taken out of each line.
    readonly output: Uint8Array;
    // How many bytes the tool said before output that weren't kept, 0 when output is all of it.
    readonly outputCut: number;
    // How long it ran, until its output ended or runTool stopped waiting for it.
    readonly seconds: number;
    // True when the tool exited and something it started still held its output open past the tool's bound, so runTool
    // stopped waiting and output holds what was said until then. It fails nothing by itself: the step decides, and
    // heldOutputMessage words it.
    readonly heldOutput: boolean;

    constructor(
        tool: string,
        exitCode: number,
        output: Uint8Array,
        outputCut: number,
        seconds: number,
        heldOutput: boolean,
    ) {
        this.tool = tool;
        this.exitCode = exitCode;
        this.output = output;
        this.outputCut = outputCut;
        this.seconds = seconds;
        this.heldOutput = heldOutput;
    }

    // Whether the tool exited with any code but 0.
    failed(): boolean {
        return this.exitCode !== 0;
    }

    // What the tool said, as text.
    outputText(): string {
        return new TextDecoder().decode(this.output);
    }

    // In a sentence a step can give a Failure, that the tool exited and something it started still held its output,
    // and empty when nothing did.
    heldOutputMessage(): string {
        if(!this.heldOutput) {
            return '';
        }
        return `${this.tool} exited, and something it started still held its output open, so the steward stopped waiting and kept what was said until then`;
    }

    // The output's last lines held to a Failure's bounds, ready for its lines: at most 30, the first saying how many
    // came before when there were more, each at most 400 characters. When the output was cut, its first line is left
    // out, since it may be the end of a line whose start wasn't kept. When the output was held open past its bound,
    // the last line is heldOutputMessage, so a Failure built from them says why the output may stop short.
    lines(): string[] | undefined {
        let text = this.outputText();
        if(this.outputCut > 0) {
            const newline = text.indexOf('\n');
            text = newline < 0 ? '' : text.slice(newline + 1);
        }
        text = text.replace(/[\r\n]+$/u, '');
        const lines = text === '' ? [] : text.split('\n').map((line) => line.replace(/\r$/u, ''));
        if(this.heldOutput) {
            lines.push(this.heldOutputMessage());
        }
        if(lines.length === 0) {
            return undefined;
        }
        return failureLines(lines);
    }
}

// The variables a tool runs with: the run's own, with the tool's set over them and its unset taken out, as name=value
// sorted by name, each name once, so the same run hands the same tool the same list. Throws for a name both set and
// unset, or one no program could be handed.
export function toolVariables(runVariables: ReadonlyMap<string, string>, tool: ToolInterface): string[] {
    for(const name of tool.variables?.keys() ?? []) {
        if(name === '' || name.includes('=') || name.includes('\u0000')) {
            throw new Error(
                `steward: ${tool.name} is given a variable named ${JSON.stringify(name)}, and a variable's name is not empty and holds no = or NUL`,
            );
        }
    }
    for(const name of tool.unset ?? []) {
        if(tool.variables?.has(name) === true) {
            throw new Error(
                `steward: ${tool.name} is given the variable ${name} both to set and to unset, and a tool's variable is one or the other`,
            );
        }
    }
    const merged = new Map(runVariables);
    for(const [name, value] of tool.variables ?? []) {
        merged.set(name, value);
    }
    for(const name of tool.unset ?? []) {
        merged.delete(name);
    }
    return [...merged.keys()].sort(compareCodePoints).map((name) => `${name}=${merged.get(name) ?? ''}`);
}

// Waits for a program's output to end once it has exited, for at most bound, and answers whether it was still held
// open then. Past the bound it stops the reading and waits only for the readers to return, which they do promptly,
// so what was kept is never read while a reader may still write to it.
export function awaitOutput(exit: ToolExitInterface, boundMilliseconds: number): Promise<boolean> {
    if(exit.outputEnded === undefined) {
        return Promise.resolve(false);
    }
    return Run.awaitOutputEnd(
        exit.outputEnded,
        exit.stopReading ??
            function() {
                // A runner that names no way to stop reading answers promptly, so there is nothing to stop.
            },
        boundMilliseconds,
    );
}

// Checks a tool's directory, relative to the project's root, and answers where it runs.
export function toolDirectory(workingDirectory: string, tool: ToolInterface): string {
    if(tool.directory === undefined || tool.directory === '') {
        return workingDirectory;
    }
    if(!isRelativePath(tool.directory)) {
        throw new Error(
            `steward: a tool runs in a directory relative to the project's root, with no empty, . or .. segment, and was given ${JSON.stringify(tool.directory)}`,
        );
    }
    return NodePath.join(workingDirectory, ...tool.directory.split('/'));
}

// Whether a file this user may run is at path, a link followed to what it points to.
function isRunnable(path: string): boolean {
    if(!File.isExecutable(path)) {
        return false;
    }
    const status = File.status(path);
    return status.outcome === 'Success' && status.type === 'File';
}

// Finds a program on a path, as a shell would: a name holding a slash is taken as it is, and any other is looked for in
// each directory of the path in turn, the first file that can be run winning.
export function findOnPath(name: string, path: string | undefined): string | undefined {
    if(name.includes('/')) {
        return isRunnable(name) ? name : undefined;
    }
    for(const directory of (path ?? '').split(NodePath.delimiter)) {
        if(directory === '') {
            continue;
        }
        const candidate = NodePath.join(directory, name);
        if(isRunnable(candidate)) {
            return candidate;
        }
    }
    return undefined;
}

/*
 * Runs one program through nexus's Run layer, with the command's variables and none of the process's own, and answers
 * once it exits. When signal is aborted, the child process its own spawn returned is stopped with `SIGKILL`, a kill
 * the program can't trap, as Go's exec stops one, and nothing else: what the program started is never signalled. The
 * two output streams are read apart and handed on as each arrives, so when both go to one sink, the words keep their
 * order within a stream and arrive between streams as they come.
 */
export async function runToolCommand(signal: AbortSignal, command: ToolCommandInterface): Promise<ToolExitInterface> {
    const environment: Record<string, string> = {};
    for(const entry of command.variables) {
        const equals = entry.indexOf('=');
        if(equals > 0) {
            environment[entry.slice(0, equals)] = entry.slice(equals + 1);
        }
    }
    const child = Run.startChild(command.path, command.arguments, {
        environment,
        directory: command.directory,
        standardInput: command.standardInput,
        output: {
            standardOutput: function(bytes) {
                command.standardOutput.write(bytes);
            },
            standardError: function(bytes) {
                command.standardError.write(bytes);
            },
        },
        stop: signal,
        stopSignal: 'SIGKILL',
    });
    const exit = await child.exited;
    return { code: exit.code ?? -1, outputEnded: child.outputEnded, stopReading: child.stopReading };
}
