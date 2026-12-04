// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';

export namespace Run {
    export interface ProgramOptionsBaseInterface {
        env?: DictionaryType<string | undefined>;
        /**
         * Working directory for the spawned process. Defaults to the
         * parent process's CWD when omitted. Set this when the child
         * tool resolves paths relative to its own CWD (e.g. drizzle-kit
         * reading `schema:` from a generated config) and you want that
         * resolution anchored somewhere other than where the user
         * happened to launch `base`.
         */
        cwd?: string;
    }

    // Which of the child's streams a line arrived on.
    export type OutputStreamType = 'stdout' | 'stderr';

    /**
     * One complete line the child wrote, delivered as it arrives.
     *
     * Line-buffered rather than chunk-buffered, because a chunk boundary falls
     * wherever the pipe happens to flush — mid-line, mid-word, mid-escape-code.
     * A caller deciding whether to print something can only decide it about a
     * whole line, so splitting is this module's job rather than every caller's.
     *
     * Return `true` to let the line through to the console, `false` to swallow
     * it. The line is captured either way, so a filtered line still reaches the
     * caller in `output` and still surfaces on failure.
     */
    export type OutputLineHandlerType = (line: string, stream: OutputStreamType) => boolean;

    export interface ProgramOptionsWithOutputInterface extends ProgramOptionsBaseInterface {
        captureOutput: true;
        /**
         * If true, suppress output to console while still capturing it.
         * Only applies when captureOutput is true.
         */
        silent?: boolean;
        /**
         * Called for each complete line the child writes, as it writes it.
         *
         * The seam that makes a long child process legible. `silent` is a
         * whole-stream switch: everything or nothing, and nothing is decided
         * before the child has said anything. Some children have exactly one
         * interesting line in a thousand — jest with a streaming reporter emits
         * a per-suite line among thousands of stack-trace lines — and for those,
         * the choice is not how much to show but which lines to show.
         *
         * Takes precedence over `silent` for whether a line prints: a handler
         * that returns true prints the line even in a silent run, which is the
         * whole point. `silent` still governs every line the handler declines.
         */
        onOutputLine?: OutputLineHandlerType;
    }

    export interface ProgramOptionsWithoutOutputInterface extends ProgramOptionsBaseInterface {
        captureOutput?: false | undefined;
    }

    export class ProgramError extends Error {
        constructor(
            public readonly code: number | null,
            public readonly signal: NodeJS.Signals | null,
            message?: string,
            /**
             * Whatever the program wrote before it failed, when the caller asked for
             * `captureOutput`. Carried on the error because a non-zero exit is exactly when that
             * text matters most: it was being captured into a local and thrown away, so a silent
             * caller reporting the failure had nothing but "Process exited with code 1" to show.
             */
            public readonly output = '',
        ) {
            super(message ?? `Process exited with code ${code}`);
        }
    }

    /*
     * The lower layer: one child process, started with exactly what the caller hands it and answered rather than
     * thrown. `program` is built on it, and so is anything that needs more than `program` gives: an environment that
     * inherits nothing, bytes on the child's standard input, a stop, and a bound on how long to wait for output that
     * something the child started holds open after the child is gone.
     */

    /**
     * What the child reads on its standard input.
     *
     * Bytes are written and the input then closed, so a child that reads to the end sees exactly them, and empty bytes
     * mean it reads nothing rather than this process's own input. `Inherit` hands it this process's own input.
     * `Unwritten` is a pipe that is neither written nor closed, so a child reading it waits until it exits; `program`
     * has always handed a capturing child that, and keeps it.
     */
    export type ChildInputType = Uint8Array | 'Inherit' | 'Unwritten';

    // Takes what the child writes on its two streams, as it writes it.
    export interface ChildOutputInterface {
        readonly standardOutput: (bytes: Uint8Array) => void;
        readonly standardError: (bytes: Uint8Array) => void;
        // Called once for each stream when it closes, after its last bytes, whether it ended or reading it stopped.
        readonly streamClosed?: (stream: OutputStreamType) => void;
    }

