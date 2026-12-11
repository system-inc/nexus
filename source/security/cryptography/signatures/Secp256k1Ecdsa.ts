/*
 * Elliptic Curve Digital Signature Algorithm (ECDSA) signatures over secp256k1, deterministic nonces, verification and public key recovery.
 *
 * Neither runtime covers this. `crypto.subtle` doesn't offer secp256k1 at all, and `node:crypto`,
 * which does, always hashes what it signs (so it can't sign a Keccak digest), draws a random nonce,
 * and returns neither a low-s signature nor the recovery id Ethereum needs to name the signer.
 *
 * - Nonces are RFC 6979's deterministic HMAC-SHA256 construction (section 3.2), so a signature never
 *   depends on a random number generator being good at the moment it signs, and signing the same
 *   digest with the same key gives the same signature every time.
 * - Signatures are normalized to low s (s at most n/2), the form Bitcoin's `BIP 62` and Ethereum's
 *   `EIP-2` require, with the recovery id flipped to match.
 *
 * The underlying curve arithmetic uses JavaScript BigInt and is not constant time. See curves/Secp256k1.ts.
 */

// Dependencies - Nexus
import { bigIntToBytes, bytesToBigInt, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { inverseModuloPrime } from '@nexus/source/security/cryptography/ModularArithmetic';
import {
    Secp256k1CurveOrder,
    Secp256k1Generator,
    secp256k1PointAdd,
    Secp256k1PointBytesError,
    secp256k1PointFromBytes,
    secp256k1PointFromX,
    type Secp256k1PointInterface,
    secp256k1PointIsInfinity,
    secp256k1PointMultiply,
    secp256k1PointToAffine,
    secp256k1PointToBytes,
    secp256k1PrivateKeyScalar,
    secp256k1ScalarModulo,
} from '@nexus/source/security/cryptography/Secp256k1';

/*
 * An Elliptic Curve Digital Signature Algorithm (ECDSA) signature. recovery is the bit Ethereum calls yParity (0 or 1): which of the two points with
 * x equal to r was the nonce point, which is what lets a verifier recover the signer's public key.
 */
export interface Secp256k1SignatureInterface {
    readonly r: bigint;
    readonly s: bigint;
    readonly recovery: number;
}

const halfCurveOrder = Secp256k1CurveOrder >> 1n;

// A digest as the integer Elliptic Curve Digital Signature Algorithm (ECDSA) signs: bits2int for a 256-bit digest and a 256-bit order is the digest itself.
function digestInteger(digest: Uint8Array): bigint {
    if(digest.length !== 32) {
        throw new RangeError(`secp256k1 signs a 32-byte digest, not ${digest.length} bytes.`);
    }
    return bytesToBigInt(digest);
}

async function hmacSha256(
    key: Uint8Array<ArrayBuffer>,
    parts: readonly Uint8Array[],
): Promise<Uint8Array<ArrayBuffer>> {
    const cryptoKey = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, concatenateBytes(parts)));
}

/*
 * RFC 6979 section 3.2's candidate nonces for a digest and key, in order, each in [1, n). With SHA-256
 * and a 256-bit order every candidate is one HMAC block, so step h's loop takes a single V each time.
 * Callers take the first candidate that gives a usable signature.
 */
async function* deterministicNonces(digest: Uint8Array, privateKey: bigint): AsyncGenerator<bigint> {
    // Step a and b2: h1 as bits2octets, the digest reduced modulo n, and x as int2octets.
    const digestOctets = bigIntToBytes(secp256k1ScalarModulo(digestInteger(digest)), 32);
    const keyOctets = bigIntToBytes(privateKey, 32);
    // Steps b and c: the RFC's V and K.
    let hmacValue = new Uint8Array(32).fill(0x01);
    let hmacKey = new Uint8Array(32);
    // Steps d through g.
    hmacKey = await hmacSha256(hmacKey, [hmacValue, new Uint8Array([0x00]), keyOctets, digestOctets]);
    hmacValue = await hmacSha256(hmacKey, [hmacValue]);
    hmacKey = await hmacSha256(hmacKey, [hmacValue, new Uint8Array([0x01]), keyOctets, digestOctets]);
    hmacValue = await hmacSha256(hmacKey, [hmacValue]);
    // Step h.
    for(;;) {
        hmacValue = await hmacSha256(hmacKey, [hmacValue]);
        const candidate = bytesToBigInt(hmacValue);
        if(candidate > 0n && candidate < Secp256k1CurveOrder) {
            yield candidate;
        }
        hmacKey = await hmacSha256(hmacKey, [hmacValue, new Uint8Array([0x00])]);
        hmacValue = await hmacSha256(hmacKey, [hmacValue]);
    }
}

// The first RFC 6979 nonce for a digest and key, the k a signature uses unless it gives r or s of zero.
export async function secp256k1DeterministicNonce(digest: Uint8Array, privateKey: Uint8Array): Promise<bigint> {
    const first = await deterministicNonces(digest, secp256k1PrivateKeyScalar(privateKey)).next();
    // The generator never finishes; it yields for as long as it's asked.
    if(first.done === true) {
        throw new RangeError('RFC 6979 produced no nonce.');
    }
    return first.value;
}

