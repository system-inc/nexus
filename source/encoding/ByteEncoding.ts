/**
 * Byte and string codecs written in plain TypeScript over `Uint8Array`: Base64, Base64 URL, hex, UTF-8, UTF-16
 * little-endian and latin1. They call no platform codec (no `atob`, `btoa`, `TextEncoder`, `TextDecoder` or
 * `Buffer`), so they read the same in every runtime (Cloudflare Workers, Node, browsers) and Adamic needs no
 * platform codec to compile them, and each answers what the platform call it stands in for answers, byte for byte,
 * malformed input included.
 * The `base64*` helpers use the standard alphabet with padding; the `base64Url*` helpers use the URL-safe alphabet
 * without it.
 *
 * The platform's UTF-8 and UTF-16 readers are native and several times faster on large inputs; ByteEncoding.test.ts
 * holds these to the platform's answers, and the speed is the price of one implementation every runtime shares.
 *
 * These live on the floor because runtime-neutral is the floor's definition, not
 * a property one consumer happens to need. They arrived from base, where the
 * crypto helpers had leaned on a global `Buffer` that only happened to be present
 * because a bundled dependency polyfilled it; `crypto.subtle` accepts a
 * `Uint8Array` directly, so a `Buffer` was never required.
 *
 * Nexus's own JWT module had written private copies of the base64url encoder and
 * decoder for want of these, which is the usual shape of a helper that belongs a
 * layer down: nexus cannot import from a package above it, so it rewrites.
 */

