/*
 * Secp256k1Schnorr - `BIP-340`'s Schnorr signatures on secp256k1, the signatures Taproot spends with.
 *
 * Written from `BIP-340`'s "Default Signing" and "Verification" sections, on the curve arithmetic in
 * Secp256k1.ts, so the two signature schemes share one implementation of the group:
 *
 * - A public key is 32 bytes, the x coordinate alone. The point it names is the one with even y
 *   (lift_x), so a signer whose point has odd y signs with n - d instead, and the nonce point is
 *   handled the same way.
 * - The nonce is derived from the key, the message and 32 bytes of auxiliary randomness, each passed
 *   through a tagged hash ("BIP0340/aux", "BIP0340/nonce", "BIP0340/challenge"). The key is xored with
 *   the hashed randomness before it's hashed again, which `BIP-340` recommends because it defends against
 *   differential power analysis better than appending it. With all-zero randomness the nonce is still
 *   deterministic and safe; fresh randomness is the default here, since it also hardens a signer
 *   against fault injection.
 * - The message is any length (`BIP-340` since its 2022 revision, with test vectors 15 to 18 for it).
 *   Taproot always signs a 32-byte sighash.
 * - Every signature is verified before it's returned, `BIP-340`'s own recommendation, so a fault during
 *   signing yields an exception instead of a signature that leaks the key.
 *
 * Not constant time, for the reasons Secp256k1.ts gives. Node-only through Hash.ts's tagged hash.
 */

// Dependencies - Nexus
import { bigIntToBytes, bytesToBigInt, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { sha256Tagged } from '@nexus/source/encoding/hashing/Hash';
import {
    Secp256k1CurveOrder,
    Secp256k1FieldPrime,
    Secp256k1Generator,
    secp256k1PointAdd,
    secp256k1PointFromX,
    secp256k1PointIsInfinity,
    secp256k1PointMultiply,
    secp256k1PointToAffine,
    secp256k1PrivateKeyIsValid,
} from '@nexus/source/security/cryptography/Secp256k1';
import { NativeRandom } from '@nexus/source/security/random/NativeRandom';
import { randomBytes } from '@nexus/source/security/random/Random';

function scalarModulo(value: bigint): bigint {
    const reduced = value % Secp256k1CurveOrder;
    return reduced < 0n ? reduced + Secp256k1CurveOrder : reduced;
}

function xorBytes(left: Uint8Array, right: Uint8Array): Uint8Array<ArrayBuffer> {
    const result = new Uint8Array(left.length);
    for(let index = 0; index < left.length; index++) {
        result[index] = (left[index] ?? 0) ^ (right[index] ?? 0);
    }
    return result;
}

// The signature's auxiliary randomness, from the platform's cryptographic source whatever random is in effect.
function defaultAuxiliaryRandom(): Uint8Array<ArrayBuffer> {
    return randomBytes(32, NativeRandom.fillBytes);
}

// The x-only public key for a private key: the 32-byte x coordinate of d G. Throws for an invalid key.
export function schnorrPublicKey(privateKey: Uint8Array): Uint8Array<ArrayBuffer> {
    if(!secp256k1PrivateKeyIsValid(privateKey)) {
        throw new RangeError('A secp256k1 private key is 32 bytes holding an integer from 1 to n - 1.');
    }
    const point = secp256k1PointToAffine(secp256k1PointMultiply(Secp256k1Generator, bytesToBigInt(privateKey)));
    return bigIntToBytes(point.x, 32);
}

/*
 * The point an x-only public key names, `BIP-340`'s lift_x: the point with that x and even y. Null when
 * the bytes aren't 32 long, x is not below p, or no point has that x.
 */
export function schnorrPublicKeyPoint(publicKey: Uint8Array): ReturnType<typeof secp256k1PointFromX> {
    if(publicKey.length !== 32) {
        return null;
    }
    return secp256k1PointFromX(bytesToBigInt(publicKey), 0);
}

/*
 * Whether a 64-byte `BIP-340` signature is valid for a message and a 32-byte x-only public key. Follows
 * the verification algorithm exactly: the key must lift, r must be below p, s below n, and the point
 * s G - e P must be finite, have even y, and have x equal to r.
 */
export function schnorrVerify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
    if(signature.length !== 64) {
        return false;
    }
    const publicPoint = schnorrPublicKeyPoint(publicKey);
    if(publicPoint === null) {
        return false;
    }
    const signatureR = bytesToBigInt(signature.subarray(0, 32));
    const signatureS = bytesToBigInt(signature.subarray(32, 64));
    if(signatureR >= Secp256k1FieldPrime || signatureS >= Secp256k1CurveOrder) {
        return false;
    }
    const challenge = scalarModulo(
        bytesToBigInt(sha256Tagged('BIP0340/challenge', signature.subarray(0, 32), publicKey, message)),
    );
    // R = s G - e P, as s G + (n - e) P. The ladder takes a scalar in [0, n), so a zero e stays zero.
    const negatedChallenge = challenge === 0n ? 0n : Secp256k1CurveOrder - challenge;
    const noncePoint = secp256k1PointAdd(
        secp256k1PointMultiply(Secp256k1Generator, signatureS),
        secp256k1PointMultiply(publicPoint, negatedChallenge),
    );
    if(secp256k1PointIsInfinity(noncePoint)) {
        return false;
    }
    const affine = secp256k1PointToAffine(noncePoint);
    return (affine.y & 1n) === 0n && affine.x === signatureR;
}

