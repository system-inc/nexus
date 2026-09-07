export const GeneralRandomCharacterSet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export const LowercaseRandomCharacterSet = 'abcdefghijklmnopqrstuvwxyz0123456789';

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
function randomStringFromCharacterSet(length: number, characterSet: string): string {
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
        const bytes = crypto.getRandomValues(new Uint8Array(length - result.length));
        for(const byte of bytes) {
            if(byte < limit) {
                result += characterSet.charAt(byte % characterSetLength);
            }
        }
    }
    return result;
}

export async function generateRandomToken(length: number): Promise<string> {
    return randomStringFromCharacterSet(length, GeneralRandomCharacterSet);
}

export async function generateRandomIdentifier(
    length: number,
    customizedCharacterSet: string | undefined = undefined,
): Promise<string> {
    return randomStringFromCharacterSet(length, customizedCharacterSet ?? GeneralRandomCharacterSet);
}