function toUint8Array(input: ArrayBuffer | ArrayBufferView): Uint8Array {
    if(input instanceof Uint8Array) {
        return input;
    }
    if(ArrayBuffer.isView(input)) {
        return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    return new Uint8Array(input);
}

// How many code units go to `String.fromCharCode` at once: large enough to keep the call count low on a
// multi-megabyte input, small enough to stay well under every engine's limit on spread arguments.
const textChunkCodeUnits = 0x8000;

/*
 * A chunk to write code units into, sized to the most the text can need up to a whole chunk, since a call reading a
 * few bytes is common and shouldn't fill a whole chunk's array. Text is written a chunk at a time because one string
 * append per character is millions of appends on a large input.
 */
function emptyCodeUnits(most: number): number[] {
    return new Array<number>(Math.min(most, textChunkCodeUnits)).fill(0);
}

// A chunk's code units as text, made by one `String.fromCharCode`, and a last chunk not full by a copy of its filled part.
function textFromCodeUnits(codeUnits: number[], count: number): string {
    if(count === codeUnits.length) {
        return String.fromCharCode(...codeUnits);
    }
    return String.fromCharCode(...codeUnits.slice(0, count));
}

function characterCodes(characters: string): number[] {
    const codes: number[] = [];
    for(let index = 0; index < characters.length; index++) {
        codes.push(characters.charCodeAt(index));
    }
    return codes;
}

// The Base64 alphabets, in value order, so a character's index is its six bits.
const base64Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const base64UrlAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const base64Codes = characterCodes(base64Alphabet);
const base64UrlCodes = characterCodes(base64UrlAlphabet);
const equalsSignCode = 0x3d;

// Each character code's six bits, by code, with 0xFF for a code outside the alphabets.
function base64Values(alphabets: readonly string[]): Uint8Array {
    const values = new Uint8Array(256).fill(0xff);
    for(const alphabet of alphabets) {
        for(let index = 0; index < alphabet.length; index++) {
            values[alphabet.charCodeAt(index)] = index;
        }
    }
    return values;
}

const standardBase64Values = base64Values([base64Alphabet]);
// Base64 URL is read as atob reads it once `-` and `_` are swapped back to `+` and `/`, so all four characters read.
const urlBase64Values = base64Values([base64Alphabet, base64UrlAlphabet]);

const hexCodes = characterCodes('0123456789abcdef');

// Each hex digit's value by character code, in either case, with 0xFF for a character that isn't one.
const hexValues = new Uint8Array(256).fill(0xff);
for(let digit = 0; digit < 16; digit++) {
    hexValues['0123456789abcdef'.charCodeAt(digit)] = digit;
    hexValues['0123456789ABCDEF'.charCodeAt(digit)] = digit;
}

const replacementCharacterCode = 0xfffd;

function isLowSurrogate(codeUnit: number): boolean {
    return codeUnit >= 0xdc00 && codeUnit <= 0xdfff;
}

// How many bytes the text from a code unit on occupies as UTF-8.
function utf8ByteLengthFrom(text: string, start: number): number {
    let length = text.length - start;
    for(let index = start; index < text.length; index++) {
        const codeUnit = text.charCodeAt(index);
        if(codeUnit < 0x80) {
            continue;
        }
        if(codeUnit < 0x800) {
            length += 1;
        }
        else if(codeUnit >= 0xd800 && codeUnit <= 0xdbff && isLowSurrogate(text.charCodeAt(index + 1))) {
            // A surrogate pair is two code units and four bytes.
            length += 2;
            index++;
        }
        else {
            // Every other code unit is three bytes, a lone surrogate among them, which is written as U+FFFD.
            length += 2;
        }
    }
    return length;
}

/*
 * Encodes text as UTF-8 bytes, the replacement for `Buffer.from(text)`. A lone surrogate is no character, so it is
 * written as U+FFFD (EF BF BD), as TextEncoder writes it.
 */
export function utf8ToBytes(text: string): Uint8Array<ArrayBuffer> {
    // Much text is ASCII alone, a byte per code unit, so it is written in one pass on that guess, and measured only
    // from the first code unit that isn't ASCII.
    const asciiBytes = new Uint8Array(text.length);
    let asciiLength = 0;
    while(asciiLength < text.length) {
        const codeUnit = text.charCodeAt(asciiLength);
        if(codeUnit >= 0x80) {
            break;
        }
        asciiBytes[asciiLength] = codeUnit;
        asciiLength++;
    }
    if(asciiLength === text.length) {
        return asciiBytes;
    }
    const bytes = new Uint8Array(asciiLength + utf8ByteLengthFrom(text, asciiLength));
    bytes.set(asciiBytes.subarray(0, asciiLength));
    let byteIndex = asciiLength;
    for(let index = asciiLength; index < text.length; index++) {
        const codeUnit = text.charCodeAt(index);
        if(codeUnit < 0x80) {
            bytes[byteIndex] = codeUnit;
            byteIndex++;
        }
        else if(codeUnit < 0x800) {
            bytes[byteIndex] = 0xc0 | (codeUnit >>> 6);
            bytes[byteIndex + 1] = 0x80 | (codeUnit & 0x3f);
            byteIndex += 2;
        }
        else if(codeUnit >= 0xd800 && codeUnit <= 0xdbff && isLowSurrogate(text.charCodeAt(index + 1))) {
            const codePoint = 0x10000 + ((codeUnit - 0xd800) << 10) + (text.charCodeAt(index + 1) - 0xdc00);
            bytes[byteIndex] = 0xf0 | (codePoint >>> 18);
            bytes[byteIndex + 1] = 0x80 | ((codePoint >>> 12) & 0x3f);
            bytes[byteIndex + 2] = 0x80 | ((codePoint >>> 6) & 0x3f);
            bytes[byteIndex + 3] = 0x80 | (codePoint & 0x3f);
            byteIndex += 4;
            index++;
        }
        else {
            // Every other code unit is three bytes, and a lone surrogate among them is written as U+FFFD.
            const writtenCodeUnit = codeUnit >= 0xd800 && codeUnit <= 0xdfff ? replacementCharacterCode : codeUnit;
            bytes[byteIndex] = 0xe0 | (writtenCodeUnit >>> 12);
            bytes[byteIndex + 1] = 0x80 | ((writtenCodeUnit >>> 6) & 0x3f);
            bytes[byteIndex + 2] = 0x80 | (writtenCodeUnit & 0x3f);
            byteIndex += 3;
        }
    }
    return bytes;
}

/**
 * How many bytes this text occupies when encoded as UTF-8.
 *
 * The replacement for `Buffer.byteLength(text)`, which is the same measurement through a global
 * that does not exist outside Node. Worth its own name rather than `utf8ToBytes(text).length` at
 * every call site, because the intent is a measurement rather than a conversion, and callers
 * counting a size should not have to read an allocation to see that.
 */
export function utf8ByteLength(text: string): number {
    return utf8ByteLengthFrom(text, 0);
}

// Decodes Base64 with no whitespace and its padding where it belongs, the shape nearly every input has, in one pass.
// Anything else answers undefined, for the forgiving reader to decode or refuse.
function decodeUnbrokenBase64(text: string, values: Uint8Array): Uint8Array<ArrayBuffer> | undefined {
    let dataLength = text.length;
    if(dataLength % 4 === 0 && text.charCodeAt(dataLength - 1) === equalsSignCode) {
        dataLength -= text.charCodeAt(dataLength - 2) === equalsSignCode ? 2 : 1;
    }
    if(dataLength % 4 === 1) {
        return undefined;
    }
    const bytes = new Uint8Array((dataLength * 3) >> 2);
    const wholeGroupsEnd = dataLength - (dataLength % 4);
    let byteIndex = 0;
    for(let index = 0; index < wholeGroupsEnd; index += 4) {
        // A code past the table's end is outside the alphabet too.
        const first = values[text.charCodeAt(index)] ?? 0xff;
        const second = values[text.charCodeAt(index + 1)] ?? 0xff;
        const third = values[text.charCodeAt(index + 2)] ?? 0xff;
        const fourth = values[text.charCodeAt(index + 3)] ?? 0xff;
        if(((first | second | third | fourth) & 0x80) !== 0) {
            return undefined;
        }
        const group = (first << 18) | (second << 12) | (third << 6) | fourth;
        bytes[byteIndex] = group >>> 16;
        bytes[byteIndex + 1] = (group >>> 8) & 0xff;
        bytes[byteIndex + 2] = group & 0xff;
        byteIndex += 3;
    }
    const remaining = dataLength - wholeGroupsEnd;
    if(remaining > 0) {
        const first = values[text.charCodeAt(wholeGroupsEnd)] ?? 0xff;
        const second = values[text.charCodeAt(wholeGroupsEnd + 1)] ?? 0xff;
        const third = remaining === 3 ? (values[text.charCodeAt(wholeGroupsEnd + 2)] ?? 0xff) : 0;
        if(((first | second | third) & 0x80) !== 0) {
            return undefined;
        }
        // The bits past the last whole byte are dropped, as atob drops them, whatever they hold.
        const group = (first << 18) | (second << 12) | (third << 6);
        bytes[byteIndex] = group >>> 16;
        if(remaining === 3) {
            bytes[byteIndex + 1] = (group >>> 8) & 0xff;
        }
    }
    return bytes;
}

// ASCII whitespace as forgiving Base64 skips it: tab, line feed, form feed, carriage return and space.
function isAsciiWhitespace(code: number): boolean {
    return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d;
}

/*
 * Decodes Base64 by WHATWG's forgiving rules, as atob does: whitespace anywhere is skipped, up to two `=` may end it
 * where they complete the last group of four, and a length one past a multiple of four is refused. A refusal is the
 * DOMException Node's atob throws, which callers narrow their catch to, with its message, found in its order: the
 * padding from the end, then a character outside the alphabet, then the length, then padding that doesn't complete
 * a group.
 */
function decodeForgivingBase64(text: string, values: Uint8Array): Uint8Array<ArrayBuffer> {
    let dataEnd = text.length;
    while(dataEnd > 0 && isAsciiWhitespace(text.charCodeAt(dataEnd - 1))) {
        dataEnd--;
    }
    let equalsSignCount = 0;
    if(dataEnd > 0 && text.charCodeAt(dataEnd - 1) === equalsSignCode) {
        dataEnd--;
        equalsSignCount = 1;
        while(dataEnd > 0 && isAsciiWhitespace(text.charCodeAt(dataEnd - 1))) {
            dataEnd--;
        }
        if(dataEnd > 0 && text.charCodeAt(dataEnd - 1) === equalsSignCode) {
            dataEnd--;
            equalsSignCount = 2;
        }
    }
    let dataCount = 0;
    for(let index = 0; index < dataEnd; index++) {
        const code = text.charCodeAt(index);
        if(isAsciiWhitespace(code)) {
            continue;
        }
        if((values[code] ?? 0xff) === 0xff) {
            throw new DOMException('Invalid character', 'InvalidCharacterError');
        }
        dataCount++;
    }
    if(dataCount % 4 === 1) {
        throw new DOMException('The string to be decoded is not correctly encoded.', 'InvalidCharacterError');
    }
    if(equalsSignCount > 0 && (dataCount % 4) + equalsSignCount !== 4) {
        throw new DOMException('Invalid character', 'InvalidCharacterError');
    }
    const bytes = new Uint8Array((dataCount * 3) >> 2);
    let byteIndex = 0;
    let bits = 0;
    let bitCount = 0;
    for(let index = 0; index < dataEnd && byteIndex < bytes.length; index++) {
        const value = values[text.charCodeAt(index)] ?? 0xff;
        if(value === 0xff) {
            continue;
        }
        bits = ((bits << 6) | value) & 0xffffff;
        bitCount += 6;
        if(bitCount >= 8) {
            bitCount -= 8;
            bytes[byteIndex] = (bits >>> bitCount) & 0xff;
            byteIndex++;
        }
    }
    return bytes;
}

/**
 * Decodes a standard base64 string into raw bytes, as `atob` reads it.
 *
 * Stricter than the old `Buffer.from(value, 'base64')`: it does not accept
 * base64url, and text that isn't base64 throws the DOMException atob throws,
 * an InvalidCharacterError. Like atob, it forgives whitespace, missing padding
 * and nonzero bits past the last byte.
 */
export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
    return decodeUnbrokenBase64(base64, standardBase64Values) ?? decodeForgivingBase64(base64, standardBase64Values);
}

