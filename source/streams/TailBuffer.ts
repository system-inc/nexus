// Keeps the last limit bytes written to it, and counts the bytes it let go.

// Dependencies - Nexus
import { concatenateBytes } from '@nexus/source/encoding/ByteEncoding';

export class TailBuffer {
    readonly limit: number;
    pieces: Uint8Array[] = [];
    kept = 0;
    dropped = 0;

    constructor(limit: number) {
        this.limit = limit;
    }

    write(bytes: Uint8Array): void {
        this.pieces.push(bytes.slice());
        this.kept += bytes.length;
        // Letting go only once twice the limit is held copies each byte at most a few times, however much is said.
        if(this.kept > 2 * this.limit) {
            this.trim();
        }
    }

    trim(): void {
        const excess = this.kept - this.limit;
        if(excess <= 0) {
            return;
        }
        const whole = concatenateBytes(this.pieces);
        this.pieces = [whole.slice(excess)];
        this.kept -= excess;
        this.dropped += excess;
    }

    // The bytes kept, at most the limit, and how many came before them.
    contents(): { readonly bytes: Uint8Array; readonly dropped: number } {
        this.trim();
        return { bytes: concatenateBytes(this.pieces), dropped: this.dropped };
    }
}
