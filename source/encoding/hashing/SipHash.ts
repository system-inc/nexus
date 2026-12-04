/*
 * SipHash - SipHash-2-4, Aumasson and Bernstein's keyed hash ("SipHash: a fast short-input PRF", 2012):
 * a 128-bit key and any message in, a 64-bit value out.
 *
 * It exists here because `BIP-158` compact block filters hash every script with it, keyed by the block,
 * and neither `node:crypto` nor `crypto.subtle` carries it. The algorithm is the paper's section 2 and
 * the reference implementation's `siphash.c`: four 64-bit words of state seeded from the key, two
 * rounds per 8-byte little-endian message word, a last word holding the leftover bytes and the
 * message length's low byte, then 0xff into the third word and four more rounds.
 *
 * It lives under encoding, not security, because no adversary exists where it is used: a filter's key
 * is its block's hash, which anyone can read, so the hash only addresses content. security/cryptography
 * stays the folder where every import guards a secret.
 *
 * Each 64-bit word is held as two 32-bit halves, as Keccak.ts holds its lanes, so the rounds run on
 * plain numbers rather than BigInt. A light client hashes every wallet script once per block it
 * checks, tens of thousands of blocks over, so the hash is on its hot path. Only the result is a
 * bigint, since 64 bits don't fit a number.
 *
 * Pure, runtime neutral.
 */

/*
 * The state, v0 to v3, each as its low then high 32-bit half: v0 at 0 and 1, v1 at 2 and 3, v2 at 4
 * and 5, v3 at 6 and 7.
 */
type SipHashStateType = Uint32Array<ArrayBuffer>;

// vi += vj, with the low half's carry into the high half.
function addWord(state: SipHashStateType, target: number, source: number): void {
    const low = (state[target] ?? 0) + (state[source] ?? 0);
    state[target + 1] = ((state[target + 1] ?? 0) + (state[source + 1] ?? 0) + (low > 0xffffffff ? 1 : 0)) >>> 0;
    state[target] = low >>> 0;
}

// vi ^= vj.
function xorWord(state: SipHashStateType, target: number, source: number): void {
    state[target] = ((state[target] ?? 0) ^ (state[source] ?? 0)) >>> 0;
    state[target + 1] = ((state[target + 1] ?? 0) ^ (state[source + 1] ?? 0)) >>> 0;
}

// vi rotated left by 1 to 31 bits.
function rotateWordLeft(state: SipHashStateType, target: number, bits: number): void {
    const low = state[target] ?? 0;
    const high = state[target + 1] ?? 0;
    state[target] = ((low << bits) | (high >>> (32 - bits))) >>> 0;
    state[target + 1] = ((high << bits) | (low >>> (32 - bits))) >>> 0;
}

// vi rotated left by 32 bits, which swaps its halves.
function swapWordHalves(state: SipHashStateType, target: number): void {
    const low = state[target] ?? 0;
    state[target] = state[target + 1] ?? 0;
    state[target + 1] = low;
}

// The paper's SipRound, word offsets 0, 2, 4 and 6 for v0 to v3.
function sipRound(state: SipHashStateType): void {
    addWord(state, 0, 2);
    rotateWordLeft(state, 2, 13);
    xorWord(state, 2, 0);
    swapWordHalves(state, 0);
    addWord(state, 4, 6);
    rotateWordLeft(state, 6, 16);
    xorWord(state, 6, 4);
    addWord(state, 0, 6);
    rotateWordLeft(state, 6, 21);
    xorWord(state, 6, 0);
    addWord(state, 4, 2);
    rotateWordLeft(state, 2, 17);
    xorWord(state, 2, 4);
    swapWordHalves(state, 4);
}

// One message word, given as its halves, absorbed with two rounds: v3 ^= m, rounds, v0 ^= m.
function compressWord(state: SipHashStateType, low: number, high: number): void {
    state[6] = ((state[6] ?? 0) ^ low) >>> 0;
    state[7] = ((state[7] ?? 0) ^ high) >>> 0;
    sipRound(state);
    sipRound(state);
    state[0] = ((state[0] ?? 0) ^ low) >>> 0;
    state[1] = ((state[1] ?? 0) ^ high) >>> 0;
}

// The 32-bit little-endian integer at offset, reading past the end as zero bytes.
function readUint32LittleEndian(bytes: Uint8Array, offset: number, end: number): number {
    let value = 0;
    for(let index = 3; index >= 0; index--) {
        value = value * 256 + (offset + index < end ? (bytes[offset + index] ?? 0) : 0);
    }
    return value;
}

/*
 * SipHash-2-4 of message under a 16-byte key, as the 64-bit integer the reference implementation's
 * output bytes spell little-endian. The key's first 8 bytes are k0 and the last 8 are k1, each read
 * little-endian, which is how `BIP-158` keys a filter with the block hash's first 16 bytes.
 */
export function sipHash24(key: Uint8Array, message: Uint8Array): bigint {
    if(key.length !== 16) {
        throw new RangeError(`A SipHash key is 16 bytes, not ${key.length}.`);
    }
    const key0Low = readUint32LittleEndian(key, 0, 16);
    const key0High = readUint32LittleEndian(key, 4, 16);
    const key1Low = readUint32LittleEndian(key, 8, 16);
    const key1High = readUint32LittleEndian(key, 12, 16);
    // The paper's initialization constants, "somepseudorandomlygeneratedbytes" read as four words.
    const state: SipHashStateType = new Uint32Array([
        (key0Low ^ 0x70736575) >>> 0,
        (key0High ^ 0x736f6d65) >>> 0,
        (key1Low ^ 0x6e646f6d) >>> 0,
        (key1High ^ 0x646f7261) >>> 0,
        (key0Low ^ 0x6e657261) >>> 0,
        (key0High ^ 0x6c796765) >>> 0,
        (key1Low ^ 0x79746573) >>> 0,
        (key1High ^ 0x74656462) >>> 0,
    ]);

    const wholeWordsEnd = message.length - (message.length % 8);
    for(let offset = 0; offset < wholeWordsEnd; offset += 8) {
        compressWord(
            state,
            readUint32LittleEndian(message, offset, message.length),
            readUint32LittleEndian(message, offset + 4, message.length),
        );
    }
    // The last word: the leftover bytes, zero padded, with the length's low byte as its top byte.
    const lastHigh =
        (readUint32LittleEndian(message, wholeWordsEnd + 4, message.length) | ((message.length & 0xff) << 24)) >>> 0;
    compressWord(state, readUint32LittleEndian(message, wholeWordsEnd, message.length), lastHigh);

    state[4] = ((state[4] ?? 0) ^ 0xff) >>> 0;
    for(let round = 0; round < 4; round++) {
        sipRound(state);
    }
    const low = ((state[0] ?? 0) ^ (state[2] ?? 0) ^ (state[4] ?? 0) ^ (state[6] ?? 0)) >>> 0;
    const high = ((state[1] ?? 0) ^ (state[3] ?? 0) ^ (state[5] ?? 0) ^ (state[7] ?? 0)) >>> 0;
    return (BigInt(high) << 32n) | BigInt(low);
}
