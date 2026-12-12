/*
 * RsaOaep - encrypting to an RSA public key with `OAEP` padding, RFC 8017 section 7.1.1, for the protocols that hand a
 * key over this way: an AirPlay 1 sender encrypts its AES session key to the AirPort Express's public key with
 * `RSA-OAEP` over SHA-1. The public key is read from a JSON Web Key's modulus and exponent, RFC 7518 section 6.3.1.
 *
 * Written here, on BigInt, from the RFC, rather than through node:crypto's publicEncrypt, because `OAEP` draws a random
 * seed and Node draws its own, so nothing could show the bytes come out as RSA Laboratories' published vectors say.
 * Here the seed is drawn from RandomNativeAdapter unless a test hands its own byte source, as it can for every draw in nexus.
 * The rest is the RFC's arithmetic: MGF1 over the hash Hash.ts makes, and one modular power with the public
 * exponent. That also leaves no OpenSSL limit on which keys it takes beyond what RSA itself requires.
 *
 * Not constant time, as no public-key operation on BigInt is (see Secp256k1.ts): the time a power takes depends a
 * little on the values it multiplies, and the message is one of them. OpenSSL's public operation isn't constant time
 * either. That is acceptable for a session key sent once to a receiver on the local network, from a machine nobody
 * else runs code on.
 */

// Dependencies - Nexus
import {
    bigIntToBytes,
    bytesToBigInt,
    canonicalBase64UrlToBytes,
    concatenateBytes,
} from '@nexus/source/encoding/ByteEncoding';
import { hashBytes } from '@nexus/source/encoding/hashing/Hash';
import { HashAlgorithms } from '@nexus/source/encoding/hashing/HashOptions';
import { Random, type RandomByteSourceType } from '@nexus/source/security/Random';
import { modularPower } from '@nexus/source/security/cryptography/ModularArithmetic';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';

// An RSA public key as a JSON Web Key spells it, RFC 7518 section 6.3.1: the modulus n and the public exponent e, each
// unsigned big-endian bytes in base64url without padding. Its kty, when present, is RSA.
export interface RsaJsonWebKeyInterface {
    readonly kty?: string;
    readonly n: string;
    readonly e: string;
}

// An RSA public key: its modulus and public exponent, and the modulus's length in whole bytes, which every ciphertext
// under it is.
export interface RsaPublicKeyInterface {
    readonly modulus: bigint;
    readonly publicExponent: bigint;
    readonly lengthInBytes: number;
}

export type RsaPublicKeyResultType =
    | { readonly outcome: 'Success'; readonly publicKey: RsaPublicKeyInterface }
    | { readonly outcome: 'Failure'; readonly failure: 'InvalidKey'; readonly message: string };

// The hashes `OAEP` is made over here, for its label and its mask alike. Sha1 is what AirPlay and most older protocols
// name; its collisions don't weaken `OAEP`, which needs neither collision resistance nor a secret.
export type RsaOaepHashType = 'Sha1' | 'Sha256' | 'Sha512';

export interface RsaOaepOptionsInterface {
    readonly hashAlgorithm: RsaOaepHashType;
    // Bytes the ciphertext is bound to without carrying them, which decrypting must name the same. Empty unless given,
    // as almost every protocol leaves it.
    readonly label?: Uint8Array;
}

export type RsaOaepEncryptResultType =
    | { readonly outcome: 'Success'; readonly ciphertext: Uint8Array<ArrayBuffer> }
    | { readonly outcome: 'Failure'; readonly failure: 'MessageTooLong'; readonly message: string };

// The failure for a key that can't be one, saying why.
function invalidKey(reason: string): Extract<RsaPublicKeyResultType, { outcome: 'Failure' }> {
    return {
        outcome: 'Failure',
        failure: 'InvalidKey',
        message: `The JSON Web Key is not an RSA public key: ${reason}`,
    };
}

/**
 * The RSA public key a JSON Web Key holds, or an InvalidKey failure for one that can't be: a kty other than RSA, n or
 * e not base64url as RFC 7518 spells it, a modulus that isn't odd and above one, or an exponent that isn't odd and
 * from 3 to below the modulus.
 *
 * @example
 * const imported = rsaPublicKeyFromJsonWebKey({ kty: 'RSA', n: modulusBase64Url, e: 'AQAB' });
 */
