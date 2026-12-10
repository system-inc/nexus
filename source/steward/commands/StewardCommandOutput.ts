// Standard output and standard error, as the steward writes them. A frame is found only at the start of a line, and a
// runner often reads both streams joined into one log, so a step, or a program a step ran, that left half a line on
// either stream would hide the next frame from every reader and lose the report. The guard remembers whether the last
// byte written to each stream ended a line, and its line start view ends any open line before it writes.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type { SynchronousByteWriterInterface } from '@nexus/source/streams/SynchronousByteWriter';

// Whether bytes, when written, leave their stream in the middle of a line, or wasMidLine when they are empty.
function endsMidLine(bytes: Uint8Array, wasMidLine: boolean): boolean {
    return bytes.length > 0 ? bytes[bytes.length - 1] !== 0x0a : wasMidLine;
}

export class LineGuard implements SynchronousByteWriterInterface {
    readonly destination: SynchronousByteWriterInterface;
    midLine = false;
    errorMidLine = false;
    // The view that always starts on a fresh line: the steps' lines and the report's frames are written through it,
    // each in one call, so nothing lands inside them. Either stream left mid-line is ended by a newline on standard
    // output, which ends the line in a joined log too.
    readonly lineStart: SynchronousByteWriterInterface;
    // Standard error, written through so the guard sees where its last line stands.
    readonly standardError: SynchronousByteWriterInterface;

    constructor(destination: SynchronousByteWriterInterface, standardError: SynchronousByteWriterInterface) {
        this.destination = destination;
        this.lineStart = {
            write: (bytes: Uint8Array): void => {
                if(this.midLine || this.errorMidLine) {
                    this.write(utf8ToBytes('\n'));
                    this.errorMidLine = false;
                }
                this.write(bytes);
            },
        };
        this.standardError = {
            write: (bytes: Uint8Array): void => {
                standardError.write(bytes);
                this.errorMidLine = endsMidLine(bytes, this.errorMidLine);
            },
        };
    }

    // Writes the steps' own text as it is given.
    write(bytes: Uint8Array): void {
        this.destination.write(bytes);
        this.midLine = endsMidLine(bytes, this.midLine);
    }
}

// Text from a report or a step, readied for a person's terminal: a control character, which could move the cursor or
// clear the screen, is shown as its escape rather than obeyed.
export function plain(text: string): string {
    let shown = '';
    for(const character of text) {
        const code = character.codePointAt(0) ?? 0;
        if(code < 0x20 || (code >= 0x7f && code < 0xa0)) {
            shown += `\\u00${code.toString(16).padStart(2, '0')}`;
            continue;
        }
        shown += character;
    }
    return shown;
}

// Writes text as UTF-8 to a writer.
export function writeText(writer: SynchronousByteWriterInterface, text: string): void {
    writer.write(utf8ToBytes(text));
}
