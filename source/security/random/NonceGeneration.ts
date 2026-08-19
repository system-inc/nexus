export function generateNonce(): string {
    return crypto
        .getRandomValues(new Uint8Array(16))
        .reduce((accumulated, byte) => accumulated + byte.toString(16).padStart(2, '0'), '');
}
