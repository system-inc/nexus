/*
 * Threads that compress the pieces of one StreamCompression.compress at once, each piece into a whole Zstandard frame
 * of its own, so a compress uses every core where Node's Zstandard stream uses one.
 *
 * Each thread is a worker of Node's running a few lines of plain JavaScript that call Node's zstdCompressSync with the
 * parameters it was started with, so a worker loads no TypeScript and no loader. A piece's bytes are moved to its
 * worker, and the frame moved back, rather than copied.
 *
 * Node can't hand this to zstd's own threads (ZSTD_c_nbWorkers) except in zstdCompressSync. With threads, zstd's
 * ZSTD_e_continue may take part of a write and return, and Node's zlib.js (line 580 in Node 24.14) reads input left over
 * with room left for output as the stream's end and ends the output early. Its stream and its asynchronous
 * zstdCompress both write with ZSTD_e_continue: 36 MB written to createZstdCompress with 16 workers in 1000-byte pieces
 * ended with no bytes and then ERR_STREAM_PUSH_AFTER_EOF, and zstdCompress of 123 MB with 16 workers answered 0 bytes
 * and no error. Only zstdCompressSync, which writes with ZSTD_e_end, takes every byte, and it blocks its thread, so it
 * runs here on threads of its own.
 */

// Dependencies - Node
import * as NodeWorkerThreads from 'node:worker_threads';

// What a worker runs: it compresses each piece it is sent and sends back the frame, or why zstdCompressSync threw.
const workerSource = `
const { parentPort, workerData } = require('node:worker_threads');
const { zstdCompressSync } = require('node:zlib');
parentPort.on('message', function(piece) {
    let frame;
    try {
        const compressed = zstdCompressSync(new Uint8Array(piece.buffer, 0, piece.length), { params: workerData.parameters });
        frame = new Uint8Array(compressed);
    }
    catch(error) {
        parentPort.postMessage({ thrown: error instanceof Error ? error.message : String(error) });
        return;
    }
    parentPort.postMessage({ buffer: frame.buffer, length: frame.length }, [frame.buffer]);
});
`;

// What a worker sends back for a piece.
type WorkerAnswerType = { readonly buffer: ArrayBuffer; readonly length: number } | { readonly thrown: string };

/*
 * How a piece ended: its frame, or the error that stopped it, as a worker that ran out of memory, or the workers being
 * terminated before it was done. An answer rather than a rejection, so a piece nobody waits on any more, after its call
 * failed, rejects nowhere.
 */
export type CompressedPieceType =
    | { readonly outcome: 'Compressed'; readonly frame: Uint8Array<ArrayBuffer> }
    | { readonly outcome: 'Thrown'; readonly thrown: Error };

export interface CompressionWorkersInterface {
    /*
     * Compresses a piece on the next free thread, its bytes moved there, so the caller's piece is empty once handed
     * over, and answers its frame. A piece waits for a thread while every thread is busy.
     */
    readonly compress: (piece: Uint8Array<ArrayBuffer>) => Promise<CompressedPieceType>;
    // Ends every thread. A piece not yet done answers Thrown. Called again it does nothing more.
    readonly terminate: () => Promise<void>;
}

// Starts the threads for one call: at most threads of them, each started only when a piece finds every other busy.
export type StartCompressionWorkersType = (
    threads: number,
    parameters: Readonly<Record<number, number>>,
) => CompressionWorkersInterface;

// A piece handed to compress, with how its answer is settled.
interface PieceJobInterface {
    readonly piece: Uint8Array<ArrayBuffer>;
    readonly settle: (compressed: CompressedPieceType) => void;
}

// A piece's bytes in a buffer of their own, starting at its start, which a move hands over whole.
function ownBuffer(piece: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
    return piece.byteOffset === 0 ? piece : piece.slice();
}

