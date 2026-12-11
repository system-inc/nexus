/*
 * A reader of bits packed into bytes: the bits BitWriter writes, read back most significant first, refusing to run
 * past the last byte.
 *
 * Pure, runtime neutral.
 */

export class BitReader {
    private readonly source: Uint8Array;
    private bitOffset = 0;

    constructor(source: Uint8Array) {
        this.source = source;
    }

    get remainingBits(): number {
        return this.source.length * 8 - this.bitOffset;
    }

    readBit(): boolean {
        if(this.remainingBits <= 0) {
            throw new RangeError('The bit stream ends early.');
        }
        const byte = this.source[Math.floor(this.bitOffset / 8)] ?? 0;
        const bit = (byte & (0x80 >>> (this.bitOffset % 8))) !== 0;
        this.bitOffset++;
        return bit;
    }

    /*
     * Count bits as one unsigned integer, the first bit read the most significant. Taken a byte's worth
     * at a time rather than bit by bit, since a filter match reads one of these per set value.
     */
    readBits(count: number): number {
        if(count > this.remainingBits) {
            throw new RangeError('The bit stream ends early.');
        }
        let value = 0;
        let remaining = count;
        while(remaining > 0) {
            const bitInByte = this.bitOffset % 8;
            const taken = Math.min(8 - bitInByte, remaining);
            const byte = this.source[Math.floor(this.bitOffset / 8)] ?? 0;
            const bits = (byte >>> (8 - bitInByte - taken)) & ((1 << taken) - 1);
            value = value * 2 ** taken + bits;
            this.bitOffset += taken;
            remaining -= taken;
        }
        return value;
    }
}
