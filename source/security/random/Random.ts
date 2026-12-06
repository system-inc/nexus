export const GeneralRandomCharacterSet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export const LowercaseRandomCharacterSet = 'abcdefghijklmnopqrstuvwxyz0123456789';

// Fills bytes with random bytes in place.
export type RandomByteSourceType = (bytes: Uint8Array<ArrayBuffer>) => void;

// The CSPRNG every string is drawn from unless a caller passes its own source, as a test does to choose the bytes.
function cryptographicBytes(bytes: Uint8Array<ArrayBuffer>): void {
    crypto.getRandomValues(bytes);
}

/**
 * Builds a random string by drawing bytes from a CSPRNG
 * (`crypto.getRandomValues`) rather than `Math.random()`, which is not
 * cryptographically secure and must never back tokens or identifiers.
 *
 * Uses rejection sampling: any byte at or above the largest multiple of
 * the characterSet length is discarded so every character is equiprobable —
 * a plain `byte % characterSet.length` would bias toward the earlier
 * characters (modulo bias).
 */
function randomStringFromCharacterSet(length: number, characterSet: string, drawBytes: RandomByteSourceType): string {
    const characterSetLength = characterSet.length;
    if(characterSetLength < 1 || characterSetLength > 256) {
        throw new RangeError(`characterSet length must be between 1 and 256, got ${characterSetLength}`);
    }
    if(length <= 0) {
        return '';
    }
    // Largest multiple of characterSetLength representable in a byte; bytes at or
    // above it are rejected to keep the distribution uniform.
    const limit = Math.floor(256 / characterSetLength) * characterSetLength;
    let result = '';
    while(result.length < length) {
        const bytes = new Uint8Array(length - result.length);
        drawBytes(bytes);
        for(const byte of bytes) {
            if(byte < limit) {
                result += characterSet.charAt(byte % characterSetLength);
            }
        }
    }
    return result;
}

/*
 * Synchronous, because the CSPRNG behind them is. `crypto.getRandomValues` fills a buffer in
 * place and returns it; only `crypto.subtle` is promise-based. These were async on the
 * assumption that all crypto is, which cost every caller an await for nothing and told a reader
 * there was asynchrony here to find. Callers awaiting a plain value are unaffected.
 */
export function generateRandomToken(length: number, drawBytes: RandomByteSourceType = cryptographicBytes): string {
    return randomStringFromCharacterSet(length, GeneralRandomCharacterSet, drawBytes);
}

export function generateRandomIdentifier(
    length: number,
    customizedCharacterSet?: string,
    drawBytes: RandomByteSourceType = cryptographicBytes,
): string {
    return randomStringFromCharacterSet(length, customizedCharacterSet ?? GeneralRandomCharacterSet, drawBytes);
}

// Fills words with random 32-bit words in place.
export type RandomWordSourceType = (words: Uint32Array<ArrayBuffer>) => void;

// The CSPRNG every draw comes from unless a caller passes its own source, as a test does to choose the words.
function cryptographicWords(words: Uint32Array<ArrayBuffer>): void {
    crypto.getRandomValues(words);
}

/**
 * Returns a uniformly random integer from 0 up to, not including, count, drawn from a CSPRNG
 * (`crypto.getRandomValues`), or from drawWords when given.
 *
 * Uses rejection sampling over 32-bit words, as randomStringFromCharacterSet does over bytes: a word
 * at or above the largest multiple of count is drawn again, since `word % count` alone would favor the
 * smaller results. Count is from 1 to 2^32, the most a 32-bit word can choose among.
 *
 * @example
 * const index = randomIntegerBelow(items.length);
 */
export function randomIntegerBelow(count: number, drawWords: RandomWordSourceType = cryptographicWords): number {
    if(!Number.isInteger(count) || count < 1 || count > 0x1_0000_0000) {
        throw new RangeError(`count must be an integer from 1 to 2^32, got ${count}`);
    }
    // Largest multiple of count representable in a 32-bit word; words at or above it are rejected.
    const limit = Math.floor(0x1_0000_0000 / count) * count;
    const word = new Uint32Array(1);
    for(;;) {
        drawWords(word);
        const value = word[0] ?? 0;
        if(value < limit) {
            return value % count;
        }
    }
}

/**
 * Returns a copy of the items in a uniformly random order, every ordering equally likely, drawn from a
 * CSPRNG through randomIntegerBelow. The input is left as it was.
 *
 * The inside-out Fisher-Yates shuffle: each item in turn takes a random position among those filled so
 * far, and whatever held that position moves to the end. `splice` does both in one call: it puts the
 * item at the chosen position and hands back what was there, which `push` appends; when the chosen
 * position is the end itself, nothing was there and the item simply lands at the end.
 *
 * @example
 * const order = randomShuffled(peers);
 */
export function randomShuffled<Item>(items: readonly Item[]): Item[] {
    const result: Item[] = [];
    items.forEach(function(item, index) {
        result.push(...result.splice(randomIntegerBelow(index + 1), 1, item));
    });
    return result;
}