/**
 * Decodes a base64url string into raw bytes.
 *
 * base64url (RFC 4648 §5) is the URL- and filename-safe alphabet: `-` and `_`
 * stand in for `+` and `/`, and the `=` padding is usually dropped so the value
 * survives a URL or a JWT segment untouched. Translating back to the standard
 * alphabet and restoring the padding is the whole difference.
 */
export function base64UrlToBytes(base64Url: string): Uint8Array<ArrayBuffer> {
    // A remainder of 1 is not a length base64 can produce, so it is malformed rather than unpadded.
    const remainder = base64Url.length % 4;
    if(remainder === 1) {
        throw new Error('Invalid base64url: truncated');
    }
    // Text of the alphabet alone reads the same with its padding restored or not, so the padding, which copies the
    // whole text, is added only for the forgiving reader.
    return (
        decodeUnbrokenBase64(base64Url, urlBase64Values) ??
        decodeForgivingBase64(remainder === 0 ? base64Url : base64Url + '='.repeat(4 - remainder), urlBase64Values)
    );
}

const canonicalBase64UrlPattern = /^[A-Za-z0-9_-]*$/;

/**
 * Decodes a base64url string only when it is the one canonical spelling of its bytes, answering
 * null for anything else rather than throwing.
 *
 * base64UrlToBytes is lenient, as most decoders are: it accepts padding, and it ignores the unused
 * low bits of the last character, so "AA" and "AB" decode to the same byte. Where a value is a
 * credential (a token compared or looked up as text), that leniency gives one secret many
 * spellings. This accepts exactly what bytesToBase64Url writes: the URL-safe alphabet only, no `=`,
 * no length base64 cannot produce, and the last character's unused bits zero. It is a separate
 * function rather than an option so a call site states which contract it holds, and its null
 * return makes the caller handle the refusal.
 *
 * @example
 * canonicalBase64UrlToBytes('AA')   // Returns: Uint8Array [0]
 * canonicalBase64UrlToBytes('AB')   // Returns: null (a nonzero unused bit)
 * canonicalBase64UrlToBytes('AA==') // Returns: null (padding)
 * canonicalBase64UrlToBytes('A*')   // Returns: null (outside the alphabet)
 */