/**
 * Starts the threads one StreamCompression.compress uses, which it terminates at its end, however it ends.
 *
 * @example
 * const workers = startCompressionWorkers(Machine.processorCount(), zstandardParameters({ format: 'Zstandard' }));
 * const compressed = await workers.compress(piece);
 * await workers.terminate();
 */
export function startCompressionWorkers(
    threads: number,
    parameters: Readonly<Record<number, number>>,
): CompressionWorkersInterface {
    const idle: NodeWorkerThreads.Worker[] = [];
    const every: NodeWorkerThreads.Worker[] = [];
    const running = new Map<NodeWorkerThreads.Worker, PieceJobInterface>();
    const waiting: PieceJobInterface[] = [];
    let terminated = false;

    // Settles the piece a worker was running, if it was running one.
    function settleRunning(worker: NodeWorkerThreads.Worker, compressed: CompressedPieceType): void {
        const job = running.get(worker);
        running.delete(worker);
        job?.settle(compressed);
    }

    // Starts one more thread, which takes a piece at a time until it is terminated.
    function startWorker(): NodeWorkerThreads.Worker {
        // No execArgv, so a loader this process runs under, as tsx, isn't loaded again into every thread.
        const worker = new NodeWorkerThreads.Worker(workerSource, {
            eval: true,
            execArgv: [],
            workerData: { parameters },
        });
        worker.on('message', function(answer: WorkerAnswerType) {
            settleRunning(
                worker,
                'thrown' in answer
                    ? { outcome: 'Thrown', thrown: new Error(`zstd could not compress a piece: ${answer.thrown}`) }
                    : { outcome: 'Compressed', frame: new Uint8Array(answer.buffer, 0, answer.length) },
            );
            idle.push(worker);
            dispatch();
        });
        // A worker that failed, as one out of memory does, ends, so its piece fails, and exit says the rest.
        worker.on('error', function(error: unknown) {
            settleRunning(worker, {
                outcome: 'Thrown',
                thrown: Error.isError(error) ? error : new Error(String(error)),
            });
        });
        worker.on('exit', function(code) {
            const thrown = new Error(
                terminated
                    ? 'the compression threads were terminated before the piece was compressed'
                    : `a compression thread ended with code ${String(code)} before its piece was compressed`,
            );
            settleRunning(worker, { outcome: 'Thrown', thrown });
            // A thread that ended is no longer one of the threads, so a piece still waiting starts another.
            for(const workers of [idle, every]) {
                const index = workers.indexOf(worker);
                if(index >= 0) {
                    workers.splice(index, 1);
                }
            }
            dispatch();
        });
        every.push(worker);
        return worker;
    }

    // Hands waiting pieces to free workers, starting one while fewer than threads run.
    function dispatch(): void {
        if(terminated) {
            return;
        }
        while(waiting.length > 0) {
            const worker = idle.pop() ?? (every.length < threads ? startWorker() : undefined);
            if(worker === undefined) {
                return;
            }
            const job = waiting.shift();
            if(job === undefined) {
                idle.push(worker);
                return;
            }
            running.set(worker, job);
            worker.postMessage({ buffer: job.piece.buffer, length: job.piece.length }, [job.piece.buffer]);
        }
    }

    return {
        compress: function(piece) {
            const owned = ownBuffer(piece);
            return new Promise<CompressedPieceType>(function(resolve) {
                if(terminated) {
                    resolve({
                        outcome: 'Thrown',
                        thrown: new Error('the compression threads were terminated before the piece was compressed'),
                    });
                    return;
                }
                waiting.push({ piece: owned, settle: resolve });
                dispatch();
            });
        },
        terminate: async function() {
            if(terminated) {
                return;
            }
            terminated = true;
            for(const job of waiting.splice(0)) {
                job.settle({
                    outcome: 'Thrown',
                    thrown: new Error('the compression threads were terminated before the piece was compressed'),
                });
            }
            await Promise.all(
                every.map(function(worker) {
                    return worker.terminate();
                }),
            );
        },
    };
}
