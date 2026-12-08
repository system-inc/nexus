// Splits bytes into lines without their newlines, keeping at most limit + 1 bytes of a line when a limit is set, so a
// reader never holds an ordinary line of any length.

// Dependencies - Nexus
import { concatenateBytes } from '@nexus/source/encoding/ByteEncoding';

export class LineSplitter {
    readonly limit: number | undefined;
    readonly onLine: (line: Uint8Array, tooLong: boolean) => void;
    pieces: Uint8Array[] = [];
    kept = 0;
    tooLong = false;
    // Whether anything of the current line has arrived, so a source that ends right after a newline has no last line.
    started = false;

    constructor(limit: number | undefined, onLine: (line: Uint8Array, tooLong: boolean) => void) {
        this.limit = limit;
        this.onLine = onLine;
    }

    push(chunk: Uint8Array): void {
        let start = 0;
        while(start < chunk.length) {
            const newline = chunk.indexOf(0x0a, start);
            const end = newline < 0 ? chunk.length : newline;
            this.keep(chunk.subarray(start, end));
            this.started = true;
            if(newline < 0) {
                return;
            }
            this.emit();
            start = newline + 1;
        }
    }

    // Ends the input: a last line without its newline is read as if it had one.
    finish(): void {
        if(this.started) {
            this.emit();
        }
    }

    keep(segment: Uint8Array): void {
        if(segment.length === 0) {
            return;
        }
        if(this.limit === undefined) {
            this.pieces.push(segment.slice());
            this.kept += segment.length;
            return;
        }
        const room = this.limit + 1 - this.kept;
        if(room > 0) {
            const taken = segment.subarray(0, Math.min(room, segment.length));
            this.pieces.push(taken.slice());
            this.kept += taken.length;
        }
        if(this.kept > this.limit) {
            this.tooLong = true;
        }
    }

    emit(): void {
        const line = concatenateBytes(this.pieces);
        const tooLong = this.tooLong;
        this.pieces = [];
        this.kept = 0;
        this.tooLong = false;
        this.started = false;
        this.onLine(line, tooLong);
    }
}
