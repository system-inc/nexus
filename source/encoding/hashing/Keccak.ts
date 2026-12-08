/*
 * Keccak - the Keccak-256 hash, as Ethereum uses it for addresses, transaction hashes and signed
 * messages.
 *
 * Keccak-256 is not SHA3-256. `FIPS 202` standardized Keccak with a different padding byte (0x06 where
 * the original submission used 0x01), so `crypto.subtle` and `node:crypto`'s `sha3-256` give a
 * different digest for every input. Ethereum froze the original before the standard changed it, and
 * no runtime ships that one, so it lives here. The parameters are the submission's Keccak[r=1088,
 * c=512] with a 256-bit output, the variant the Keccak team's ShortMsgKAT_256 known answers cover.
 *
 * Each 64-bit lane is held as two 32-bit halves, low then high, so the permutation runs on plain
 * numbers rather than BigInt. That is what lets a vanity grind hash tens of thousands of addresses a
 * second. The round constants, rotation offsets and lane order are derived from the specification's
 * own recurrences when this module loads, rather than typed in as tables, so there is no table to
 * mistype; the known answer tests prove the derivation.
 */

// The bytes absorbed per permutation: 1600 state bits less the 512-bit capacity.
const rateBytes = 136;
const roundCount = 24;

// The round constants' low and high halves, from the specification's linear feedback shift register.
const roundConstantsLow = new Uint32Array(roundCount);
const roundConstantsHigh = new Uint32Array(roundCount);
// For each step of the combined rho and pi walk: the lane it lands in, and how far it rotates.
const piLanes = new Uint8Array(roundCount);
const rhoOffsets = new Uint8Array(roundCount);

(function deriveTables(): void {
    /*
     * `FIPS 202` Algorithm 5: rc(t) is the low bit of an 8-bit register stepped t times, shifting toward
     * the high end and folding bit 8 back in as 0x71. Round i's constant has bit 2^j - 1 set to
     * rc(j + 7i), so walking t upward sets every round's bits in order.
     */
    let register = 1;
    for(let round = 0; round < roundCount; round++) {
        let low = 0;
        let high = 0;
        for(let bit = 0; bit < 7; bit++) {
            if((register & 1) === 1) {
                const position = (1 << bit) - 1;
                if(position < 32) {
                    low |= 1 << position;
                }
                else {
                    high |= 1 << (position - 32);
                }
            }
            register <<= 1;
            if((register & 0x100) !== 0) {
                register ^= 0x171;
            }
        }
        roundConstantsLow[round] = low >>> 0;
        roundConstantsHigh[round] = high >>> 0;
    }
    // The pi permutation walks (x, y) to (y, 2x + 3y) from (1, 0), and step t rotates by (t + 1)(t + 2) / 2.
    let x = 1;
    let y = 0;
    for(let step = 0; step < roundCount; step++) {
        [x, y] = [y, (2 * x + 3 * y) % 5];
        piLanes[step] = x + 5 * y;
        rhoOffsets[step] = (((step + 1) * (step + 2)) / 2) % 64;
    }
})();

/*
 * Keccak-f[1600] in place, on 25 lanes as 50 halves (lane i's low half at 2i, high half at 2i + 1).
 * Rotations by 0 and 32 are spelled out because a JavaScript shift by 32 is a shift by 0. Every index
 * here is in range by construction (the state is 50 halves, the column scratch 10), so each `?? 0`
 * exists only because the compiler can't see that, and never supplies a value.
 */
