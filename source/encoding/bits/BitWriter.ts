/*
 * A writer of bits packed into bytes: bits appended one at a time, most significant first, into whole bytes, the last
 * one padded with zero bits, the bit order `BIP-158`'s Golomb-coded sets are written in.
 *
 * Pure, runtime neutral.
 */

export class BitWriter {
    private readonly bytes: number[] = [];
    private bitCount = 0;

    writeBit(bit: boolean): this {
        if(this.bitCount % 8 === 0) {
            this.bytes.push(0);
        }
        if(bit) {
            const index = this.bytes.length - 1;
            this.bytes[index] = (this.bytes[index] ?? 0) | (0x80 >>> (this.bitCount % 8));
        }
        this.bitCount++;
        return this;
    }

    // The low count bits of value, most significant first. Value is a safe non-negative integer.
    writeBits(value: number, count: number): this {
        if(!Number.isSafeInteger(value) || value < 0 || value >= 2 ** count) {
            throw new RangeError(`${value} is not a ${count}-bit unsigned integer.`);
        }
        for(let index = count - 1; index >= 0; index--) {
            this.writeBit(Math.floor(value / 2 ** index) % 2 === 1);
        }
        return this;
    }

    result(): Uint8Array<ArrayBuffer> {
        return Uint8Array.from(this.bytes);
    }
}
