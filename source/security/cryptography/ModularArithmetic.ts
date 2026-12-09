/*
 * Arithmetic modulo a number on BigInt, as the public-key code here builds on it: Secp256k1's field and RsaOaep's
 * public operation.
 */

/**
 * base^exponent mod modulus by square and multiply, for a positive modulus. Which steps run follows the exponent's
 * bits, so the work shows the exponent: it is for exponents that are public, a curve's constants or an RSA public
 * exponent, never a private key.
 *
 * @example
 * modularPower(message, 65537n, modulus) // RSA's public operation
 */
export function modularPower(base: bigint, exponent: bigint, modulus: bigint): bigint {
    let result = 1n % modulus;
    let square = ((base % modulus) + modulus) % modulus;
    for(let remaining = exponent; remaining > 0n; remaining >>= 1n) {
        if((remaining & 1n) === 1n) {
            result = (result * square) % modulus;
        }
        square = (square * square) % modulus;
    }
    return result;
}

/*
 * The inverse of a nonzero value modulo a prime, by Fermat's little theorem (a^(m-2)). Slower than the
 * extended Euclidean algorithm, but the work doesn't depend on the value, which matters when the value
 * is a nonce.
 */
export function inverseModuloPrime(value: bigint, modulus: bigint): bigint {
    const reduced = ((value % modulus) + modulus) % modulus;
    if(reduced === 0n) {
        throw new RangeError('Zero has no inverse.');
    }
    return modularPower(reduced, modulus - 2n, modulus);
}