export function canonicalBase64UrlToBytes(base64Url: string): Uint8Array<ArrayBuffer> | null {
    if(!canonicalBase64UrlPattern.test(base64Url)) return null;
    const remainder = base64Url.length % 4;
    if(remainder === 1) return null;
    if(remainder !== 0) {
        // Two trailing characters carry one byte and leave four bits unused; three carry two and leave two.
        const lastValue = base64UrlAlphabet.indexOf(base64Url.charAt(base64Url.length - 1));
        const unusedBitMask = remainder === 2 ? 0b1111 : 0b11;
        if((lastValue & unusedBitMask) !== 0) return null;
    }
    return base64UrlToBytes(base64Url);
}

/**
 * Joins byte arrays end to end into one.
 *
 * The web-standard equivalent of `Buffer.concat`, which does not exist outside
 * Node. Allocates once for the total length rather than growing as it goes.
 */
export function concatenateBytes(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const joined = new Uint8Array(total);
    let offset = 0;
    for(const part of parts) {
        joined.set(part, offset);
        offset += part.length;
    }
    return joined;
}

/**
 * Reads raw bytes as ASCII, one character per byte.
 *
 * For inspecting binary headers and magic numbers, where the leading bytes are known to be ASCII
 * and the rest is arbitrary. Unlike a UTF-8 decode this never combines bytes into a multi-byte
 * character or substitutes a replacement character, so byte positions and string indexes stay
 * aligned. Bytes above 0x7F are kept as their raw code point rather than rejected, since the caller
 * is matching a prefix, not validating text.
 *
 * Builds the text a chunk at a time, as bytesToBase64 does, because a caller may read a whole object
 * of tens of megabytes this way, and one string append per byte is millions of appends.
 */
export function bytesToAscii(input: ArrayBuffer | ArrayBufferView): string {
    const bytes = toUint8Array(input);
    const chunks: string[] = [];
    const codeUnits = emptyCodeUnits(bytes.length);
    // A chunk of bytes at a time, read by index, which V8 runs several times faster here than a for-of over the bytes.
    for(let chunkStart = 0; chunkStart < bytes.length; chunkStart += codeUnits.length) {
        const chunkEnd = Math.min(chunkStart + codeUnits.length, bytes.length);
        for(let index = chunkStart; index < chunkEnd; index++) {
            // Every index is below the length, so a byte is always there.
            codeUnits[index - chunkStart] = bytes[index] ?? 0;
        }
        chunks.push(textFromCodeUnits(codeUnits, chunkEnd - chunkStart));
    }
    return chunks.join('');
}