    export interface ChildOptionsInterface {
        /**
         * Every variable the child runs with, and nothing more: none of this process's own reach it unless they are
         * here. A caller that wants the child to inherit passes `process.env` itself, so the choice is always written
         * where the child is started.
         */
        environment: DictionaryType<string | undefined>;
        // Where the child runs. Absent is this process's working directory.
        directory?: string;
        standardInput: ChildInputType;
        // Absent hands the child this process's own output streams, so it writes to them directly.
        output?: ChildOutputInterface;
        /**
         * Stops the child when aborted, by sending `stopSignal` to the process its own spawn returned and to nothing
         * else. Whatever the child started is never signalled, so stopping a child that left a program running stops
         * only the child.
         */
        stop?: AbortSignal;
        // The signal a stop sends. Absent is `SIGTERM`, Node's own default.
        stopSignal?: NodeJS.Signals;
    }

    // How a child exited: the code it exited with, or the signal that ended it, and the other null.
    export interface ChildExitInterface {
        readonly code: number | null;
        readonly signal: NodeJS.Signals | null;
    }

    export interface ChildInterface {
        /**
         * Settles when the child exits. It rejects only when the child could not be started, never for how it
         * exited, so a non-zero code or a stop is an answer here rather than an error.
         */
        readonly exited: Promise<ChildExitInterface>;
        /**
         * Settles once both output streams have closed, so nothing more of the child's output will reach `output`.
         * A program the child started and left running may hold its output open long after the child has exited, so
         * this can settle much later than `exited`, or not at all until `stopReading` is called. With no `output` it
         * settles with `exited`, since there is nothing of this process's to read.
         */
        readonly outputEnded: Promise<void>;
        // Gives up on output still held open: both streams are closed from this side, and `outputEnded` then settles.
        readonly stopReading: () => void;
    }

    // Starts one child and answers at once with how to wait for it. The child runs whether or not anyone waits.
    export function startChild(
        command: string,
        commandArguments: readonly string[],
        options: ChildOptionsInterface,
    ): ChildInterface {
        const input = options.standardInput === 'Inherit' ? 'inherit' : 'pipe';
        const output = options.output === undefined ? 'inherit' : 'pipe';
        const child = NodeChildProcess.spawn(command, [...commandArguments], {
            // `NodeJS.ProcessEnv` may be widened by any package in the consuming project; see `program` for why the
            // public option stays a plain dictionary and is narrowed only here, where it crosses into Node's typings.
            env: options.environment as NodeJS.ProcessEnv,
            cwd: options.directory,
            stdio: [input, output, output],
            detached: false,
            signal: options.stop,
            killSignal: options.stopSignal,
        });

        const exited = new Promise<ChildExitInterface>(function(resolve, reject) {
            let started = false;
            child.once('spawn', function() {
                started = true;
            });
            /*
             * Every error is heard, not only the first. A stop ends the child with an AbortError, and an error with
             * no listener would crash this process. Only one that came before the child started means it never ran.
             */
            child.on('error', function(error) {
                if(!started) {
                    reject(error);
                }
            });
            child.once('exit', function(code, signal) {
                // A child that exited never reads its input again, so the pipe to it is let go.
                child.stdin?.destroy();
                resolve({ code, signal });
            });
        });

        if(child.stdin !== null) {
            // A child that exits without reading all of its input ends this write with a broken pipe, which is no
            // failure of the child's.
            child.stdin.on('error', function() {
                // Heard so that it does not crash this process, and otherwise let go.
            });
            if(options.standardInput instanceof Uint8Array) {
                child.stdin.end(options.standardInput);
            }
        }

        const childOutput = options.output;
        const childStandardOutput = child.stdout;
        const childStandardError = child.stderr;
        if(childOutput === undefined || childStandardOutput === null || childStandardError === null) {
            return {
                exited,
                // Nothing of this process's reads the child's output, so it has ended once the child has exited, or
                // could never start.
                outputEnded: exited.then(
                    function() {
                        // The child exited, so there is nothing left to wait for.
                    },
                    function() {
                        // The child never started, so it never had output to end.
                    },
                ),
                stopReading: function() {
                    // There is no reading of this process's to stop.
                },
            };
        }

        let openStreams = 2;
        const outputEnd = Promise.withResolvers<void>();
        const readStream = function(
            stream: NodeJS.ReadableStream,
            streamName: OutputStreamType,
            write: (bytes: Uint8Array) => void,
        ): void {
            // The annotation narrows the loose EventEmitter signature, which hands `data` over as `any`.
            stream.on('data', function(data: Uint8Array) {
                write(data);
            });
            stream.once('close', function() {
                childOutput.streamClosed?.(streamName);
                openStreams--;
                if(openStreams === 0) {
                    outputEnd.resolve();
                }
            });
        };
        readStream(childStandardOutput, 'stdout', childOutput.standardOutput);
        readStream(childStandardError, 'stderr', childOutput.standardError);

        return {
            exited,
            outputEnded: outputEnd.promise,
            stopReading: function() {
                childStandardOutput.destroy();
                childStandardError.destroy();
            },
        };
    }

