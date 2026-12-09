// Dependencies - Nexus
import { bigIntToBytes, bytesToBigInt, bytesToHex } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import {
    Secp256k1CurveOrder,
    Secp256k1FieldPrime,
    secp256k1GeneratePrivateKey,
    Secp256k1Generator,
    Secp256k1Infinity,
    secp256k1PointAdd,
    secp256k1PointFromBytes,
    secp256k1PointIsInfinity,
    secp256k1PointMultiply,
    secp256k1PointsToAffine,
    secp256k1PointToAffine,
    secp256k1PointToBytes,
    secp256k1PublicKey,
} from '@nexus/source/security/cryptography/curves/Secp256k1';
import { Test } from '@nexus/source/testing/Test';

Test.case('the generator is on the curve, and n - 1 times it plus it is infinity', function() {
    const affine = secp256k1PointToAffine(Secp256k1Generator);
    Assert.equal((affine.y * affine.y - affine.x ** 3n - 7n) % Secp256k1FieldPrime, 0n);
    const lastPoint = secp256k1PointMultiply(Secp256k1Generator, Secp256k1CurveOrder - 1n);
    Assert.equal(secp256k1PointIsInfinity(secp256k1PointAdd(lastPoint, Secp256k1Generator)), true);
    // (n - 1)G is -G: the same x, y reflected.
    Assert.equal(secp256k1PointToAffine(lastPoint).x, affine.x);
    Assert.equal(secp256k1PointToAffine(lastPoint).y, Secp256k1FieldPrime - affine.y);
});

Test.case('one addition formula serves doubling, infinity and ordinary sums alike', function() {
    const twice = secp256k1PointAdd(Secp256k1Generator, Secp256k1Generator);
    Assert.equal(secp256k1PointToAffine(twice), secp256k1PointToAffine(secp256k1PointMultiply(Secp256k1Generator, 2n)));
    Assert.equal(
        secp256k1PointToAffine(secp256k1PointAdd(Secp256k1Generator, Secp256k1Infinity)),
        secp256k1PointToAffine(Secp256k1Generator),
    );
    Assert.equal(secp256k1PointIsInfinity(secp256k1PointMultiply(Secp256k1Generator, 0n)), true);
    // 3G two ways, and the batch normalization agrees with one at a time.
    const threeTimes = secp256k1PointAdd(twice, Secp256k1Generator);
    Assert.equal(
        secp256k1PointToAffine(threeTimes),
        secp256k1PointToAffine(secp256k1PointMultiply(Secp256k1Generator, 3n)),
    );
    Assert.equal(secp256k1PointsToAffine([Secp256k1Generator, twice, threeTimes]), [
        secp256k1PointToAffine(Secp256k1Generator),
        secp256k1PointToAffine(twice),
        secp256k1PointToAffine(threeTimes),
    ]);
    Assert.throws(() => secp256k1PointMultiply(Secp256k1Generator, Secp256k1CurveOrder), {
        message: /below the curve order/,
    });
});

Test.case('public keys round-trip through both of their encodings, and a point off the curve is refused', function() {
    const publicKey = secp256k1PublicKey(bigIntToBytes(1n, 32));
    Assert.equal(bytesToHex(publicKey), `04${bytesToHex(secp256k1PointToBytes(Secp256k1Generator)).slice(2)}`);
    const compressed = secp256k1PublicKey(bigIntToBytes(1n, 32), true);
    Assert.equal(compressed.length, 33);
    Assert.equal(
        secp256k1PointToAffine(secp256k1PointFromBytes(compressed)),
        secp256k1PointToAffine(Secp256k1Generator),
    );
    const offCurve = new Uint8Array(publicKey);
    offCurve[64] = (offCurve[64] ?? 0) ^ 1;
    Assert.throws(() => secp256k1PointFromBytes(offCurve), { message: /not a point/ });
});

Test.case('key generation redraws a zero key and one at or above n rather than reducing it', function() {
    const draws = [
        new Uint8Array(32),
        bigIntToBytes(Secp256k1CurveOrder, 32),
        bigIntToBytes(Secp256k1CurveOrder - 1n, 32),
    ];
    let calls = 0;
    const privateKey = secp256k1GeneratePrivateKey(function(length) {
        Assert.equal(length, 32);
        const next = draws[calls++];
        if(next === undefined) {
            throw new Error('drew more than three times');
        }
        return next;
    });
    Assert.equal(calls, 3);
    Assert.equal(bytesToBigInt(privateKey), Secp256k1CurveOrder - 1n);
    // The default source draws distinct keys.
    Assert.notEqual(bytesToHex(secp256k1GeneratePrivateKey()), bytesToHex(secp256k1GeneratePrivateKey()));
});