/*
 * Encodes bytes as Base64 in the alphabet given, three bytes to four characters, with `=` padding the last group to
 * four when asked. Chunks hold whole groups, since every chunk's length is a multiple of four.
 */
function encodeBase64(bytes: Uint8Array, alphabetCodes: readonly number[], padded: boolean): string {
    const chunks: string[] = [];
    const codeUnits = emptyCodeUnits(Math.ceil(bytes.length / 3) * 4);
    const wholeGroupsEnd = bytes.length - (bytes.length % 3);
    let count = 0;
    // Every index read is below the length and every six bits a place in the alphabet, so no `?? 0` here is ever taken.
    for(let index = 0; index < wholeGroupsEnd; index += 3) {
        const group = ((bytes[index] ?? 0) << 16) | ((bytes[index + 1] ?? 0) << 8) | (bytes[index + 2] ?? 0);
        codeUnits[count] = alphabetCodes[group >>> 18] ?? 0;
        codeUnits[count + 1] = alphabetCodes[(group >>> 12) & 0x3f] ?? 0;
        codeUnits[count + 2] = alphabetCodes[(group >>> 6) & 0x3f] ?? 0;
        codeUnits[count + 3] = alphabetCodes[group & 0x3f] ?? 0;
        count += 4;
        if(count === codeUnits.length) {
            chunks.push(String.fromCharCode(...codeUnits));
            count = 0;
        }
    }
    const remaining = bytes.length - wholeGroupsEnd;
    if(remaining > 0) {
        const group =
            ((bytes[wholeGroupsEnd] ?? 0) << 16) | (remaining === 2 ? (bytes[wholeGroupsEnd + 1] ?? 0) << 8 : 0);
        codeUnits[count] = alphabetCodes[group >>> 18] ?? 0;
        codeUnits[count + 1] = alphabetCodes[(group >>> 12) & 0x3f] ?? 0;
        count += 2;
        if(remaining === 2) {
            codeUnits[count] = alphabetCodes[(group >>> 6) & 0x3f] ?? 0;
            count++;
        }
        if(padded) {
            while(count % 4 !== 0) {
                codeUnits[count] = equalsSignCode;
                count++;
            }
        }
    }
    if(count > 0) {
        chunks.push(textFromCodeUnits(codeUnits, count));
    }
    return chunks.join('');
}

/**
 * Encodes raw bytes into a standard base64 string.
 *
 * Builds the text a chunk at a time rather than a character at a time, because callers hand
 * this whole images and audio files, and one string append per character made a few megabytes
 * noticeably slow.
 */
export function bytesToBase64(input: ArrayBuffer | ArrayBufferView): string {
    return encodeBase64(toUint8Array(input), base64Codes, true);
}

// Encodes raw bytes as base64url, without padding.
export function bytesToBase64Url(input: ArrayBuffer | ArrayBufferView): string {
    return encodeBase64(toUint8Array(input), base64UrlCodes, false);
}

// Encodes raw bytes into a lowercase hex string.
export function bytesToHex(input: ArrayBuffer | ArrayBufferView): string {
    const bytes = toUint8Array(input);
    const chunks: string[] = [];
    const codeUnits = emptyCodeUnits(bytes.length * 2);
    const bytesPerChunk = codeUnits.length / 2;
    // A chunk of bytes at a time, read by index, which V8 runs several times faster here than a for-of over the bytes.
    for(let chunkStart = 0; chunkStart < bytes.length; chunkStart += bytesPerChunk) {
        const chunkEnd = Math.min(chunkStart + bytesPerChunk, bytes.length);
        for(let index = chunkStart; index < chunkEnd; index++) {
            // Every index is below the length and every nibble a digit's place, so no `?? 0` here is ever taken.
            const byte = bytes[index] ?? 0;
            const place = (index - chunkStart) * 2;
            codeUnits[place] = hexCodes[byte >>> 4] ?? 0;
            codeUnits[place + 1] = hexCodes[byte & 0x0f] ?? 0;
        }
        chunks.push(textFromCodeUnits(codeUnits, (chunkEnd - chunkStart) * 2));
    }
    return chunks.join('');
}

/**
 * Decodes a lowercase or uppercase hex string into raw bytes, the inverse
 * of {@link bytesToHex}.
 *
 * Stricter than the old `Buffer.from(value, 'hex')`, which silently
 * stops at the first invalid character: this throws on an odd length or
 * any non-hex character.
 */
