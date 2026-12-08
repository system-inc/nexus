// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { modularPower } from '@nexus/source/security/cryptography/ModularArithmetic';
import { Test } from '@nexus/source/testing/Test';

Test.case('modularPower matches powers worked by hand and Fermat over a prime', function() {
    // 4^13 is 67108864, which is 445 modulo 497.
    Assert.equal(modularPower(4n, 13n, 497n), 445n);
    Assert.equal(modularPower(7n, 0n, 13n), 1n);
    Assert.equal(modularPower(0n, 5n, 13n), 0n);
    // Every power is zero modulo one.
    Assert.equal(modularPower(5n, 3n, 1n), 0n);
    // A base past the modulus, or below zero, is reduced first: -1 squared is 1.
    Assert.equal(modularPower(500n, 1n, 497n), 3n);
    Assert.equal(modularPower(-1n, 2n, 497n), 1n);
    // Fermat's little theorem: a^(p-1) is 1 modulo a prime p that doesn't divide a, here the Mersenne prime 2^127 - 1.
    const prime = 2n ** 127n - 1n;
    Assert.equal(modularPower(123_456_789n, prime - 1n, prime), 1n);
});
