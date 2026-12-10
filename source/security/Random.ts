/*
 * Random draws: bytes, tokens, identifiers, hexadecimal text, UUIDs, integers, fractions and shuffles. Randomness is a
 * capability, and Random is how code reaches it: Random.uuid(), Random.fraction() and the rest draw from
 * currentRandom(), the random runWithRandom handed the work, or the entered environment's (see
 * environment/Environment.ts), RandomNativeAdapter (RandomNativeAdapter.ts), the platform's cryptographic source, in each one so far,
 * outside every run. A test case that asks for it runs under its seeded random, so its draws come out the same again
 * from its seed. Every draw also takes a source of its own in place of the one in effect, as a test does to choose the
 * bytes.
 *
 * The random in effect is for draws that need no secrecy: names, identifiers, jitter, shuffles, test inputs. A key, an
 * initialization vector, a nonce or anything else an attacker must not guess draws from RandomNativeAdapter directly, as
 * security/cryptography and NonceGeneration do, so no random a piece of work is handed ever reaches it.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { bytesToHex, byteView } from '@nexus/source/encoding/ByteEncoding';
import { runWithEnvironment } from '@nexus/source/environment/Environment';

export const GeneralRandomCharacterSet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export const LowercaseRandomCharacterSet = 'abcdefghijklmnopqrstuvwxyz0123456789';

// Fills bytes with random bytes in place.
export type RandomByteSourceType = (bytes: Uint8Array<ArrayBuffer>) => void;

// Fills words with random 32-bit words in place.
export type RandomWordSourceType = (words: Uint32Array<ArrayBuffer>) => void;

// A source of randomness: RandomNativeAdapter, or a seeded one, as RandomSeededAdapter and a test case's RandomTestAdapter are.
export interface RandomAdapterInterface {
    readonly fillBytes: RandomByteSourceType;
    readonly fillWords: RandomWordSourceType;
}

const randoms = defineCapability<RandomAdapterInterface>('Random', function(environment) {
    return environment.random;
});

// The random this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentRandom(): RandomAdapterInterface {
    return randoms.currentAdapter();
}

// Runs work, and everything it awaits or schedules, under random, answering what work answers.
export function runWithRandom<Result>(random: RandomAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ random }, work);
}

// The byte source every draw takes unless a caller passes its own: the random in effect, read at each draw.
function bytesInEffect(bytes: Uint8Array<ArrayBuffer>): void {
    currentRandom().fillBytes(bytes);
}

// The word source every draw takes unless a caller passes its own: the random in effect, read at each draw.
function wordsInEffect(words: Uint32Array<ArrayBuffer>): void {
    currentRandom().fillWords(words);
}

// Web Crypto accepts at most 65,536 bytes in one draw, so a caller's own source is never asked for more at once either.
const maximumBytesPerDraw = 65_536;

/**
 * Returns length random bytes from the random in effect, or from drawBytes when given. Draws are bounded so a larger
 * request works on every Web Crypto host. Key material draws from RandomNativeAdapter, never the random in effect.
 *
 * @example
 * const keyMaterial = Random.bytes(32, RandomNativeAdapter.fillBytes);
 */
function randomBytes(length: number, drawBytes: RandomByteSourceType = bytesInEffect): Uint8Array<ArrayBuffer> {
    if(!Number.isSafeInteger(length) || length < 0) {
        throw new RangeError(
            `Random.bytes takes a length that is a whole number of zero or more, not ${String(length)}`,
        );
    }
    const bytes = new Uint8Array(length);
    for(let offset = 0; offset < length; offset += maximumBytesPerDraw) {
        drawBytes(bytes.subarray(offset, offset + maximumBytesPerDraw));
    }
    return bytes;
}

/**
 * Builds a random string by drawing bytes from drawBytes rather than
 * `Math.random()`, which is not cryptographically secure, must never back
 * tokens or identifiers, and draws what no test can draw again.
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
 * Synchronous, because every source behind them is: `crypto.getRandomValues` fills a buffer in
 * place and returns it, and only `crypto.subtle` is promise-based. An await here would cost every
 * caller a turn for nothing and tell a reader there was asynchrony to find. A token that must stay
 * secret passes RandomNativeAdapter.fillBytes, so the random in effect never reaches it.
 */
