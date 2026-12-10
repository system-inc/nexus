// A synchronous byte writer that keeps everything written to it in memory, each write apart, for code that hands bytes
// on and a reader that wants them back: a test's standard output, a report written to no file.

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import type { SynchronousByteWriterInterface } from '@nexus/source/streams/SynchronousByteWriter';

export class MemorySynchronousByteWriter implements SynchronousByteWriterInterface {
    // Each write's bytes, in the order they came, copied so a caller that reuses its buffer can't change them after.
    readonly writes: Uint8Array[] = [];

    readonly write = (bytes: Uint8Array): void => {
        this.writes.push(bytes.slice());
    };

    // Every byte written, joined in order.
    bytes(): Uint8Array {
        return concatenateBytes(this.writes);
    }

    // Every byte written, read as UTF-8 text.
    text(): string {
        return bytesToUtf8(this.bytes());
    }
}