/*
 * A `BIP-340` signature, 64 bytes: R's x coordinate, then s. auxiliaryRandom is 32 bytes and defaults to
 * fresh randomness; a test passes the vectors' own. Throws for an invalid key, or if the signature it
 * made doesn't verify, which only a fault in the arithmetic could cause.
 */
export function schnorrSign(
    message: Uint8Array,
    privateKey: Uint8Array,
    auxiliaryRandom: Uint8Array = defaultAuxiliaryRandom(),
): Uint8Array<ArrayBuffer> {
    if(!secp256k1PrivateKeyIsValid(privateKey)) {
        throw new RangeError('A secp256k1 private key is 32 bytes holding an integer from 1 to n - 1.');
    }
    if(auxiliaryRandom.length !== 32) {
        throw new RangeError(`BIP-340's auxiliary randomness is 32 bytes, not ${auxiliaryRandom.length}.`);
    }
    const secretScalar = bytesToBigInt(privateKey);
    const publicPoint = secp256k1PointToAffine(secp256k1PointMultiply(Secp256k1Generator, secretScalar));
    const signingScalar = (publicPoint.y & 1n) === 0n ? secretScalar : Secp256k1CurveOrder - secretScalar;
    const publicKeyBytes = bigIntToBytes(publicPoint.x, 32);

    const masked = xorBytes(bigIntToBytes(signingScalar, 32), sha256Tagged('BIP0340/aux', auxiliaryRandom));
    const nonceCandidate = scalarModulo(bytesToBigInt(sha256Tagged('BIP0340/nonce', masked, publicKeyBytes, message)));
    if(nonceCandidate === 0n) {
        // A hash of zero modulo n happens with probability about 2^-256.
        throw new RangeError('The BIP-340 nonce came out zero. Nothing was signed.');
    }
    const noncePoint = secp256k1PointToAffine(secp256k1PointMultiply(Secp256k1Generator, nonceCandidate));
    const nonce = (noncePoint.y & 1n) === 0n ? nonceCandidate : Secp256k1CurveOrder - nonceCandidate;
    const nonceXBytes = bigIntToBytes(noncePoint.x, 32);

    const challenge = scalarModulo(
        bytesToBigInt(sha256Tagged('BIP0340/challenge', nonceXBytes, publicKeyBytes, message)),
    );
    const signature = concatenateBytes([
        nonceXBytes,
        bigIntToBytes(scalarModulo(nonce + challenge * signingScalar), 32),
    ]);
    if(!schnorrVerify(signature, message, publicKeyBytes)) {
        throw new RangeError('The BIP-340 signature did not verify. Nothing was returned.');
    }
    return signature;
}