function generateRandomToken(length: number, drawBytes: RandomByteSourceType = bytesInEffect): string {
    return randomStringFromCharacterSet(length, GeneralRandomCharacterSet, drawBytes);
}

function generateRandomIdentifier(
    length: number,
    customizedCharacterSet?: string,
    drawBytes: RandomByteSourceType = bytesInEffect,
): string {
    return randomStringFromCharacterSet(length, customizedCharacterSet ?? GeneralRandomCharacterSet, drawBytes);
}

// The sixteen characters of lowercase hexadecimal, in value order, so a byte's low four bits choose its character.
const hexCharacterSet = '0123456789abcdef';

/**
 * Random lowercase hexadecimal text, length characters long, drawn from the random in effect, or from drawBytes when
 * given, as a test passes `testContext.random.fillBytes` to draw the same text again from its seed.
 *
 * For a short suffix that keeps a name apart from its neighbors, a staging file's or a run's, where a time or a
 * process identifier collides within a millisecond and can be guessed. Each character is four bits, so twelve are 48.
 * Sixteen divides 256, so no byte is ever drawn again. A length that isn't a whole number of zero or more is the
 * caller's defect, so it throws a RangeError.
 *
 * @example
 * Random.hex(6) // Returns "3f9a0c"
 */
function randomHex(length: number, drawBytes: RandomByteSourceType = bytesInEffect): string {
    if(!Number.isSafeInteger(length) || length < 0) {
        throw new RangeError(`Random.hex takes a length that is a whole number of zero or more, not ${String(length)}`);
    }
    return randomStringFromCharacterSet(length, hexCharacterSet, drawBytes);
}

/**
 * A random version 4 UUID, in the lowercase form `isUuid` checks: 122 bits from the random in effect, or from drawBytes
 * when given, and the six bits RFC 9562 section 5.4 fixes, the version and the variant.
 *
 * Built here from sixteen drawn bytes, rather than taken from `crypto.randomUUID`, so it takes a byte source as every
 * draw in this module does: the platform's draws its own bytes, so a test that named its rows with it could never
 * name them the same way twice, and a failure that hung on an identifier could not be replayed from the case's seed.
 *
 * @example
 * Random.uuid() // Returns "0b76aa3c-5271-441e-a5a1-5cd99b8a4f1d"
 * Random.uuid(testContext.random.fillBytes) // The same identifier on every run with the case's seed
 */
