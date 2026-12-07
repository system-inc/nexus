/*
 * Secp256k1 - the elliptic curve Bitcoin and Ethereum sign with: keys, public key derivation, ECDSA
 * signatures with deterministic nonces, verification, and recovering the signer from a signature.
 *
 * Neither runtime covers this. `crypto.subtle` doesn't offer secp256k1 at all, and `node:crypto`,
 * which does, always hashes what it signs (so it can't sign a Keccak digest), draws a random nonce,
 * and returns neither a low-s signature nor the recovery id Ethereum needs to name the signer. So the
 * curve arithmetic is written here, on BigInt, from the published definitions:
 *
 * - The curve and its constants are `SEC 2` version 2, section 2.4.1: y^2 = x^3 + 7 over the prime
 *   field p = 2^256 - 2^32 - 977, with the generator G and its order n given there.
 * - Points are held in homogeneous projective coordinates (X : Y : Z), affine (X/Z, Y/Z), and added
 *   with Renes, Costello and Batina's complete formula for curves with a = 0 (Algorithm 7 of
 *   "Complete addition formulas for prime order elliptic curves", 2015). Complete means one formula
 *   is right for every pair of points, doubling and the point at infinity included, so there is no
 *   special case to branch on and none to get wrong.
 * - Nonces are RFC 6979's deterministic HMAC-SHA256 construction (section 3.2), so a signature never
 *   depends on a random number generator being good at the moment it signs, and signing the same
 *   digest with the same key gives the same signature every time.
 * - Signatures are normalized to low s (s at most n/2), the form Bitcoin's `BIP 62` and Ethereum's
 *   `EIP-2` require, with the recovery id flipped to match.
 *
 * Not constant time. JavaScript's BigInt arithmetic takes time that depends on its operands, so the
 * Montgomery ladder below does the same operations for every key bit and that is as far as this code
 * can go: an attacker who can time many signatures on the same machine may learn something about the
 * key. That is acceptable for a signer on a single-user machine, signing occasionally, where nobody
 * else can run code beside it. It is not acceptable on a shared box, a server that signs for others,
 * or anywhere an untrusted process shares the CPU; a signer there needs a constant-time native
 * implementation. A private key is held as bytes by the caller, but the BigInt copies made from it
 * here can't be zeroed and live until they're collected.
 *
 * Runtime neutral: the nonce's HMAC is `crypto.subtle` and key generation draws from
 * `crypto.getRandomValues` unless the caller hands in its own source, so this runs in Node, browsers
 * and Workers alike.
 */

