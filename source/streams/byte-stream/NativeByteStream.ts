/*
 * A Node stream as the house's byte stream (ByteStream.ts): a Readable as a reader, a Writable as a writer. Node says a
 * stream's failure as an error event or a thrown read; here it is heard from the start, so no error event ever ends
 * this process, and answered as a value, in the shared kinds (SystemFailure.ts).
 */

// Dependencies - Node
import type * as NodeStream from 'node:stream';

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import type {
    ByteStreamFailureInterface,
    ByteStreamReaderInterface,
    ByteStreamResultType,
    ByteStreamWriterInterface,
} from '@nexus/source/streams/ByteStream';
import { failureKindFromSystemNameAmong } from '@nexus/source/system/SystemFailure';

/*
 * Bytes Node handed over, a piece of a stream or an output spawnSync captured, as the plain bytes they are, empty for
 * none. Node hands a Buffer, which compares unequal to the same bytes held as a Uint8Array, so it is viewed as one,
 * without a copy.
 */
export function capturedBytes(bytes: Uint8Array | null | undefined): Uint8Array {
    if(bytes === null || bytes === undefined) {
        return new Uint8Array();
    }
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

// The shared kinds a stream's error may say; any other reads as Other.
const streamFailureKinds = ['Reset', 'ReaderGone'] as const;

// Node's error for a stream as the failure it says, by its code.
function streamFailure(error: unknown): ByteStreamFailureInterface {
    const code = isErrorNumberException(error) ? error.code : undefined;
    if(code === 'ERR_STREAM_DESTROYED' || code === 'ERR_STREAM_WRITE_AFTER_END') {
        return { outcome: 'Failure', failure: 'Closed', message: 'the stream is closed to writing', code };
    }
    return {
        outcome: 'Failure',
        failure: code === undefined ? 'Other' : failureKindFromSystemNameAmong(code, streamFailureKinds),
        message: `the stream failed: ${errorMessage(error)}`,
        code,
    };
}

// The answer for a read this side stopped before the stream's end.
const stoppedFailure: ByteStreamFailureInterface = {
    outcome: 'Failure',
    failure: 'Stopped',
    message: 'reading stopped before the stream ended',
    code: undefined,
};

// A Readable as a reader, by one reader.
export function nativeByteStreamReader(stream: NodeStream.Readable): ByteStreamReaderInterface {
    let stopped = false;
    let failure: ByteStreamFailureInterface | undefined;
    stream.on('error', function(error) {
        failure ??= streamFailure(error);
    });
    const closed = new Promise<ByteStreamResultType>(function(resolve) {
        stream.once('close', function() {
            if(failure !== undefined) {
                resolve(failure);
                return;
            }
            if(stream.readableEnded) {
                resolve({ outcome: 'Success' });
                return;
            }
            resolve(
                stopped
                    ? stoppedFailure
                    : {
                          outcome: 'Failure',
                          failure: 'Other',
                          message: 'the stream closed before its end',
                          code: undefined,
                      },
            );
        });
    });
    return {
        pieces: async function*() {
            try {
                for await(const piece of stream.iterator({ destroyOnReturn: false })) {
                    // A stream of objects is no stream of bytes, so reading one here is the caller's defect.
                    if(!(piece instanceof Uint8Array)) {
                        throw new TypeError('a byte stream reads only bytes, and this stream gave something else');
                    }
                    yield capturedBytes(piece);
                }
            }
            catch(error) {
                // Node's iterator throws the stream's own error, or that it closed before its end; either is the
                // world's, said by a code and answered by closed, so the pieces end here. Anything else goes on.
                if(!isErrorNumberException(error) || error.code === undefined) throw error;
            }
            finally {
                // A reader that leaves early lets the rest go, so the writer never waits on it.
                stream.resume();
            }
        },
        closed,
        stopReading: function() {
            if(!stream.destroyed) {
                stopped = true;
                stream.destroy();
            }
        },
    };
}

// A Writable as a writer.
export function nativeByteStreamWriter(stream: NodeStream.Writable): ByteStreamWriterInterface {
    let ended = false;
    let failure: ByteStreamFailureInterface | undefined;
    // A write whose reader has gone fails as an error event too, heard here so it never ends this process; the write
    // that met it answers it.
    stream.on('error', function(error) {
        failure ??= streamFailure(error);
    });
    return {
        write: function(bytes) {
            if(ended) {
                throw new TypeError('the stream was ended, so nothing more can be written to it');
            }
            if(stream.destroyed) {
                return Promise.resolve(
                    failure ?? {
                        outcome: 'Failure',
                        failure: 'Closed',
                        message: 'the stream is closed to writing',
                        code: undefined,
                    },
                );
            }
            return new Promise(function(resolve) {
                stream.write(bytes, function(error) {
                    resolve(error === null || error === undefined ? { outcome: 'Success' } : streamFailure(error));
                });
            });
        },
        end: function() {
            ended = true;
            return new Promise(function(resolve) {
                stream.end(function(error?: Error | null) {
                    resolve(error === null || error === undefined ? { outcome: 'Success' } : streamFailure(error));
                });
            });
        },
    };
}
