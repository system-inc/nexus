/*
 * secp256k1 field and group arithmetic, private keys and public key encodings, shared by Elliptic Curve Digital Signature Algorithm (ECDSA) and Schnorr.
 *
 * - The curve and its constants are `SEC 2` version 2, section 2.4.1: y^2 = x^3 + 7 over the prime
 *   field p = 2^256 - 2^32 - 977, with the generator G and its order n given there.
 * - Points are held in homogeneous projective coordinates (X : Y : Z), affine (X/Z, Y/Z), and added
 *   with Renes, Costello and Batina's complete formula for curves with a = 0 (Algorithm 7 of
 *   "Complete addition formulas for prime order elliptic curves", 2015). Complete means one formula
 *   is right for every pair of points, doubling and the point at infinity included, so there is no
 *   special case to branch on and none to get wrong.
 *
 * Not constant time. JavaScript's BigInt arithmetic takes time that depends on its operands, so the
 * Montgomery ladder below does the same operations for every key bit and that is as far as this code
 * can go: an attacker who can time many signatures on the same machine may learn something about the
 * key. That is acceptable for a signer on a single-user machine, signing occasionally, where nobody
 * else can run code beside it. It is not acceptable on a shared box, a server that signs for others,
 * or anywhere an untrusted process shares the CPU; a signer there needs a constant-time native
 * implementation. A private key is held as bytes by the caller, but the BigInt copies made from it
 * here can't be zeroed and live until they're collected.
 */

// Dependencies - Nexus
import { bigIntToBytes, bytesToBigInt, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { Random } from '@nexus/source/security/Random';
import { inverseModuloPrime, modularPower } from '@nexus/source/security/cryptography/ModularArithmetic';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';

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

// 3b for b = 7, the constant the complete addition formula multiplies by.
const curveBTimesThree = 21n;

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

export function secp256k1ScalarModulo(value: bigint): bigint {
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
    const inverse = inverseModuloPrime(point.z, Secp256k1FieldPrime);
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
    let inverse = inverseModuloPrime(product, Secp256k1FieldPrime);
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

export function secp256k1PrivateKeyScalar(privateKey: Uint8Array): bigint {
    if(!secp256k1PrivateKeyIsValid(privateKey)) {
        throw new RangeError('A secp256k1 private key is 32 bytes holding an integer from 1 to n - 1.');
    }
    return bytesToBigInt(privateKey);
}

// Length bytes from the platform's cryptographic source, the one a key draws from whatever random is in effect.
function cryptographicRandomBytes(length: number): Uint8Array {
    return Random.bytes(length, RandomNativeAdapter.fillBytes);
}

/*
 * A fresh private key: 32 bytes from a cryptographically secure source, drawn again whenever they fall
 * outside [1, n). Redrawing rather than reducing modulo n keeps every key equally likely; the redraw
 * happens about once in 2^128 draws. The default source is Web Crypto, RandomNativeAdapter, never the random
 * in effect; a caller may pass its runtime's own, such as `node:crypto`'s randomBytes, and must never
 * pass anything weaker.
 */
export function secp256k1GeneratePrivateKey(
    drawBytes: (length: number) => Uint8Array = cryptographicRandomBytes,
): Uint8Array {
    for(;;) {
        const candidate = drawBytes(32);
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
    return secp256k1PointToBytes(
        secp256k1PointMultiply(Secp256k1Generator, secp256k1PrivateKeyScalar(privateKey)),
        compressed,
    );
}
