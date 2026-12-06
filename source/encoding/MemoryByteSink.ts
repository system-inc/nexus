// A byte sink that keeps everything written to it in memory, each write apart, for code that hands bytes on and a
// reader that wants them back: a test's standard output, a report written to no file.

// Dependencies - Nexus
import type { ByteSinkInterface } from '@nexus/source/encoding/ByteSink';

export class MemoryByteSink implements ByteSinkInterface {
    // Each write's bytes, in the order they came, copied so a writer that reuses its buffer can't change them after.
    readonly writes: Uint8Array[] = [];

    readonly write = (bytes: Uint8Array): void => {
        this.writes.push(bytes.slice());
    };

    // Every byte written, joined in order.
    bytes(): Uint8Array {
        const length = this.writes.reduce(function(total, written) {
            return total + written.length;
        }, 0);
        const joined = new Uint8Array(length);
        let offset = 0;
        for(const written of this.writes) {
            joined.set(written, offset);
            offset += written.length;
        }
        return joined;
    }

    // Every byte written, read as UTF-8 text.
    text(): string {
        return new TextDecoder().decode(this.bytes());
    }
}