export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
    if(hex.length % 2 !== 0) {
        throw new Error(`Invalid hex string length: ${hex.length}`);
    }
    const bytes = new Uint8Array(hex.length / 2);
    for(let index = 0; index < bytes.length; index++) {
        // A code past the table's end isn't a digit either.
        const high = hexValues[hex.charCodeAt(index * 2)] ?? 0xff;
        const low = hexValues[hex.charCodeAt(index * 2 + 1)] ?? 0xff;
        if(((high | low) & 0xf0) !== 0) {
            throw new Error(`Invalid hex string: ${hex}`);
        }
        bytes[index] = (high << 4) | low;
    }
    return bytes;
}

/*
 * Reads bytes as one unsigned big-endian integer. Empty bytes read as zero, which is how the
 * length-prefixed and fixed-width formats that carry integers this way (RLP, a 32-byte curve scalar)
 * spell zero.
 */
export function bytesToBigInt(input: ArrayBuffer | ArrayBufferView): bigint {
    const hex = bytesToHex(input);
    return hex === '' ? 0n : BigInt(`0x${hex}`);
}

/*
 * Writes a non-negative integer as unsigned big-endian bytes, the inverse of bytesToBigInt. With a
 * length, the bytes are left-padded with zeros to exactly that many, and a value too wide for it
 * throws rather than losing its high bytes. Without one, the bytes are as few as hold the value, and
 * zero is no bytes at all.
 */
export function bigIntToBytes(value: bigint, length?: number): Uint8Array<ArrayBuffer> {
    if(value < 0n) {
        throw new RangeError(`bigIntToBytes takes a non-negative integer, got ${value}`);
    }
    let hex = value === 0n ? '' : value.toString(16);
    if(hex.length % 2 === 1) {
        hex = `0${hex}`;
    }
    if(length !== undefined) {
        if(hex.length > length * 2) {
            throw new RangeError(`${value} does not fit in ${length} bytes`);
        }
        hex = hex.padStart(length * 2, '0');
    }
    return hexToBytes(hex);
}

// What reading UTF-8 does with bytes that aren't UTF-8: replace each bad run with U+FFFD, or refuse the whole text.
export type Utf8InvalidBytesType = 'Replace' | 'Refuse';

// What reading UTF-8 does with a byte order mark at the start: drop it, or keep it as the text's first character.
export type Utf8ByteOrderMarkType = 'Drop' | 'Keep';

export interface Utf8ReadingOptionsInterface {
    readonly invalidBytes?: Utf8InvalidBytesType;
    readonly byteOrderMark?: Utf8ByteOrderMarkType;
}

/*
 * Decodes UTF-8 by WHATWG's rules, as TextDecoder does. A byte that can't start a character, and a sequence cut short
 * by a byte that can't continue it or by the end, each become one U+FFFD, and the byte that cut it short is read again
 * as a start. The second byte's allowed range refuses overlong forms, encoded surrogates and code points past U+10FFFF
 * where they begin. Refusing answers undefined at the first such byte instead.
 */
function decodeUtf8(
    bytes: Uint8Array,
    invalidBytes: Utf8InvalidBytesType,
    byteOrderMark: Utf8ByteOrderMarkType,
): string | undefined {
    const chunks: string[] = [];
    // A byte is at most one code unit, since a character of two code units takes four bytes.
    const codeUnits = emptyCodeUnits(bytes.length);
    let count = 0;
    let index = 0;
    if(byteOrderMark === 'Drop' && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        index = 3;
    }
    while(index < bytes.length) {
        // A character is at most two code units, so a chunk with room for fewer is made into text first.
        if(count > 0 && count + 2 > codeUnits.length) {
            chunks.push(textFromCodeUnits(codeUnits, count));
            count = 0;
        }
        // Every index read is below the length, so no `?? 0` in this loop is ever taken.
        const lead = bytes[index] ?? 0;
        index++;
        if(lead < 0x80) {
            codeUnits[count] = lead;
            count++;
            // ASCII comes in runs, read here without the checks a longer character needs, up to the chunk's end.
            const runEnd = Math.min(bytes.length, index + codeUnits.length - count);
            while(index < runEnd) {
                const byte = bytes[index] ?? 0;
                if(byte >= 0x80) {
                    break;
                }
                codeUnits[count] = byte;
                count++;
                index++;
            }
            continue;
        }
        // A continuation byte, C0 and C1 (which could only start an overlong form), and F5 to FF start no character.
        if(lead < 0xc2 || lead > 0xf4) {
            if(invalidBytes === 'Refuse') {
                return undefined;
            }
            codeUnits[count] = replacementCharacterCode;
            count++;
            continue;
        }
        // The lead says how many bytes follow it and carries the code point's high bits, fewer the more bytes follow.
        let needed = 3;
        if(lead <= 0xdf) {
            needed = 1;
        }
        else if(lead <= 0xef) {
            needed = 2;
        }
        let codePoint = lead & (0x3f >> needed);
        // Four leads narrow the second byte's range, which refuses an overlong form (E0, F0), an encoded surrogate
        // (ED) and a code point past U+10FFFF (F4) at the byte where it begins.
        let lower = 0x80;
        let upper = 0xbf;
        if(lead === 0xe0) {
            lower = 0xa0;
        }
        else if(lead === 0xf0) {
            lower = 0x90;
        }
        else if(lead === 0xed) {
            upper = 0x9f;
        }
        else if(lead === 0xf4) {
            upper = 0x8f;
        }
        let seen = 0;
        while(seen < needed && index < bytes.length) {
            const next = bytes[index] ?? 0;
            if(next < lower || next > upper) {
                break;
            }
            codePoint = (codePoint << 6) | (next & 0x3f);
            lower = 0x80;
            upper = 0xbf;
            seen++;
            index++;
        }
        if(seen < needed) {
            if(invalidBytes === 'Refuse') {
                return undefined;
            }
            codeUnits[count] = replacementCharacterCode;
            count++;
        }
        else if(codePoint > 0xffff) {
            codeUnits[count] = 0xd800 + ((codePoint - 0x10000) >>> 10);
            codeUnits[count + 1] = 0xdc00 + ((codePoint - 0x10000) & 0x3ff);
            count += 2;
        }
        else {
            codeUnits[count] = codePoint;
            count++;
        }
    }
    if(count > 0) {
        chunks.push(textFromCodeUnits(codeUnits, count));
    }
    return chunks.join('');
}