/*
 * Sign a 32-byte digest. The nonce is RFC 6979's, s is normalized low with the recovery id flipped to
 * match, and the recovery id is 0 or 1. A nonce point whose x is at or above n would need recovery id
 * 2 or 3, which Ethereum can't carry; that happens about once in 2^128 signatures and throws rather
 * than signing something that recovers to the wrong key.
 */
export async function secp256k1Sign(digest: Uint8Array, privateKey: Uint8Array): Promise<Secp256k1SignatureInterface> {
    const scalar = secp256k1PrivateKeyScalar(privateKey);
    const message = secp256k1ScalarModulo(digestInteger(digest));
    for await(const nonce of deterministicNonces(digest, scalar)) {
        const noncePoint = secp256k1PointToAffine(secp256k1PointMultiply(Secp256k1Generator, nonce));
        const signatureR = secp256k1ScalarModulo(noncePoint.x);
        if(signatureR === 0n) {
            continue;
        }
        let signatureS = secp256k1ScalarModulo(
            inverseModuloPrime(nonce, Secp256k1CurveOrder) * secp256k1ScalarModulo(message + signatureR * scalar),
        );
        if(signatureS === 0n) {
            continue;
        }
        if(noncePoint.x >= Secp256k1CurveOrder) {
            throw new RangeError('The nonce point needs a recovery id above 1. Nothing was signed.');
        }
        let recovery = Number(noncePoint.y & 1n);
        if(signatureS > halfCurveOrder) {
            signatureS = Secp256k1CurveOrder - signatureS;
            recovery ^= 1;
        }
        return { r: signatureR, s: signatureS, recovery };
    }
    throw new RangeError('RFC 6979 produced no nonce.');
}

/*
 * Whether a signature is valid for a digest and a `SEC 1` public key. Strict the way Bitcoin and
 * Ethereum transactions are: r and s must each be in [1, n) and s must be low, so of a signature's two
 * forms only the normalized one verifies. A public key that isn't on the curve verifies nothing.
 */
export function secp256k1Verify(
    signature: Pick<Secp256k1SignatureInterface, 'r' | 's'>,
    digest: Uint8Array,
    publicKey: Uint8Array,
): boolean {
    if(signature.r <= 0n || signature.r >= Secp256k1CurveOrder || signature.s <= 0n || signature.s > halfCurveOrder) {
        return false;
    }
    let publicPoint: Secp256k1PointInterface;
    try {
        publicPoint = secp256k1PointFromBytes(publicKey);
    }
    catch(error) {
        if(error instanceof Secp256k1PointBytesError) {
            return false;
        }
        throw error;
    }
    const inverse = inverseModuloPrime(signature.s, Secp256k1CurveOrder);
    const sum = secp256k1PointAdd(
        secp256k1PointMultiply(Secp256k1Generator, secp256k1ScalarModulo(digestInteger(digest) * inverse)),
        secp256k1PointMultiply(publicPoint, secp256k1ScalarModulo(signature.r * inverse)),
    );
    if(secp256k1PointIsInfinity(sum)) {
        return false;
    }
    return secp256k1ScalarModulo(secp256k1PointToAffine(sum).x) === signature.r;
}

/*
 * The public key that made a signature over a digest, 65 bytes uncompressed, from r, s and the
 * recovery id. Accepts either s, since recovery is arithmetic and not a validity check; a caller that
 * needs the strict form verifies as well. Throws when the signature names no point.
 */
export function secp256k1RecoverPublicKey(
    signature: Secp256k1SignatureInterface,
    digest: Uint8Array,
): Uint8Array<ArrayBuffer> {
    if(
        signature.r <= 0n ||
        signature.r >= Secp256k1CurveOrder ||
        signature.s <= 0n ||
        signature.s >= Secp256k1CurveOrder
    ) {
        throw new RangeError('A signature needs r and s from 1 to n - 1.');
    }
    if(signature.recovery !== 0 && signature.recovery !== 1) {
        throw new RangeError(`A recovery id is 0 or 1, not ${signature.recovery}.`);
    }
    const noncePoint = secp256k1PointFromX(signature.r, signature.recovery);
    if(noncePoint === null) {
        throw new RangeError('That signature names no point on secp256k1.');
    }
    // Q = r^-1 (s R - z G), as (s r^-1) R + (-z r^-1) G.
    const inverse = inverseModuloPrime(signature.r, Secp256k1CurveOrder);
    const publicPoint = secp256k1PointAdd(
        secp256k1PointMultiply(Secp256k1Generator, secp256k1ScalarModulo(-digestInteger(digest) * inverse)),
        secp256k1PointMultiply(noncePoint, secp256k1ScalarModulo(signature.s * inverse)),
    );
    if(secp256k1PointIsInfinity(publicPoint)) {
        throw new RangeError('That signature recovers to the point at infinity.');
    }
    return secp256k1PointToBytes(publicPoint);
}
