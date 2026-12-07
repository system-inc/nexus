/**
 * Web-standard byte/string codecs built on `atob`/`btoa`, available in
 * every runtime (Cloudflare Workers, Node, browsers) with no `Buffer`
 * global and no `nodejs_compat`. The `base64*` helpers use the standard
 * alphabet with padding; the `base64Url*` helpers use the URL-safe
 * alphabet without it.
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

// Encodes text as UTF-8 bytes. The replacement for `Buffer.from(text)`.
export function utf8ToBytes(text: string): Uint8Array<ArrayBuffer> {
    // TextEncoder always allocates a fresh (non-shared) ArrayBuffer, so the
    // cast safely narrows the over-broad ArrayBufferLike lib type to the
    // Uint8Array<ArrayBuffer> that Web Crypto's BufferSource expects.
    return new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;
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
    return new TextEncoder().encode(text).length;
}

/**
 * Decodes a standard base64 string into raw bytes.
 *
 * Stricter than the old `Buffer.from(value, 'base64')`: the input must be
 * standard, well-formed base64 (it does not accept base64url or stray
 * whitespace).
 */
export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for(let index = 0; index < binary.length; index++) {
        bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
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
    const base64 = base64Url.replaceAll('-', '+').replaceAll('_', '/');
    // atob requires the length to be a multiple of four. A remainder of 1 is
    // not a length base64 can produce, so it is malformed rather than unpadded.
    const remainder = base64.length % 4;
    if(remainder === 1) {
        throw new Error('Invalid base64url: truncated');
    }
    return base64ToBytes(remainder === 0 ? base64 : base64 + '='.repeat(4 - remainder));
}

// The unpadded base64url alphabet, in value order, so a character's index is its six bits.
const base64UrlAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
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
    return joined as Uint8Array<ArrayBuffer>;
}

// How many bytes go to `String.fromCharCode` at once: large enough to keep the call count low on a
// multi-megabyte image, small enough to stay well under every engine's limit on spread arguments.
const binaryStringChunkBytes = 0x8000;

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
    const textChunks: string[] = [];
    for(let offset = 0; offset < bytes.length; offset += binaryStringChunkBytes) {
        textChunks.push(String.fromCharCode(...bytes.subarray(offset, offset + binaryStringChunkBytes)));
    }
    return textChunks.join('');
}

/**
 * Encodes raw bytes into a standard base64 string.
 *
 * Builds the binary string a chunk at a time rather than a byte at a time, because callers hand
 * this whole images and audio files, and one string append per byte made a few megabytes noticeably
 * slow where the `Buffer` it replaced was native.
 */
export function bytesToBase64(input: ArrayBuffer | ArrayBufferView): string {
    const bytes = toUint8Array(input);
    const binaryChunks: string[] = [];
    for(let offset = 0; offset < bytes.length; offset += binaryStringChunkBytes) {
        binaryChunks.push(String.fromCharCode(...bytes.subarray(offset, offset + binaryStringChunkBytes)));
    }
    return btoa(binaryChunks.join(''));
}

// Encodes raw bytes as base64url, without padding.
export function bytesToBase64Url(input: ArrayBuffer | ArrayBufferView): string {
    return bytesToBase64(input).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

// Encodes raw bytes into a lowercase hex string.
export function bytesToHex(input: ArrayBuffer | ArrayBufferView): string {
    const bytes = toUint8Array(input);
    let hex = '';
    for(const byte of bytes) {
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
}

/**
 * Decodes a lowercase/uppercase hex string into raw bytes — the inverse
 * of {@link bytesToHex}.
 *
 * Stricter than the old `Buffer.from(value, 'hex')`, which silently
 * stops at the first invalid character: this throws on an odd length or
 * any non-hex character. (Note `parseInt` alone is not enough here —
 * `parseInt('1g', 16)` returns `1` rather than `NaN`, so the input is
 * validated up front.)
 */
export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
    if(hex.length % 2 !== 0) {
        throw new Error(`Invalid hex string length: ${hex.length}`);
    }
    if(!/^[0-9a-fA-F]*$/.test(hex)) {
        throw new Error(`Invalid hex string: ${hex}`);
    }
    const bytes = new Uint8Array(hex.length / 2);
    for(let index = 0; index < bytes.length; index++) {
        bytes[index] = parseInt(hex.substring(index * 2, index * 2 + 2), 16);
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

// A decoder, named by what the TextDecoder class makes rather than by an interface of the same name: @types/node 24
// with no DOM lib declares TextDecoder as a value only, so the name alone doesn't compile as a type there.
type Utf8DecoderType = InstanceType<typeof TextDecoder>;

// One decoder per pair of options, made on first use. A decoder holds no state between calls that don't stream, so
// one serves every call.
const utf8Decoders = new Map<string, Utf8DecoderType>();

function utf8Decoder(invalidBytes: Utf8InvalidBytesType, byteOrderMark: Utf8ByteOrderMarkType): Utf8DecoderType {
    const key = `${invalidBytes} ${byteOrderMark}`;
    const cached = utf8Decoders.get(key);
    if(cached !== undefined) {
        return cached;
    }
    // fatal and ignoreBOM are the platform's spelling. fatal makes a bad byte throw instead of becoming U+FFFD, and
    // ignoreBOM, despite its name, keeps a byte order mark as a character instead of dropping it.
    const decoder = new TextDecoder('utf-8', {
        fatal: invalidBytes === 'Refuse',
        ignoreBOM: byteOrderMark === 'Keep',
    });
    utf8Decoders.set(key, decoder);
    return decoder;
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
        const decoder = utf8Decoder(startOrOptions.invalidBytes ?? 'Replace', startOrOptions.byteOrderMark ?? 'Drop');
        try {
            return decoder.decode(bytes);
        }
        catch(error) {
            // A decoder that refuses says bytes that aren't UTF-8 with a TypeError, and its decode is all the try holds.
            if(error instanceof TypeError) {
                return undefined;
            }
            throw error;
        }
    }
    const slice = startOrOptions === undefined && end === undefined ? bytes : bytes.subarray(startOrOptions, end);
    return utf8Decoder('Replace', 'Drop').decode(slice);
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
 */
export function bytesToUtf16LittleEndian(input: ArrayBuffer | ArrayBufferView, start?: number, end?: number): string {
    const bytes = toUint8Array(input);
    const slice = start === undefined && end === undefined ? bytes : bytes.subarray(start, end);
    return new TextDecoder('utf-16le').decode(slice);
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
