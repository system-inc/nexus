/*
 * RecursiveLengthPrefix - RLP, the serialization Ethereum uses for transactions, from the Ethereum
 * Yellow Paper's appendix B: an item is a byte string or a list of items, and each is prefixed with
 * its length.
 *
 * - A single byte below 0x80 is itself.
 * - A byte string of up to 55 bytes is 0x80 plus its length, then the bytes; a longer one is 0xb7
 *   plus the length of its length, the length big-endian, then the bytes.
 * - A list is the same with 0xc0 and 0xf7, over the concatenated encodings of its items.
 *
 * RLP knows nothing of integers. A scalar is written as its minimal big-endian bytes, so zero is the
 * empty string; bigIntToBytes in ByteEncoding writes exactly that.
 *
 * Decoding is strict: every item must be in its one canonical form, so a decoder can't be handed two
 * different byte strings that mean the same thing (a transaction whose hash a sender could vary).
 * A single byte below 0x80 wrapped in a length, a long form used for a length that fits the short
 * one, a length with leading zeros, a length that runs past the input, and bytes left over after the
 * item all throw.
 */

// Dependencies - Nexus
import { bigIntToBytes, bytesToBigInt, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';

// An RLP item: a byte string, or a list of items.
export type RecursiveLengthPrefixItemType = Uint8Array | readonly RecursiveLengthPrefixItemType[];

// The longest payload whose length fits in the prefix byte itself.
const shortPayloadLimit = 55;

// The prefix for a payload of this length, given the short form's base (0x80 for bytes, 0xc0 for lists).
function lengthPrefix(length: number, shortBase: number): Uint8Array<ArrayBuffer> {
    if(length <= shortPayloadLimit) {
        return new Uint8Array([shortBase + length]);
    }
    const lengthBytes = bigIntToBytes(BigInt(length));
    return concatenateBytes([new Uint8Array([shortBase + shortPayloadLimit + lengthBytes.length]), lengthBytes]);
}

// The RLP encoding of an item.
function encode(item: RecursiveLengthPrefixItemType): Uint8Array<ArrayBuffer> {
    if(item instanceof Uint8Array) {
        const onlyByte = item[0];
        if(item.length === 1 && onlyByte !== undefined && onlyByte < 0x80) {
            return new Uint8Array([onlyByte]);
        }
        return concatenateBytes([lengthPrefix(item.length, 0x80), item]);
    }
    const payload = concatenateBytes(item.map((child) => encode(child)));
    return concatenateBytes([lengthPrefix(payload.length, 0xc0), payload]);
}

// One decoded item and the offset just past it.
interface DecodedItemInterface {
    item: RecursiveLengthPrefixItemType;
    end: number;
}

// Reads a long form's length, refusing leading zeros and a length that would have fit the short form.
function readLongLength(input: Uint8Array, offset: number, lengthOfLength: number): number {
    if(offset + lengthOfLength > input.length) {
        throw new RangeError('RLP length runs past the end of the input.');
    }
    const lengthBytes = input.subarray(offset, offset + lengthOfLength);
    if(lengthBytes[0] === 0) {
        throw new RangeError('RLP length has a leading zero.');
    }
    const length = bytesToBigInt(lengthBytes);
    if(length <= BigInt(shortPayloadLimit)) {
        throw new RangeError('RLP long form used for a length that fits the short form.');
    }
    if(length > BigInt(input.length)) {
        throw new RangeError('RLP length runs past the end of the input.');
    }
    return Number(length);
}

function decodeItem(input: Uint8Array, offset: number): DecodedItemInterface {
    const prefix = input[offset];
    if(prefix === undefined) {
        throw new RangeError('RLP input ended where an item should start.');
    }
    if(prefix < 0x80) {
        return { item: input.slice(offset, offset + 1), end: offset + 1 };
    }
    let payloadStart: number;
    let payloadLength: number;
    const isList = prefix >= 0xc0;
    const shortBase = isList ? 0xc0 : 0x80;
    if(prefix <= shortBase + shortPayloadLimit) {
        payloadStart = offset + 1;
        payloadLength = prefix - shortBase;
    }
    else {
        const lengthOfLength = prefix - shortBase - shortPayloadLimit;
        payloadLength = readLongLength(input, offset + 1, lengthOfLength);
        payloadStart = offset + 1 + lengthOfLength;
    }
    const end = payloadStart + payloadLength;
    if(end > input.length) {
        throw new RangeError('RLP item runs past the end of the input.');
    }
    if(!isList) {
        const payload = input.slice(payloadStart, end);
        const onlyByte = payload[0];
        if(payload.length === 1 && onlyByte !== undefined && onlyByte < 0x80) {
            throw new RangeError('RLP single byte below 0x80 must be encoded as itself.');
        }
        return { item: payload, end };
    }
    const children: RecursiveLengthPrefixItemType[] = [];
    let childOffset = payloadStart;
    while(childOffset < end) {
        const child = decodeItem(input.subarray(0, end), childOffset);
        children.push(child.item);
        childOffset = child.end;
    }
    return { item: children, end };
}

// Decodes exactly one RLP item from input, refusing any non-canonical form and any trailing bytes.
function decode(input: Uint8Array): RecursiveLengthPrefixItemType {
    const decoded = decodeItem(input, 0);
    if(decoded.end !== input.length) {
        throw new RangeError('RLP input has bytes after its item.');
    }
    return decoded.item;
}

/**
 * RLP, as this module's comment describes it: RecursiveLengthPrefix.encode writes an item, and
 * RecursiveLengthPrefix.decode reads exactly one back, refusing any non-canonical form.
 *
 * @example
 * const bytes = RecursiveLengthPrefix.encode([nonceBytes, new Uint8Array()]);
 */
export const RecursiveLengthPrefix = {
    encode,
    decode,
};