/**
 * Decodes raw bytes as UTF-8 text, the inverse of {@link utf8ToBytes},
 * and the replacement for `buffer.toString('utf8')`.
 *
 * By default it reads as the platform does: each run of bytes that isn't
 * UTF-8 becomes U+FFFD, and a leading byte order mark is dropped. Input that
 * must mean exactly one thing, such as strict JSON, passes
 * `{ invalidBytes: 'Refuse', byteOrderMark: 'Keep' }` instead, so a bad byte
 * answers undefined rather than a replacement that hides it, and bytes that
 * start with a byte order mark are never read as bytes that don't. The
 * overloads type the answer: only a call that may refuse can be undefined.
 *
 * An optional byte range mirrors `Buffer.prototype.toString`'s `start`/`end`
 * arguments, which is what most callers reach for when they slice a frame out
 * of a larger read.
 *
 * @example
 * bytesToUtf8(new Uint8Array([0x61, 0xff]));                              // 'a\uFFFD'
 * bytesToUtf8(new Uint8Array([0x61, 0xff]), { invalidBytes: 'Refuse' }); // undefined
 */
export function bytesToUtf8(input: ArrayBuffer | ArrayBufferView, start?: number, end?: number): string;
export function bytesToUtf8(
    input: ArrayBuffer | ArrayBufferView,
    options: Utf8ReadingOptionsInterface & { readonly invalidBytes?: 'Replace' },
): string;
export function bytesToUtf8(
    input: ArrayBuffer | ArrayBufferView,
    options: Utf8ReadingOptionsInterface,
): string | undefined;
export function bytesToUtf8(
    input: ArrayBuffer | ArrayBufferView,
    startOrOptions?: number | Utf8ReadingOptionsInterface,
    end?: number,
): string | undefined {
    const bytes = toUint8Array(input);
    if(typeof startOrOptions === 'object') {
        return decodeUtf8(bytes, startOrOptions.invalidBytes ?? 'Replace', startOrOptions.byteOrderMark ?? 'Drop');
    }
    const slice = startOrOptions === undefined && end === undefined ? bytes : bytes.subarray(startOrOptions, end);
    return decodeUtf8(slice, 'Replace', 'Drop');
}

/**
 * Decodes a base64url string into text, reading the bytes as UTF-8.
 *
 * The common case for JWTs, whose header and payload segments are base64url-
 * encoded JSON.
 */
export function base64UrlToUtf8(base64Url: string): string {
    return bytesToUtf8(base64UrlToBytes(base64Url));
}

/**
 * Decodes raw bytes as little-endian UTF-16 text, the encoding Apple's binary
 * property lists use for their wide strings (`buffer.toString('utf16le')`).
 *
 * Named for the byte order rather than for `utf16` alone, because the opposite
 * order is a different decoding of the same bytes and silently produces
 * plausible-looking mojibake rather than an error.
 *
 * Reads by WHATWG's rules, as `TextDecoder('utf-16le')` does: a surrogate without
 * its partner becomes U+FFFD, an odd last byte or a lead surrogate at the end
 * becomes one U+FFFD, and a byte order mark at the start is dropped.
 */