// Dependencies - Nexus
import { bigIntToBytes, bytesToBigInt, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';

// The field prime, `SEC 2` section 2.4.1.
export const Secp256k1FieldPrime = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;

// The order of the generator, and so of every point on the curve (its cofactor is 1), `SEC 2` section 2.4.1.
export const Secp256k1CurveOrder = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

// A point in homogeneous projective coordinates: affine x is x / z and affine y is y / z. Z of zero is infinity.
export interface Secp256k1PointInterface {
    readonly x: bigint;
    readonly y: bigint;
    readonly z: bigint;
}

// A point's affine coordinates, each reduced into the field.
export interface Secp256k1AffinePointInterface {
    readonly x: bigint;
    readonly y: bigint;
}

// The generator G, `SEC 2` section 2.4.1.
export const Secp256k1Generator: Secp256k1PointInterface = {
    x: 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
    y: 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n,
    z: 1n,
};

// The point at infinity, the group's identity.
export const Secp256k1Infinity: Secp256k1PointInterface = { x: 0n, y: 1n, z: 0n };

/*
 * An ECDSA signature. recovery is the bit Ethereum calls yParity (0 or 1): which of the two points with
 * x equal to r was the nonce point, which is what lets a verifier recover the signer's public key.
 */
export interface Secp256k1SignatureInterface {
    readonly r: bigint;
    readonly s: bigint;
    readonly recovery: number;
}

// 3b for b = 7, the constant the complete addition formula multiplies by.
const curveBTimesThree = 21n;
const halfCurveOrder = Secp256k1CurveOrder >> 1n;
// p is 3 mod 4, so a square root is a single power: a^((p + 1) / 4).
const squareRootExponent = (Secp256k1FieldPrime + 1n) >> 2n;

function fieldAdd(left: bigint, right: bigint): bigint {
    const sum = left + right;
    return sum >= Secp256k1FieldPrime ? sum - Secp256k1FieldPrime : sum;
}

function fieldSubtract(left: bigint, right: bigint): bigint {
    const difference = left - right;
    return difference < 0n ? difference + Secp256k1FieldPrime : difference;
}

function fieldMultiply(left: bigint, right: bigint): bigint {
    return (left * right) % Secp256k1FieldPrime;
}

// base^exponent mod modulus by square and multiply. The exponents here are public constants.
function modularPower(base: bigint, exponent: bigint, modulus: bigint): bigint {
    let result = 1n;
    let square = base % modulus;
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
function modularInverse(value: bigint, modulus: bigint): bigint {
    const reduced = ((value % modulus) + modulus) % modulus;
    if(reduced === 0n) {
        throw new RangeError('Zero has no inverse.');
    }
    return modularPower(reduced, modulus - 2n, modulus);
}

function scalarModulo(value: bigint): bigint {
    const reduced = value % Secp256k1CurveOrder;
    return reduced < 0n ? reduced + Secp256k1CurveOrder : reduced;
}

// The right side of the curve equation, x^3 + 7.
function curveRightSide(x: bigint): bigint {
    return fieldAdd(fieldMultiply(fieldMultiply(x, x), x), 7n);
}

// Whether a point is the point at infinity.
export function secp256k1PointIsInfinity(point: Secp256k1PointInterface): boolean {
    return point.z === 0n;
}

/*
 * The sum of two points, by the complete formula (Renes, Costello and Batina 2015, Algorithm 7, for
 * a = 0): 12 multiplications, 2 by the constant 3b, and right for doubling and infinity as well.
 */
export function secp256k1PointAdd(
    left: Secp256k1PointInterface,
    right: Secp256k1PointInterface,
): Secp256k1PointInterface {
    let t0 = fieldMultiply(left.x, right.x);
    let t1 = fieldMultiply(left.y, right.y);
    let t2 = fieldMultiply(left.z, right.z);
    let t3 = fieldMultiply(fieldAdd(left.x, left.y), fieldAdd(right.x, right.y));
    let t4 = fieldAdd(t0, t1);
    t3 = fieldSubtract(t3, t4);
    t4 = fieldMultiply(fieldAdd(left.y, left.z), fieldAdd(right.y, right.z));
    let x3 = fieldAdd(t1, t2);
    t4 = fieldSubtract(t4, x3);
    x3 = fieldMultiply(fieldAdd(left.x, left.z), fieldAdd(right.x, right.z));
    let y3 = fieldAdd(t0, t2);
    y3 = fieldSubtract(x3, y3);
    x3 = fieldAdd(t0, t0);
    t0 = fieldAdd(x3, t0);
    t2 = fieldMultiply(curveBTimesThree, t2);
    let z3 = fieldAdd(t1, t2);
    t1 = fieldSubtract(t1, t2);
    y3 = fieldMultiply(curveBTimesThree, y3);
    x3 = fieldMultiply(t4, y3);
    t2 = fieldMultiply(t3, t1);
    x3 = fieldSubtract(t2, x3);
    y3 = fieldMultiply(y3, t0);
    t1 = fieldMultiply(t1, z3);
    y3 = fieldAdd(t1, y3);
    t0 = fieldMultiply(t0, t3);
    z3 = fieldMultiply(z3, t4);
    z3 = fieldAdd(z3, t0);
    return { x: x3, y: y3, z: z3 };
}

/*
 * scalar times a point, by a Montgomery ladder: 256 steps whatever the scalar, each one addition and
 * one doubling, so the sequence of field operations is the same for every key. The scalar must be in
 * [0, n); zero gives infinity.
 */
export function secp256k1PointMultiply(point: Secp256k1PointInterface, scalar: bigint): Secp256k1PointInterface {
    if(scalar < 0n || scalar >= Secp256k1CurveOrder) {
        throw new RangeError('A secp256k1 scalar must be at least zero and below the curve order.');
    }
    let low = Secp256k1Infinity;
    let high = point;
    for(let bit = 255n; bit >= 0n; bit--) {
        if(((scalar >> bit) & 1n) === 0n) {
            high = secp256k1PointAdd(low, high);
            low = secp256k1PointAdd(low, low);
        }
        else {
            low = secp256k1PointAdd(low, high);
            high = secp256k1PointAdd(high, high);
        }
    }
    return low;
}

// A point's affine coordinates. Throws for infinity, which has none.
export function secp256k1PointToAffine(point: Secp256k1PointInterface): Secp256k1AffinePointInterface {
    if(secp256k1PointIsInfinity(point)) {
        throw new RangeError('The point at infinity has no affine coordinates.');
    }
    const inverse = modularInverse(point.z, Secp256k1FieldPrime);
    return { x: fieldMultiply(point.x, inverse), y: fieldMultiply(point.y, inverse) };
}

/*
 * Many points' affine coordinates for the price of one field inversion (Montgomery's trick: invert the
 * product of every z, then peel each inverse off with two multiplications). This is what lets a vanity
 * grind step through points without paying an inversion for each. Throws if any point is infinity.
 */
export function secp256k1PointsToAffine(points: readonly Secp256k1PointInterface[]): Secp256k1AffinePointInterface[] {
    const prefixProducts: bigint[] = [];
    let product = 1n;
    for(const point of points) {
        if(secp256k1PointIsInfinity(point)) {
            throw new RangeError('The point at infinity has no affine coordinates.');
        }
        prefixProducts.push(product);
        product = fieldMultiply(product, point.z);
    }
    let inverse = modularInverse(product, Secp256k1FieldPrime);
    const affinePoints: Secp256k1AffinePointInterface[] = new Array<Secp256k1AffinePointInterface>(points.length);
    for(let index = points.length - 1; index >= 0; index--) {
        const point = points[index];
        const prefixProduct = prefixProducts[index];
        // Both arrays are as long as points, so these are always present.
        if(point === undefined || prefixProduct === undefined) {
            throw new RangeError('A point went missing during batch normalization.');
        }
        const pointInverse = fieldMultiply(inverse, prefixProduct);
        inverse = fieldMultiply(inverse, point.z);
        affinePoints[index] = { x: fieldMultiply(point.x, pointInverse), y: fieldMultiply(point.y, pointInverse) };
    }
    return affinePoints;
}

/*
 * The point with this x whose y has the given parity (0 even, 1 odd), or null when x is not on the
 * curve. `BIP-340`'s lift_x is this with parity 0.
 */
export function secp256k1PointFromX(x: bigint, yParity: number): Secp256k1PointInterface | null {
    if(x >= Secp256k1FieldPrime) {
        return null;
    }
    const rightSide = curveRightSide(x);
    let y = modularPower(rightSide, squareRootExponent, Secp256k1FieldPrime);
    if(fieldMultiply(y, y) !== rightSide) {
        return null;
    }
    if(Number(y & 1n) !== yParity) {
        y = Secp256k1FieldPrime - y;
    }
    return { x, y, z: 1n };
}

/*
 * What secp256k1PointFromBytes throws for bytes that are no public key: its own class, not a RangeError, since the
 * bytes are input from outside and a RangeError says the code is wrong.
 */
export class Secp256k1PointBytesError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'Secp256k1PointBytesError';
    }
}