    /**
     * Waits for a child's output to end once it has exited, for at most the bound, and answers whether it was still
     * held open then. Past the bound it stops the reading and waits for the streams to close, which they do promptly,
     * so nothing more is written to the caller's output once this answers.
     */
    export async function awaitOutputEnd(
        outputEnded: Promise<void>,
        stopReading: () => void,
        boundMilliseconds: number,
    ): Promise<boolean> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const boundPassed = new Promise<'Bound'>(function(resolve) {
            timer = setTimeout(function() {
                resolve('Bound');
            }, boundMilliseconds);
        });
        const first = await Promise.race([
            outputEnded.then(function(): 'Ended' {
                return 'Ended';
            }),
            boundPassed,
        ]);
        clearTimeout(timer);
        if(first === 'Ended') {
            return false;
        }
        stopReading();
        await outputEnded;
        return true;
    }

    export interface ChildEndInterface extends ChildExitInterface {
        // True when the child exited and something it started still held its output open past the bound, so the
        // waiting stopped and the output holds what was written until then.
        readonly heldOutput: boolean;
    }

    /**
     * Runs one child to its end: until it has exited and its output has ended, or the bound has passed since it
     * exited. Answers how it exited and never throws for it; it rejects only when the child could not be started.
     */
    export async function runChild(
        command: string,
        commandArguments: readonly string[],
        options: ChildOptionsInterface & { heldOutputBoundMilliseconds: number },
    ): Promise<ChildEndInterface> {
        const child = startChild(command, commandArguments, options);
        const exit = await child.exited;
        const heldOutput = await awaitOutputEnd(
            child.outputEnded,
            child.stopReading,
            options.heldOutputBoundMilliseconds,
        );
        return { code: exit.code, signal: exit.signal, heldOutput };
    }

    /*
     * Which overload the caller chose, read from the options rather than asserted.
     *
     * `captureOutput: true` is the discriminant between the two option shapes, so checking it
     * narrows `options` to the capturing shape, and `silent` and `onOutputLine` then read straight
     * off it with no cast.
     */
    function capturesOutput(options: ProgramOptionsBaseInterface): options is ProgramOptionsWithOutputInterface {
        return 'captureOutput' in options && options.captureOutput === true;
    }

    export async function program(
        command: string,
        commandArguments: string[],
        options: ProgramOptionsWithOutputInterface,
    ): Promise<string>;
    export async function program(
        command: string,
        commandArguments: string[],
        options?: ProgramOptionsWithoutOutputInterface,
    ): Promise<void>;
    export async function program(
        command: string,
        commandArguments: string[],
        options: ProgramOptionsBaseInterface = {},
    ): Promise<void | string> {
        const silent = capturesOutput(options) && options.silent === true;
        /*
         * `NodeJS.ProcessEnv` is an interface, so any package in the consuming project can widen
         * it, and Next.js does: it redeclares `NODE_ENV` as a required readonly field (its own
         * source marks that with a `TODO`). A caller of this function should not have to supply
         * NODE_ENV to spawn a child, so the public option stays a plain dictionary and the
         * narrowing happens in `startChild`, at the one place the value crosses into Node's
         * typings. With no environment given, the child inherits this process's own, as Node's
         * spawn always did here, so that choice is written here rather than left to a default.
         */
        const environment = options.env ?? process.env;

        let output = '';

        if(!capturesOutput(options)) {
            // Not capturing: the child reads and writes this process's own streams directly.
            const child = startChild(command, commandArguments, {
                environment,
                directory: options.cwd,
                standardInput: 'Inherit',
            });
            const exit = await child.exited;
            if(exit.code !== 0) {
                throw new ProgramError(exit.code, exit.signal);
            }
            return;
        }

        /*
         * One reader per stream, each holding its own partial line. A chunk boundary lands
         * wherever the pipe flushed, so the tail of a chunk is usually half a line. It is held
         * here until the rest arrives rather than handed to the caller as if it were complete.
         */
        const createStreamReader = function(
            streamName: OutputStreamType,
            write: (text: string) => void,
        ): { readonly read: (data: Uint8Array) => void; readonly close: () => void } {
            let partialLine = '';
            /*
             * The explicit decode is the point. `Buffer.toString()` returns text but
             * `Uint8Array.toString()` returns "72,101,108", so a byte chunk handed on as it
             * stands would turn every line of subprocess output into comma-separated byte
             * numbers while still type-checking. bytesToUtf8 makes the intent unmistakable.
             */
            const read = function(data: Uint8Array): void {
                const text = bytesToUtf8(data);
                output += text;

                // Nobody is inspecting lines, so pass the chunk straight
                // through. Reassembling lines for a caller that does not
                // look at them would be work with no reader.
                if(options.onOutputLine === undefined) {
                    if(!silent) {
                        write(text);
                    }
                    return;
                }

                const lines = (partialLine + text).split('\n');
                // The last element is whatever followed the final newline:
                // the empty string when the chunk ended cleanly, a partial
                // line otherwise. Either way it is not complete yet.
                partialLine = lines.pop() ?? '';
                for(const line of lines) {
                    /*
                     * The handler decides first and its yes is final — that
                     * is what lets one line through a silent run. Its no
                     * falls back to `silent`, so a handler that only claims
                     * the lines it cares about does not accidentally
                     * suppress a verbose run.
                     */
                    if(options.onOutputLine(line, streamName) || !silent) {
                        write(`${line}\n`);
                    }
                }
            };
            const close = function(): void {
                // A child that exits without a trailing newline still said
                // something, and dropping it would lose the last line of
                // exactly the runs that end abruptly.
                if(partialLine.length === 0) {
                    return;
                }
                if(options.onOutputLine === undefined) {
                    if(!silent) {
                        write(partialLine);
                    }
                    return;
                }
                if(options.onOutputLine(partialLine, streamName) || !silent) {
                    write(`${partialLine}\n`);
                }
                partialLine = '';
            };
            return { read, close };
        };

        const standardOutputReader = createStreamReader('stdout', function(text) {
            process.stdout.write(text);
        });
        const standardErrorReader = createStreamReader('stderr', function(text) {
            process.stderr.write(text);
        });

        /*
         * Answers when the child exits, not when its output ends, as `program` always has. Output
         * that arrives after the exit is still printed and the last partial line still flushed,
         * but the text answered is what was captured by then.
         */
        const child = startChild(command, commandArguments, {
            environment,
            directory: options.cwd,
            standardInput: 'Unwritten',
            output: {
                standardOutput: standardOutputReader.read,
                standardError: standardErrorReader.read,
                streamClosed: function(stream) {
                    if(stream === 'stdout') {
                        standardOutputReader.close();
                    }
                    else {
                        standardErrorReader.close();
                    }
                },
            },
        });
        const exit = await child.exited;

        if(exit.code !== 0) {
            throw new ProgramError(exit.code, exit.signal, undefined, output);
        }

        return output;
    }
}