function keccakPermute(state: Uint32Array, columns: Uint32Array): void {
    for(let round = 0; round < roundCount; round++) {
        // Theta: every lane takes the parity of the two neighbouring columns, one of them rotated by 1.
        for(let column = 0; column < 10; column++) {
            columns[column] =
                (state[column] ?? 0) ^
                (state[column + 10] ?? 0) ^
                (state[column + 20] ?? 0) ^
                (state[column + 30] ?? 0) ^
                (state[column + 40] ?? 0);
        }
        for(let column = 0; column < 10; column += 2) {
            const previous = (column + 8) % 10;
            const next = (column + 2) % 10;
            const nextLow = columns[next] ?? 0;
            const nextHigh = columns[next + 1] ?? 0;
            const low = (columns[previous] ?? 0) ^ ((nextLow << 1) | (nextHigh >>> 31));
            const high = (columns[previous + 1] ?? 0) ^ ((nextHigh << 1) | (nextLow >>> 31));
            for(let row = 0; row < 50; row += 10) {
                state[column + row] = (state[column + row] ?? 0) ^ low;
                state[column + row + 1] = (state[column + row + 1] ?? 0) ^ high;
            }
        }
        // Rho and pi together: carry lane 1 around the pi cycle, rotating each lane as it moves.
        let carriedLow = state[2] ?? 0;
        let carriedHigh = state[3] ?? 0;
        for(let step = 0; step < roundCount; step++) {
            const lane = (piLanes[step] ?? 0) * 2;
            const offset = rhoOffsets[step] ?? 0;
            const nextLow = state[lane] ?? 0;
            const nextHigh = state[lane + 1] ?? 0;
            if(offset === 0) {
                state[lane] = carriedLow;
                state[lane + 1] = carriedHigh;
            }
            else if(offset < 32) {
                state[lane] = (carriedLow << offset) | (carriedHigh >>> (32 - offset));
                state[lane + 1] = (carriedHigh << offset) | (carriedLow >>> (32 - offset));
            }
            else if(offset === 32) {
                state[lane] = carriedHigh;
                state[lane + 1] = carriedLow;
            }
            else {
                const shift = offset - 32;
                state[lane] = (carriedHigh << shift) | (carriedLow >>> (32 - shift));
                state[lane + 1] = (carriedLow << shift) | (carriedHigh >>> (32 - shift));
            }
            carriedLow = nextLow;
            carriedHigh = nextHigh;
        }
        // Chi: each lane is mixed with the two to its right in its row.
        for(let row = 0; row < 50; row += 10) {
            for(let column = 0; column < 10; column++) {
                columns[column] = state[row + column] ?? 0;
            }
            for(let column = 0; column < 10; column++) {
                state[row + column] =
                    (columns[column] ?? 0) ^ (~(columns[(column + 2) % 10] ?? 0) & (columns[(column + 4) % 10] ?? 0));
            }
        }
        // Iota: the round constant breaks the symmetry between rounds.
        state[0] = (state[0] ?? 0) ^ (roundConstantsLow[round] ?? 0);
        state[1] = (state[1] ?? 0) ^ (roundConstantsHigh[round] ?? 0);
    }
}

// XORs one rate's worth of bytes, starting at offset, into the state's lanes, little-endian.
function keccakAbsorbBlock(state: Uint32Array, block: Uint8Array, offset: number): void {
    for(let word = 0; word < rateBytes / 4; word++) {
        const byteIndex = offset + word * 4;
        const littleEndianWord =
            (block[byteIndex] ?? 0) |
            ((block[byteIndex + 1] ?? 0) << 8) |
            ((block[byteIndex + 2] ?? 0) << 16) |
            ((block[byteIndex + 3] ?? 0) << 24);
        state[word] = (state[word] ?? 0) ^ littleEndianWord;
    }
}

// The Keccak-256 digest of bytes: 32 bytes, as Ethereum computes it.
export function keccak256(input: Uint8Array): Uint8Array<ArrayBuffer> {
    const state = new Uint32Array(50);
    const columns = new Uint32Array(10);
    let offset = 0;
    for(; offset + rateBytes <= input.length; offset += rateBytes) {
        keccakAbsorbBlock(state, input, offset);
        keccakPermute(state, columns);
    }
    // The last, partial block, padded the original submission's way: 0x01 after the message, 0x80 at the end.
    const lastBlock = new Uint8Array(rateBytes);
    lastBlock.set(input.subarray(offset));
    lastBlock[input.length - offset] = (lastBlock[input.length - offset] ?? 0) ^ 0x01;
    lastBlock[rateBytes - 1] = (lastBlock[rateBytes - 1] ?? 0) ^ 0x80;
    keccakAbsorbBlock(state, lastBlock, 0);
    keccakPermute(state, columns);

    const digest = new Uint8Array(32);
    for(let word = 0; word < 8; word++) {
        const value = state[word] ?? 0;
        digest[word * 4] = value & 0xff;
        digest[word * 4 + 1] = (value >>> 8) & 0xff;
        digest[word * 4 + 2] = (value >>> 16) & 0xff;
        digest[word * 4 + 3] = value >>> 24;
    }
    return digest;
}
