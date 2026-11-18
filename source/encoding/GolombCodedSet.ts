/*
 * GolombCodedSet - a compact probabilistic set, the structure `BIP-158` compact block filters are made
 * of: membership answers "maybe" for every item in the set and, for one outside it, "no" except at a
 * false-positive rate of 1 in M.
 *
 * The construction is `BIP-158`'s "Golomb-Coded Sets" section, kept general so nothing about Bitcoin
 * lives here: the caller supplies the hash, the Rice parameter P and the rate M.
 * - Each of the N distinct items is hashed to a 64-bit value and mapped into [0, N times M) by
 *   multiplying and keeping the high 64 bits, Lemire's fast range reduction, which `BIP-158` uses in
 *   place of a modulo.
 * - The values are sorted, and each one's difference from the last is written with Golomb-Rice coding:
 *   the quotient by 2^P in unary (that many 1 bits and a 0), then the remainder's P bits.
 * - Bits are written most significant first and the last byte is padded with zero bits.
 * - Matching hashes the queried items the same way, sorts them, and walks them beside the decoded set
 *   in one sorted merge, so checking many items costs one pass over the set.
 *
 * The values are plain numbers, so N times M must be a safe integer (below 2^53). `BIP-158`'s basic
 * filter, M = 784931, stays inside that for any block a CompactSize can count.
 *
 * Pure, runtime neutral.
 */

// Dependencies - Nexus
import { BitStreamReader } from '@nexus/source/encoding/BitStreamReader';
import { BitStreamWriter } from '@nexus/source/encoding/BitStreamWriter';
import { bytesToHex } from '@nexus/source/encoding/ByteEncoding';

// `BIP-158`'s golomb_encode: value's quotient by 2^riceParameter in unary, then its remainder in riceParameter bits.
export function golombRiceEncode(writer: BitStreamWriter, value: number, riceParameter: number): void {
    const divisor = 2 ** riceParameter;
    const quotient = Math.floor(value / divisor);
    for(let index = 0; index < quotient; index++) {
        writer.writeBit(true);
    }
    writer.writeBit(false);
    writer.writeBits(value % divisor, riceParameter);
}

// `BIP-158`'s golomb_decode, the inverse of golombRiceEncode.
export function golombRiceDecode(reader: BitStreamReader, riceParameter: number): number {
    let quotient = 0;
    while(reader.readBit()) {
        quotient++;
    }
    return quotient * 2 ** riceParameter + reader.readBits(riceParameter);
}

export interface GolombCodedSetParametersInterface {
    // P, how many low bits of each difference are written as they are rather than in unary.
    readonly riceParameter: number;
    // M, the inverse of the false-positive rate: N items hash into [0, N times M).
    readonly inverseFalsePositiveRate: number;
    // An item's 64-bit hash, an integer in [0, 2^64), uniform over that range.
    readonly hashItem: (item: Uint8Array) => bigint;
}

export interface GolombCodedSetInterface {
    // N, how many distinct items the set was built from.
    readonly itemCount: number;
    // The Golomb-Rice coded differences, zero padded to a whole byte. Empty when N is zero.
    readonly encoded: Uint8Array;
}

// N times M, the range items hash into, refused when it's past what a number holds exactly.
function hashRange(itemCount: number, parameters: GolombCodedSetParametersInterface): number {
    const range = itemCount * parameters.inverseFalsePositiveRate;
    if(!Number.isSafeInteger(range) || range < 0) {
        throw new RangeError(`A set of ${itemCount} items at M = ${parameters.inverseFalsePositiveRate} is past 2^53.`);
    }
    return range;
}

/*
 * `BIP-158`'s hash_to_range: the item's 64-bit hash times the range, shifted right 64 bits, which lands
 * in [0, range) as evenly as the hash is spread, without a division.
 */
export function golombCodedSetHashToRange(
    item: Uint8Array,
    range: number,
    parameters: GolombCodedSetParametersInterface,
): number {
    const hash = parameters.hashItem(item);
    if(hash < 0n || hash > 0xffffffffffffffffn) {
        throw new RangeError('A Golomb-coded set hash is a 64-bit unsigned integer.');
    }
    return Number((hash * BigInt(range)) >> 64n);
}

// The items' range values, sorted ascending.
function sortedHashes(
    items: readonly Uint8Array[],
    range: number,
    parameters: GolombCodedSetParametersInterface,
): number[] {
    return items
        .map((item) => golombCodedSetHashToRange(item, range, parameters))
        .sort((first, second) => first - second);
}

/*
 * `BIP-158`'s construct_gcs over the distinct items: duplicates by content count once, since a set holds
 * each item once and N is the count the reader divides by. Two distinct items that hash to the same
 * value both stay, as a difference of zero.
 */
export function golombCodedSetBuild(
    items: readonly Uint8Array[],
    parameters: GolombCodedSetParametersInterface,
): GolombCodedSetInterface {
    const distinct = new Map<string, Uint8Array>();
    for(const item of items) {
        distinct.set(bytesToHex(item), item);
    }
    const itemCount = distinct.size;
    const writer = new BitStreamWriter();
    let previous = 0;
    for(const value of sortedHashes([...distinct.values()], hashRange(itemCount, parameters), parameters)) {
        golombRiceEncode(writer, value - previous, parameters.riceParameter);
        previous = value;
    }
    return { itemCount, encoded: writer.result() };
}

/*
 * Whether any of items may be in the set, `BIP-158`'s match_any: the queried values sorted, then one
 * walk through the set's decoded values beside them, true at the first value they share. False for
 * an empty set or no items. Throws when the set's bits end before its N values do.
 */
export function golombCodedSetMatchAny(
    set: GolombCodedSetInterface,
    items: readonly Uint8Array[],
    parameters: GolombCodedSetParametersInterface,
): boolean {
    if(set.itemCount === 0 || items.length === 0) {
        return false;
    }
    const targets = sortedHashes(items, hashRange(set.itemCount, parameters), parameters);
    const reader = new BitStreamReader(set.encoded);
    let targetIndex = 0;
    let value = 0;
    for(let index = 0; index < set.itemCount; index++) {
        value += golombRiceDecode(reader, parameters.riceParameter);
        while((targets[targetIndex] ?? Infinity) < value) {
            targetIndex++;
            if(targetIndex === targets.length) {
                return false;
            }
        }
        if(targets[targetIndex] === value) {
            return true;
        }
    }
    return false;
}

// Whether item may be in the set, `BIP-158`'s match.
export function golombCodedSetMatch(
    set: GolombCodedSetInterface,
    item: Uint8Array,
    parameters: GolombCodedSetParametersInterface,
): boolean {
    return golombCodedSetMatchAny(set, [item], parameters);
}