/*
 * A public key's point from its `SEC 1` encoding: 65 bytes uncompressed (0x04, x, y) or 33 compressed
 * (0x02 or 0x03 by y's parity, then x). Throws a Secp256k1PointBytesError for anything that isn't a
 * point on the curve, so a caller never verifies against a key an attacker shaped off the curve.
 */
export function secp256k1PointFromBytes(bytes: Uint8Array): Secp256k1PointInterface {
    if(bytes.length === 65 && bytes[0] === 0x04) {
        const x = bytesToBigInt(bytes.subarray(1, 33));
        const y = bytesToBigInt(bytes.subarray(33, 65));
        if(x >= Secp256k1FieldPrime || y >= Secp256k1FieldPrime || fieldMultiply(y, y) !== curveRightSide(x)) {
            throw new Secp256k1PointBytesError('Those bytes are not a point on secp256k1.');
        }
        return { x, y, z: 1n };
    }
    if(bytes.length === 33 && (bytes[0] === 0x02 || bytes[0] === 0x03)) {
        const point = secp256k1PointFromX(bytesToBigInt(bytes.subarray(1)), bytes[0] === 0x03 ? 1 : 0);
        if(point === null) {
            throw new Secp256k1PointBytesError('Those bytes are not a point on secp256k1.');
        }
        return point;
    }
    throw new Secp256k1PointBytesError(
        'A secp256k1 public key is 65 bytes starting 0x04, or 33 starting 0x02 or 0x03.',
    );
}

