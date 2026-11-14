/*
 * Bech32 - the checksummed base 32 SegWit addresses are written in, in both its variants: Bech32 from
 * `BIP-173` (version 0 witness programs) and Bech32m from `BIP-350` (version 1 and up, Taproot's).
 *
 * A string is a human-readable part, the separator "1", and data characters from a 32-character
 * alphabet, the last six of which are a BCH checksum over the human-readable part and the data. The
 * checksum guarantees any four substitution errors are detected. The two variants differ only in the
 * constant the checksum is xored with: 1 for Bech32, 0x2bc830a3 for Bech32m. `BIP-350` changed it because
 * Bech32's checksum doesn't catch a "q" inserted or deleted just before a final "p".
 *
 * The rules are `BIP-173`'s "Bech32" section, verbatim: at most 90 characters, a human-readable part of
 * 1 to 83 characters each in ASCII 33 to 126, never mixed case, and the checksum is computed over the
 * lowercase form. The segwit address rules (witness version and program length) sit above this, with
 * the address code that knows which network's prefix it expects.
 *
 * Pure, runtime neutral.
 */

export type Bech32VariantType = 'Bech32' | 'Bech32m';

// A decoded string: its human-readable part (lowercase), its 5-bit data words, and which checksum it carries.
export interface Bech32DecodedInterface {
    readonly humanReadablePart: string;
    readonly words: Uint8Array<ArrayBuffer>;
    readonly variant: Bech32VariantType;
}

const alphabet = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const checksumConstants: Record<Bech32VariantType, number> = { Bech32: 1, Bech32m: 0x2bc830a3 };
const generator = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
const maximumLength = 90;

// `BIP-173`'s polymod, the BCH code's remainder over GF(32).
function polymod(values: readonly number[]): number {
    let checksum = 1;
    for(const value of values) {
        const top = checksum >>> 25;
        checksum = ((checksum & 0x1ffffff) << 5) ^ value;
        for(let bit = 0; bit < 5; bit++) {
            if(((top >>> bit) & 1) === 1) {
                checksum ^= generator[bit] ?? 0;
            }
        }
    }
    return checksum >>> 0;
}

// The human-readable part expanded for the checksum: each character's high bits, a zero, then its low bits.
function expandHumanReadablePart(humanReadablePart: string): number[] {
    const high: number[] = [];
    const low: number[] = [];
    for(let index = 0; index < humanReadablePart.length; index++) {
        const code = humanReadablePart.charCodeAt(index);
        high.push(code >>> 5);
        low.push(code & 31);
    }
    return [...high, 0, ...low];
}

function createChecksum(humanReadablePart: string, words: readonly number[], variant: Bech32VariantType): number[] {
    const value =
        polymod([...expandHumanReadablePart(humanReadablePart), ...words, 0, 0, 0, 0, 0, 0]) ^
        checksumConstants[variant];
    const checksum: number[] = [];
    for(let index = 0; index < 6; index++) {
        checksum.push((value >>> (5 * (5 - index))) & 31);
    }
    return checksum;
}

/*
 * A human-readable part and 5-bit words as a Bech32 or Bech32m string, lowercase. Throws when the
 * result would break `BIP-173`'s limits, so nothing this writes fails to decode.
 */
export function bech32Encode(humanReadablePart: string, words: readonly number[], variant: Bech32VariantType): string {
    const lowerPart = humanReadablePart.toLowerCase();
    if(lowerPart.length < 1 || lowerPart.length > 83) {
        throw new RangeError('A Bech32 human-readable part is 1 to 83 characters.');
    }
    for(let index = 0; index < lowerPart.length; index++) {
        const code = lowerPart.charCodeAt(index);
        if(code < 33 || code > 126) {
            throw new RangeError('A Bech32 human-readable part is printable ASCII, 33 to 126.');
        }
    }
    for(const word of words) {
        if(!Number.isInteger(word) || word < 0 || word > 31) {
            throw new RangeError('A Bech32 data word is an integer from 0 to 31.');
        }
    }
    if(lowerPart.length + 1 + words.length + 6 > maximumLength) {
        throw new RangeError(`A Bech32 string is at most ${maximumLength} characters.`);
    }
    const all = [...words, ...createChecksum(lowerPart, words, variant)];
    let encoded = `${lowerPart}1`;
    for(const word of all) {
        encoded += alphabet.charAt(word);
    }
    return encoded;
}

/*
 * A Bech32 or Bech32m string decoded, its variant read from whichever checksum constant it carries, or
 * null when it breaks any of `BIP-173`'s rules or carries neither checksum. The caller decides whether
 * the variant is the one it expects; `BIP-350` makes that the segwit layer's job.
 */
export function bech32Decode(text: string): Bech32DecodedInterface | null {
    if(text.length > maximumLength) {
        return null;
    }
    let hasLower = false;
    let hasUpper = false;
    for(let index = 0; index < text.length; index++) {
        const code = text.charCodeAt(index);
        if(code < 33 || code > 126) {
            return null;
        }
        if(code >= 97 && code <= 122) {
            hasLower = true;
        }
        if(code >= 65 && code <= 90) {
            hasUpper = true;
        }
    }
    if(hasLower && hasUpper) {
        return null;
    }
    const lower = text.toLowerCase();
    const separator = lower.lastIndexOf('1');
    // A human-readable part of at least one character, and at least six checksum characters after it.
    if(separator < 1 || separator + 7 > lower.length) {
        return null;
    }
    const humanReadablePart = lower.slice(0, separator);
    const values: number[] = [];
    for(const character of lower.slice(separator + 1)) {
        const value = alphabet.indexOf(character);
        if(value < 0) {
            return null;
        }
        values.push(value);
    }
    const residue = polymod([...expandHumanReadablePart(humanReadablePart), ...values]);
    let variant: Bech32VariantType;
    if(residue === checksumConstants.Bech32) {
        variant = 'Bech32';
    }
    else if(residue === checksumConstants.Bech32m) {
        variant = 'Bech32m';
    }
    else {
        return null;
    }
    return { humanReadablePart, words: new Uint8Array(values.slice(0, -6)), variant };
}

/*
 * Regroup bits: values of fromBits each into values of toBits each, big-endian, the conversion between
 * bytes and Bech32's 5-bit words (`BIP-173`'s reference convertbits). pad says whether a partial final
 * group is padded with zeros (encoding) or must be all zeros and fewer than fromBits wide (decoding).
 * Null when an input value is out of range or the padding is wrong.
 */
export function bech32ConvertBits(
    values: Iterable<number>,
    fromBits: number,
    toBits: number,
    pad: boolean,
): number[] | null {
    let accumulator = 0;
    let bits = 0;
    const result: number[] = [];
    const maximumValue = (1 << toBits) - 1;
    for(const value of values) {
        if(value < 0 || value >> fromBits !== 0) {
            return null;
        }
        accumulator = ((accumulator << fromBits) | value) & 0xffffff;
        bits += fromBits;
        while(bits >= toBits) {
            bits -= toBits;
            result.push((accumulator >> bits) & maximumValue);
        }
    }
    if(pad) {
        if(bits > 0) {
            result.push((accumulator << (toBits - bits)) & maximumValue);
        }
    }
    else if(bits >= fromBits || ((accumulator << (toBits - bits)) & maximumValue) !== 0) {
        return null;
    }
    return result;
}
