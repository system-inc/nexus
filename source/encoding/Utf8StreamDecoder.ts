/*
 * Reading UTF-8 that arrives in pieces, as a file read a range at a time or a socket's data does. A character's bytes
 * can be split between two pieces, and a piece decoded on its own turns each half into U+FFFD, so the text quietly
 * changes. Utf8StreamDecoder holds the bytes of a character not yet whole until the piece that completes it, and its
 * text, piece by piece and then finished, is always the text bytesToUtf8 reads from all the bytes at once.
 *
 * The platform's TextDecoder does this only when every call but the last passes `{ stream: true }` and the last passes
 * nothing, and a call that forgets either decodes without complaint; Node's StringDecoder spells its end `end()` and
 * keeps a byte order mark. Here each piece is decoded the one way and the end is its own call.
 */

// Dependencies - Nexus
import { byteView, type Utf8ByteOrderMarkType } from '@nexus/source/encoding/ByteEncoding';
import { BugError } from '@nexus/source/errors/Bug';

export interface Utf8StreamDecoderOptionsInterface {
    // What to do with a byte order mark at the start: Drop, the default, as bytesToUtf8 and fetch's text() do, or Keep.
    readonly byteOrderMark?: Utf8ByteOrderMarkType;
}

export class Utf8StreamDecoder {
    // Holds the bytes of a character cut off at a piece's end; bytes that aren't UTF-8 become U+FFFD, as bytesToUtf8's do.
    private readonly decoder: InstanceType<typeof TextDecoder>;
    private finished = false;

    constructor(options: Utf8StreamDecoderOptionsInterface = {}) {
        // ignoreBOM is the platform's spelling and, despite its name, keeps a byte order mark as a character.
        this.decoder = new TextDecoder('utf-8', { ignoreBOM: options.byteOrderMark === 'Keep' });
    }

    /*
     * The text the piece completes: its whole characters, with any held from the piece before in front, and a character
     * cut off at its end held for the next. Decoding after finish is the caller's defect, so it throws.
     */
    decode(piece: ArrayBuffer | ArrayBufferView): string {
        this.refuseFinished('decode');
        // Handed over as a DataView, the one view every runtime's TextDecoder takes: @types/node without the DOM
        // library lists the kinds of view it reads, and the ArrayBufferView interface isn't one of them.
        return this.decoder.decode(byteView(piece), { stream: true });
    }

    /*
     * Ends the text: a character still held, cut off by the end of the bytes, is said as U+FFFD, as reading the bytes
     * whole would say it; nothing held answers the empty text. Called again, or after it a decode, is the caller's
     * defect, so it throws.
     */
    finish(): string {
        this.refuseFinished('finish');
        this.finished = true;
        return this.decoder.decode();
    }

    private refuseFinished(call: string): void {
        if(this.finished) {
            throw new BugError(`Utf8StreamDecoder.${call}: called after it finished`);
        }
    }
}
