// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodeEvents from 'node:events';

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
            public readonly output: string = '',
        ) {
            super(message ?? `Process exited with code ${code}`);
        }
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
         * source marks that a TODO). A caller of this function should not have to supply
         * NODE_ENV to spawn a child, so the public option stays a plain dictionary and the
         * narrowing happens here, at the one place the value crosses into Node's typings.
         *
         * Cast rather than widen the option, because the looser type is the correct contract:
         * the environment is whatever the caller wants the child to see.
         */
        const environmentVariables = options.env as NodeJS.ProcessEnv | undefined;

        // If captureOutput, use pipe (either to capture+print or capture silently)
        // Otherwise, inherit to show output automatically
        const stdio = capturesOutput(options) ? 'pipe' : 'inherit';

        const child = NodeChildProcess.spawn(command, commandArguments, {
            stdio,
            env: environmentVariables,
            cwd: options.cwd,
            detached: false,
        });

        let output = '';

        if(capturesOutput(options)) {
            // One reader per stream, each holding its own partial line. A chunk
            // boundary lands wherever the pipe flushed, so the tail of a chunk is
            // usually half a line — it is held here until the rest arrives rather
            // than handed to the caller as if it were complete.
            const readStream = function(
                stream: NodeJS.ReadableStream | null,
                streamName: OutputStreamType,
                write: (text: string) => void,
            ): void {
                if(!stream) {
                    return;
                }
                let partialLine = '';
                /*
                 * The annotation is doing real work rather than restating something known.
                 * `ReadableStream.on` carries the loose EventEmitter signature, so `data` arrives
                 * as `any` and every read through it is unchecked. The previous annotation said
                 * `Buffer`; this says `Uint8Array`, which is the same object at runtime (every
                 * Buffer is a Uint8Array) and is the type that exists on every runtime rather than
                 * only on Node.
                 *
                 * The explicit decode is the point. `Buffer.toString()` returns text but
                 * `Uint8Array.toString()` returns "72,101,108", so narrowing the annotation alone
                 * would silently turn every line of subprocess output into comma-separated byte
                 * numbers while still type-checking. bytesToUtf8 makes the intent unmistakable.
                 */
                stream.on('data', function(data: Uint8Array) {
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
                            write(line + '\n');
                        }
                    }
                });
                stream.on('end', function() {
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
                        write(partialLine + '\n');
                    }
                    partialLine = '';
                });
            };

            readStream(child.stdout, 'stdout', function(text) {
                process.stdout.write(text);
            });
            readStream(child.stderr, 'stderr', function(text) {
                process.stderr.write(text);
            });
        }

        const [code, signal] = (await NodeEvents.once(child, 'exit')) as [number | null, NodeJS.Signals | null];

        if(code !== 0) {
            throw new ProgramError(code, signal, undefined, output);
        }

        return capturesOutput(options) ? output : undefined;
    }
}