export function bytesToUtf16LittleEndian(input: ArrayBuffer | ArrayBufferView, start?: number, end?: number): string {
    const bytes = toUint8Array(input);
    const slice = start === undefined && end === undefined ? bytes : bytes.subarray(start, end);
    const chunks: string[] = [];
    const codeUnits = emptyCodeUnits(slice.length >> 1);
    let count = 0;
    let index = slice[0] === 0xff && slice[1] === 0xfe ? 2 : 0;
    // The lead surrogate read last, held for the code unit after it, or -1 when none is held.
    let leadSurrogate = -1;
    for(; index + 1 < slice.length; index += 2) {
        // A held lead surrogate that turns out to be alone is written with the code unit after it, two at once.
        if(count > 0 && count + 2 > codeUnits.length) {
            chunks.push(textFromCodeUnits(codeUnits, count));
            count = 0;
        }
        // Both indexes are below the length, so neither `?? 0` is ever taken.
        const codeUnit = (slice[index] ?? 0) | ((slice[index + 1] ?? 0) << 8);
        // Most code units are no surrogate and follow none, so they are written before any surrogate check.
        if(leadSurrogate === -1 && (codeUnit < 0xd800 || codeUnit > 0xdfff)) {
            codeUnits[count] = codeUnit;
            count++;
            continue;
        }
        if(leadSurrogate !== -1) {
            if(isLowSurrogate(codeUnit)) {
                codeUnits[count] = leadSurrogate;
                codeUnits[count + 1] = codeUnit;
                count += 2;
                leadSurrogate = -1;
                continue;
            }
            codeUnits[count] = replacementCharacterCode;
            count++;
            leadSurrogate = -1;
        }
        if(codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
            leadSurrogate = codeUnit;
        }
        else if(isLowSurrogate(codeUnit)) {
            codeUnits[count] = replacementCharacterCode;
            count++;
        }
        else {
            codeUnits[count] = codeUnit;
            count++;
        }
    }
    if(count > 0) {
        chunks.push(textFromCodeUnits(codeUnits, count));
    }
    if(leadSurrogate !== -1 || index < slice.length) {
        chunks.push(String.fromCharCode(replacementCharacterCode));
    }
    return chunks.join('');
}

/**
 * True when two byte sequences hold the same bytes in the same order, the
 * replacement for `buffer.equals(other)`.
 *
 * `Uint8Array` has no value equality of its own: `===` compares references, so
 * two arrays holding identical bytes compare false and the mistake reads as a
 * real difference in whatever the caller was checking.
 */
export function bytesAreEqual(first: ArrayBuffer | ArrayBufferView, second: ArrayBuffer | ArrayBufferView): boolean {
    const firstBytes = toUint8Array(first);
    const secondBytes = toUint8Array(second);

    if(firstBytes.length !== secondBytes.length) {
        return false;
    }

    for(let index = 0; index < firstBytes.length; index++) {
        if(firstBytes[index] !== secondBytes[index]) {
            return false;
        }
    }

    return true;
}

/**
 * A `DataView` over a byte sequence, for the fixed-width integer reads and
 * writes that `Buffer` exposes as `readUInt32BE` / `writeUInt32BE` and friends.
 *
 * `DataView` is the web-standard equivalent and is available in every runtime,
 * so binary protocol code does not need a `Buffer` to parse a header. It takes
 * an explicit endianness argument on every call where `Buffer` encodes it in
 * the method name: `view.getUint32(offset, false)` is `readUInt32BE(offset)`,
 * and `true` is the little-endian form.
 *
 * Offered as a view rather than as a wrapper per integer width, because a
 * caller reading several fields out of one header wants one view over the whole
 * frame, not a helper call per field.
 */
export function byteView(input: ArrayBuffer | ArrayBufferView): DataView {
    const bytes = toUint8Array(input);
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/**
 * Encodes text as latin1 (ISO-8859-1), one byte per code unit, the inverse of
 * reading bytes back with {@link bytesToAscii}. Replaces `Buffer.from(text, 'latin1')`.
 *
 * The pair to reach for when a format specifies latin1 rather than UTF-8. PNG's
 * `tEXt` chunks are the usual case. Encoding those with {@link utf8ToBytes} would be
 * wrong in a way that only shows up above code point 127, where UTF-8 emits two bytes
 * for what the format requires to be one, so the chunk length and its CRC both drift.
 *
 * Code points above 255 cannot be represented and are masked to their low byte, which
 * matches what `Buffer` does; callers that care should replace them before encoding.
 */
export function latin1ToBytes(text: string): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(text.length);
    for(let index = 0; index < text.length; index++) {
        bytes[index] = text.charCodeAt(index) & 0xff;
    }
    return bytes;
}
