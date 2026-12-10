/*
 * A program as a test scripts it, for a Program stand-in (ProgramAdapterInterface in Program.ts) to answer with: what
 * the program writes and how it ends, said once, and the process handle or the blocking run's ending made from it. A
 * stand-in then says what a program does rather than how a world carries it, as a simulation's programs will.
 *
 * @example
 * const program = testContext.fakeOf<ProgramAdapterInterface>('Program', {
 *     runBlocking: function() {
 *         return scriptedBlockingRun({ processIdentifier: 7, standardOutput: 'main\n' });
 *     },
 * });
 */

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type { ByteStreamReaderInterface, ByteStreamResultType } from '@nexus/source/streams/ByteStream';
import type {
    ProgramChildExitInterface,
    ProgramProcessBlockingResultType,
    ProgramProcessErrorInterface,
    ProgramProcessInterface,
    ProgramProcessStartedType,
    ProgramProcessStartSpecificationInterface,
} from '@nexus/source/system/ProgramTypes';

// What a scripted program does.
export interface ProgramScriptInterface {
    // The id its start answers. Only the stand-in ever sees it, and nothing signals it.
    readonly processIdentifier: number;
    // Why it couldn't start, when it couldn't; it then writes nothing and never exits.
    readonly startFailure?: ProgramProcessErrorInterface;
    // What it writes to each output stream, text as UTF-8. Absent is nothing.
    readonly standardOutput?: string | Uint8Array;
    readonly standardError?: string | Uint8Array;
    // The code it exits with. Absent is zero.
    readonly exitCode?: number;
}

// The bytes a script writes to one stream.
function scriptedBytes(written: string | Uint8Array | undefined): Uint8Array {
    if(written === undefined) return new Uint8Array();
    return typeof written === 'string' ? utf8ToBytes(written) : written;
}

// An output stream that gives its one piece to its reader, and closes once it is read or its reading stops.
function scriptedStream(bytes: Uint8Array): ByteStreamReaderInterface {
    const closing = Promise.withResolvers<ByteStreamResultType>();
    let stopped = false;
    return {
        pieces: async function*() {
            try {
                if(!stopped && bytes.byteLength > 0) yield bytes;
            }
            finally {
                closing.resolve({ outcome: 'Success' });
            }
        },
        closed: closing.promise,
        stopReading: function() {
            stopped = true;
            closing.resolve({
                outcome: 'Failure',
                failure: 'Stopped',
                message: 'reading stopped before the stream ended',
                code: undefined,
            });
        },
    };
}

/*
 * The handle a stand-in's startProcess answers for the specification it was given: it starts, writes what the script
 * says to each stream the specification pipes, and exits as soon as it has started, with the script's code, or with
 * the signal sent to it before then. Its input takes every write and keeps none.
 */
export function scriptedProcess(
    specification: ProgramProcessStartSpecificationInterface,
    script: ProgramScriptInterface,
): ProgramProcessInterface {
    const exit = Promise.withResolvers<ProgramChildExitInterface>();
    let running = false;
    const started: Promise<ProgramProcessStartedType> = Promise.resolve().then(function(): ProgramProcessStartedType {
        if(script.startFailure !== undefined) {
            return { outcome: 'Failure', ...script.startFailure };
        }
        running = true;
        void Promise.resolve().then(function() {
            if(running) {
                running = false;
                exit.resolve({ exitCode: script.exitCode ?? 0, signal: null });
            }
        });
        return { outcome: 'Success', processIdentifier: script.processIdentifier };
    });
    return {
        processIdentifier: script.startFailure === undefined ? script.processIdentifier : undefined,
        started,
        exited: exit.promise,
        isRunning: function() {
            return running;
        },
        signal: function(signal) {
            if(running) {
                running = false;
                exit.resolve({ exitCode: null, signal });
            }
        },
        input:
            specification.input === 'Pipe'
                ? {
                      write: async function() {
                          return running
                              ? { outcome: 'Success' }
                              : {
                                    outcome: 'Failure',
                                    failure: 'ReaderGone',
                                    message: 'the scripted process has exited',
                                    code: undefined,
                                };
                      },
                      end: async function() {
                          // The script reads nothing, so its input's end changes nothing.
                          return { outcome: 'Success' };
                      },
                  }
                : undefined,
        standardOutput:
            specification.standardOutput === 'Pipe' ? scriptedStream(scriptedBytes(script.standardOutput)) : undefined,
        standardError:
            specification.standardError === 'Pipe' ? scriptedStream(scriptedBytes(script.standardError)) : undefined,
        release: function() {
            // A scripted process holds nothing open.
        },
    };
}

// The ending a stand-in's runBlocking answers: the script run to its end, everything it writes captured.
export function scriptedBlockingRun(script: ProgramScriptInterface): ProgramProcessBlockingResultType {
    const started = script.startFailure === undefined;
    return {
        outcome: 'Success',
        ending: {
            processIdentifier: started ? script.processIdentifier : undefined,
            error: script.startFailure,
            exitCode: started ? (script.exitCode ?? 0) : null,
            signal: null,
            timedOut: false,
            outputTooLarge: false,
            standardOutput: started ? scriptedBytes(script.standardOutput) : new Uint8Array(),
            standardError: started ? scriptedBytes(script.standardError) : new Uint8Array(),
        },
    };
}