// A point's `SEC 1` encoding, 65 bytes uncompressed by default or 33 compressed. Throws for infinity.
export function secp256k1PointToBytes(point: Secp256k1PointInterface, compressed = false): Uint8Array<ArrayBuffer> {
    const affine = secp256k1PointToAffine(point);
    if(compressed) {
        return concatenateBytes([new Uint8Array([(affine.y & 1n) === 1n ? 0x03 : 0x02]), bigIntToBytes(affine.x, 32)]);
    }
    return concatenateBytes([new Uint8Array([0x04]), bigIntToBytes(affine.x, 32), bigIntToBytes(affine.y, 32)]);
}

// Whether bytes are a usable private key: exactly 32 of them, read as an integer in [1, n).
export function secp256k1PrivateKeyIsValid(privateKey: Uint8Array): boolean {
    if(privateKey.length !== 32) {
        return false;
    }
    const scalar = bytesToBigInt(privateKey);
    return scalar > 0n && scalar < Secp256k1CurveOrder;
}

function privateKeyScalar(privateKey: Uint8Array): bigint {
    if(!secp256k1PrivateKeyIsValid(privateKey)) {
        throw new RangeError('A secp256k1 private key is 32 bytes holding an integer from 1 to n - 1.');
    }
    return bytesToBigInt(privateKey);
}

/*
 * A fresh private key: 32 bytes from a cryptographically secure source, drawn again whenever they fall
 * outside [1, n). Redrawing rather than reducing modulo n keeps every key equally likely; the redraw
 * happens about once in 2^128 draws. randomBytes defaults to `crypto.getRandomValues`; a caller may
 * pass its runtime's own, such as `node:crypto`'s randomBytes, and must never pass anything weaker.
 */
export function secp256k1GeneratePrivateKey(
    randomBytes: (length: number) => Uint8Array = (length) => crypto.getRandomValues(new Uint8Array(length)),
): Uint8Array {
    for(;;) {
        const candidate = randomBytes(32);
        if(candidate.length !== 32) {
            throw new RangeError(`The random source returned ${candidate.length} bytes, not 32.`);
        }
        if(secp256k1PrivateKeyIsValid(candidate)) {
            return candidate;
        }
    }
}

// The public key for a private key, `SEC 1` encoded: 65 bytes uncompressed by default, or 33 compressed.
export function secp256k1PublicKey(privateKey: Uint8Array, compressed = false): Uint8Array<ArrayBuffer> {
    return secp256k1PointToBytes(secp256k1PointMultiply(Secp256k1Generator, privateKeyScalar(privateKey)), compressed);
}

// A digest as the integer ECDSA signs: bits2int for a 256-bit digest and a 256-bit order is the digest itself.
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
    const digestOctets = bigIntToBytes(scalarModulo(digestInteger(digest)), 32);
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
    const first = await deterministicNonces(digest, privateKeyScalar(privateKey)).next();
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
    const scalar = privateKeyScalar(privateKey);
    const message = scalarModulo(digestInteger(digest));
    for await(const nonce of deterministicNonces(digest, scalar)) {
        const noncePoint = secp256k1PointToAffine(secp256k1PointMultiply(Secp256k1Generator, nonce));
        const signatureR = scalarModulo(noncePoint.x);
        if(signatureR === 0n) {
            continue;
        }
        let signatureS = scalarModulo(
            modularInverse(nonce, Secp256k1CurveOrder) * scalarModulo(message + signatureR * scalar),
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
    const inverse = modularInverse(signature.s, Secp256k1CurveOrder);
    const sum = secp256k1PointAdd(
        secp256k1PointMultiply(Secp256k1Generator, scalarModulo(digestInteger(digest) * inverse)),
        secp256k1PointMultiply(publicPoint, scalarModulo(signature.r * inverse)),
    );
    if(secp256k1PointIsInfinity(sum)) {
        return false;
    }
    return scalarModulo(secp256k1PointToAffine(sum).x) === signature.r;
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
    const inverse = modularInverse(signature.r, Secp256k1CurveOrder);
    const publicPoint = secp256k1PointAdd(
        secp256k1PointMultiply(Secp256k1Generator, scalarModulo(-digestInteger(digest) * inverse)),
        secp256k1PointMultiply(noncePoint, scalarModulo(signature.s * inverse)),
    );
    if(secp256k1PointIsInfinity(publicPoint)) {
        throw new RangeError('That signature recovers to the point at infinity.');
    }
    return secp256k1PointToBytes(publicPoint);
}