export function rsaPublicKeyFromJsonWebKey(jsonWebKey: RsaJsonWebKeyInterface): RsaPublicKeyResultType {
    if(jsonWebKey.kty !== undefined && jsonWebKey.kty !== 'RSA') {
        return invalidKey(`its kty is ${jsonWebKey.kty}, not RSA`);
    }
    const modulusBytes = canonicalBase64UrlToBytes(jsonWebKey.n);
    const exponentBytes = canonicalBase64UrlToBytes(jsonWebKey.e);
    if(modulusBytes === null || exponentBytes === null) {
        return invalidKey('its n and e must each be base64url without padding');
    }
    const modulus = bytesToBigInt(modulusBytes);
    const publicExponent = bytesToBigInt(exponentBytes);
    if(modulus <= 1n || (modulus & 1n) === 0n) {
        return invalidKey('its modulus must be odd and greater than one');
    }
    if(publicExponent < 3n || publicExponent >= modulus || (publicExponent & 1n) === 0n) {
        return invalidKey('its exponent must be odd, at least 3 and less than the modulus');
    }
    return {
        outcome: 'Success',
        publicKey: { modulus, publicExponent, lengthInBytes: Math.ceil(modulus.toString(16).length / 2) },
    };
}

// MGF1, RFC 8017 appendix B.2.1: the hash of the seed and a 4-byte big-endian counter from zero, end to end, cut to
// length bytes.
function maskGeneration(seed: Uint8Array, length: number, hashAlgorithm: RsaOaepHashType): Uint8Array<ArrayBuffer> {
    const pieces: Uint8Array[] = [];
    const hashLength = HashAlgorithms[hashAlgorithm].lengthInBytes;
    for(let counter = 0; counter * hashLength < length; counter++) {
        pieces.push(
            hashBytes(concatenateBytes([seed, bigIntToBytes(BigInt(counter), 4)]), { algorithm: hashAlgorithm }),
        );
    }
    return concatenateBytes(pieces).slice(0, length);
}

// The bytes with the mask laid over them, byte by byte, as a new array. The mask is at least as long as the bytes.
function maskedWith(bytes: Uint8Array, mask: Uint8Array): Uint8Array<ArrayBuffer> {
    return Uint8Array.from(bytes, (byte, index) => byte ^ (mask[index] ?? 0));
}

/**
 * The message encrypted to the public key with `RSA-OAEP`, RFC 8017 section 7.1.1, over the hash the options name:
 * as many bytes as the key's modulus. The seed is drawn from the platform's cryptographic source, RandomNativeAdapter, never
 * the random in effect, or from drawBytes when given, as a test does
 * to reproduce a published vector. A message longer than the key's length less twice the hash's and two is a
 * MessageTooLong failure, as the RFC says; a 2048-bit key with SHA-1 takes up to 214 bytes.
 *
 * @example
 * const encrypted = rsaOaepEncrypt(sessionKey, publicKey, { hashAlgorithm: 'Sha1' });
 */
export function rsaOaepEncrypt(
    message: Uint8Array,
    publicKey: RsaPublicKeyInterface,
    options: RsaOaepOptionsInterface,
    drawBytes: RandomByteSourceType = RandomNativeAdapter.fillBytes,
): RsaOaepEncryptResultType {
    const hashLength = HashAlgorithms[options.hashAlgorithm].lengthInBytes;
    const longestMessage = publicKey.lengthInBytes - 2 * hashLength - 2;
    if(message.length > longestMessage) {
        return {
            outcome: 'Failure',
            failure: 'MessageTooLong',
            message:
                `RSA-OAEP over ${options.hashAlgorithm} takes at most ${String(Math.max(0, longestMessage))} bytes ` +
                `under a ${String(publicKey.lengthInBytes)}-byte key, and this message is ${String(message.length)}`,
        };
    }
    // `EME-OAEP`, section 7.1.1 step 2: the label's hash, zeros, a one, then the message, masked by a fresh seed's MGF1,
    // and the seed masked by the masked block's.
    const dataBlock = concatenateBytes([
        hashBytes(options.label ?? new Uint8Array(0), { algorithm: options.hashAlgorithm }),
        new Uint8Array(longestMessage - message.length),
        new Uint8Array([0x01]),
        message,
    ]);
    const seed = Random.bytes(hashLength, drawBytes);
    const maskedDataBlock = maskedWith(dataBlock, maskGeneration(seed, dataBlock.length, options.hashAlgorithm));
    const maskedSeed = maskedWith(seed, maskGeneration(maskedDataBlock, hashLength, options.hashAlgorithm));
    const encodedMessage = concatenateBytes([new Uint8Array([0x00]), maskedSeed, maskedDataBlock]);
    // `RSAEP`, section 5.1.1: the encoded message as an integer, raised to the public exponent modulo the modulus. Its
    // leading zero byte keeps it below the modulus.
    const encrypted = modularPower(bytesToBigInt(encodedMessage), publicKey.publicExponent, publicKey.modulus);
    return { outcome: 'Success', ciphertext: bigIntToBytes(encrypted, publicKey.lengthInBytes) };
}