function randomUuid(drawBytes: RandomByteSourceType = bytesInEffect): string {
    const bytes = randomBytes(16, drawBytes);
    // Byte 6's high four bits are the version, 0100; byte 8's high two bits are the variant, 10.
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex = bytesToHex(bytes);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Returns a uniformly random integer from 0 up to, not including, count, drawn from the random in
 * effect, or from drawWords when given.
 *
 * Uses rejection sampling over 32-bit words, as randomStringFromCharacterSet does over bytes: a word
 * at or above the largest multiple of count is drawn again, since `word % count` alone would favor the
 * smaller results. Count is from 1 to 2^32, the most a 32-bit word can choose among.
 *
 * @example
 * const index = Random.integerBelow(items.length);
 */
function randomIntegerBelow(count: number, drawWords: RandomWordSourceType = wordsInEffect): number {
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
 * Returns a uniformly random integer from minimum up to, not including, maximumExclusive, as Node's
 * `crypto.randomInt(min, max)` does, drawn from the random in effect through Random.integerBelow, or from drawWords when
 * given.
 *
 * Both ends are safe integers and the range they span holds from 1 to 2^32 integers, the most one 32-bit word can
 * choose among; any other is the caller's defect, so it throws a RangeError.
 *
 * @example
 * const sessionIdentifier = Random.integerInRange(1_000_000_000, 4_000_000_000);
 */
function randomIntegerInRange(
    minimum: number,
    maximumExclusive: number,
    drawWords: RandomWordSourceType = wordsInEffect,
): number {
    const count = maximumExclusive - minimum;
    if(
        !Number.isSafeInteger(minimum) ||
        !Number.isSafeInteger(maximumExclusive) ||
        !Number.isSafeInteger(count) ||
        count < 1 ||
        count > 0x1_0000_0000
    ) {
        throw new RangeError(
            `Random.integerInRange takes safe integers spanning from 1 to 2^32 integers, ` +
                `got ${String(minimum)} up to ${String(maximumExclusive)}`,
        );
    }
    return minimum + randomIntegerBelow(count, drawWords);
}

/**
 * A uniformly random unsigned 64-bit integer, from 0 up to 2^64, as a bigint: eight bytes from the random in effect, or
 * from drawBytes when given, read as one little-endian integer, so a test that chooses the bytes chooses the integer as
 * a wire format that carries it little-endian spells it.
 *
 * @example
 * const nonce = Random.unsigned64BitInteger(); // A Bitcoin peer's version nonce
 */
function randomUnsigned64BitInteger(drawBytes: RandomByteSourceType = bytesInEffect): bigint {
    return byteView(randomBytes(8, drawBytes)).getBigUint64(0, true);
}

/**
 * A number from 0 up to but not including 1, as Math.random answers, from one 32-bit word of the random in effect, or
 * of drawWords when given, so code that took Math.random draws what a test can draw again from its seed.
 *
 * @example
 * const jitter = 0.5 + Random.fraction() * 0.5;
 */
function randomFraction(drawWords: RandomWordSourceType = wordsInEffect): number {
    const word = new Uint32Array(1);
    drawWords(word);
    return (word[0] ?? 0) / 0x1_0000_0000;
}

/**
 * Returns a copy of the items in a uniformly random order, every ordering equally likely, drawn from the
 * random in effect through Random.integerBelow. The input is left as it was.
 *
 * The inside-out Fisher-Yates shuffle: each item in turn takes a random position among those filled so
 * far, and whatever held that position moves to the end. `splice` does both in one call: it puts the
 * item at the chosen position and hands back what was there, which `push` appends; when the chosen
 * position is the end itself, nothing was there and the item simply lands at the end.
 *
 * @example
 * const order = Random.shuffled(peers);
 */
function randomShuffled<Item>(items: readonly Item[]): Item[] {
    const result: Item[] = [];
    items.forEach(function(item, index) {
        result.push(...result.splice(randomIntegerBelow(index + 1), 1, item));
    });
    return result;
}

// Random as callers reach it: the random in effect's own fills, and every draw above, each from the random in effect
// unless a caller hands its own source.
export interface RandomInterface extends RandomAdapterInterface {
    readonly bytes: typeof randomBytes;
    readonly token: typeof generateRandomToken;
    readonly identifier: typeof generateRandomIdentifier;
    readonly hex: typeof randomHex;
    readonly uuid: typeof randomUuid;
    readonly integerBelow: typeof randomIntegerBelow;
    readonly integerInRange: typeof randomIntegerInRange;
    readonly unsigned64BitInteger: typeof randomUnsigned64BitInteger;
    readonly fraction: typeof randomFraction;
    readonly shuffled: typeof randomShuffled;
}

/**
 * The Random capability: Random.uuid(), Random.fraction(), Random.bytes(16) and the rest, each drawing from the random
 * in effect.
 *
 * @example
 * const jitter = Random.fraction() * spreadInMilliseconds;
 */
export const Random: RandomInterface = {
    fillBytes: bytesInEffect,
    fillWords: wordsInEffect,
    bytes: randomBytes,
    token: generateRandomToken,
    identifier: generateRandomIdentifier,
    hex: randomHex,
    uuid: randomUuid,
    integerBelow: randomIntegerBelow,
    integerInRange: randomIntegerInRange,
    unsigned64BitInteger: randomUnsigned64BitInteger,
    fraction: randomFraction,
    shuffled: randomShuffled,
};
