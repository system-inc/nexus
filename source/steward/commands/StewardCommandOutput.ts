// Standard output, shared by the steps' own text, each step's line and the report's frames. A frame is found only at
// the start of a line, so a step that printed half a line would hide the next frame from every reader and lose the
// report. The guard remembers whether the last byte written ended a line, and its line start view ends any open line
// before it writes.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type { ByteSinkInterface } from '@nexus/source/encoding/ByteSink';

export class LineGuard implements ByteSinkInterface {
    readonly destination: ByteSinkInterface;
    midLine = false;
    // The view that always starts on a fresh line: the steps' lines and the report's frames are written through it,
    // each in one call, so nothing lands inside them.
    readonly lineStart: ByteSinkInterface;

    constructor(destination: ByteSinkInterface) {
        this.destination = destination;
        this.lineStart = {
            write: (bytes: Uint8Array): void => {
                if(this.midLine) {
                    this.write(utf8ToBytes('\n'));
                }
                this.write(bytes);
            },
        };
    }

    // Writes the steps' own text as it is given.
    write(bytes: Uint8Array): void {
        this.destination.write(bytes);
        if(bytes.length > 0) {
            this.midLine = bytes[bytes.length - 1] !== 0x0a;
        }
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

// Writes text as UTF-8 to a sink.
export function writeText(sink: ByteSinkInterface, text: string): void {
    sink.write(utf8ToBytes(text));
}
