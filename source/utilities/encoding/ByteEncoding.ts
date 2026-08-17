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

/**
 * Decodes a standard base64 string into raw bytes.
 *
 * Stricter than the old `Buffer.from(value, 'base64')`: the input must be
 * standard, well-formed base64 (it does not accept base64url or stray
 * whitespace).
 */
export function utf8ToBytes(text: string): Uint8Array<ArrayBuffer> {
    // TextEncoder always allocates a fresh (non-shared) ArrayBuffer, so the
    // cast safely narrows the over-broad ArrayBufferLike lib type to the
    // Uint8Array<ArrayBuffer> that Web Crypto's BufferSource expects.
    return new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;
}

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

/**
 * Decodes a base64url string into text, reading the bytes as UTF-8.
 *
 * The common case for JWTs, whose header and payload segments are base64url-
 * encoded JSON.
 */
export function base64UrlToUtf8(base64Url: string): string {
    return new TextDecoder().decode(base64UrlToBytes(base64Url));
}

// Encodes raw bytes as base64url, without padding.
export function bytesToBase64Url(input: ArrayBuffer | ArrayBufferView): string {
    return bytesToBase64(input).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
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

/**
 * Reads raw bytes as ASCII, one character per byte.
 *
 * For inspecting binary headers and magic numbers, where the leading bytes are known to be ASCII
 * and the rest is arbitrary. Unlike a UTF-8 decode this never combines bytes into a multi-byte
 * character or substitutes a replacement character, so byte positions and string indexes stay
 * aligned. Bytes above 0x7F are kept as their raw code point rather than rejected — the caller is
 * matching a prefix, not validating text. Replaces the old `Buffer.from(...).toString('ascii')`.
 */
export function bytesToAscii(input: ArrayBuffer | ArrayBufferView): string {
    const bytes = toUint8Array(input);
    let text = '';
    for(let index = 0; index < bytes.length; index++) {
        text += String.fromCharCode(bytes[index]!);
    }
    return text;
}

// Encodes raw bytes into a standard base64 string.
export function bytesToBase64(input: ArrayBuffer | ArrayBufferView): string {
    const bytes = toUint8Array(input);
    let binary = '';
    for(let index = 0; index < bytes.length; index++) {
        binary += String.fromCharCode(bytes[index]);
    }
    return btoa(binary);
}

// Encodes raw bytes into a lowercase hex string.
export function bytesToHex(input: ArrayBuffer | ArrayBufferView): string {
    const bytes = toUint8Array(input);
    let hex = '';
    for(let index = 0; index < bytes.length; index++) {
        hex += bytes[index].toString(16).padStart(2, '0');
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
