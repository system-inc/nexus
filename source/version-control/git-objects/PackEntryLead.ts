// The bytes of a git pack entry before its deflated content, read one at a time from where it starts.

export class PackEntryLead {
    readonly bytes: Uint8Array;
    position = 0;

    constructor(bytes: Uint8Array) {
        this.bytes = bytes;
    }

    // The next byte, or undefined when the pack ends first.
    readByte(): number | undefined {
        const next = this.bytes[this.position];
        if(next !== undefined) {
            this.position++;
        }
        return next;
    }

    // The next length bytes, or undefined when the pack ends first.
    readBytes(length: number): Uint8Array | undefined {
        if(this.position + length > this.bytes.length) {
            return undefined;
        }
        const read = this.bytes.subarray(this.position, this.position + length);
        this.position += length;
        return read;
    }
}
