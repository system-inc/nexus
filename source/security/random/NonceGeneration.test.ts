// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { generateNonce } from '@nexus/source/security/random/NonceGeneration';
import { Test } from '@nexus/source/testing/Test';

Test.group('NonceGeneration', function() {
    Test.group('generateNonce', function() {
        Test.case('generates a nonce as hex string', function() {
            const nonce = generateNonce();

            Assert.equal(typeof nonce, 'string');
            Assert.count(nonce, 32); // 16 bytes * 2 hex chars per byte
            Assert.equal(/^[0-9a-f]+$/.test(nonce), true);
        });

        Test.case('generates different nonces on multiple calls', function() {
            const nonce1 = generateNonce();
            const nonce2 = generateNonce();
            const nonce3 = generateNonce();

            Assert.notSame(nonce1, nonce2);
            Assert.notSame(nonce2, nonce3);
            Assert.notSame(nonce1, nonce3);
        });

        Test.case('generates nonces with consistent length', function() {
            for(let attempt = 0; attempt < 10; attempt++) {
                const nonce = generateNonce();
                Assert.count(nonce, 32);
            }
        });

        Test.case('generates nonces with only hexadecimal characters', function() {
            for(let attempt = 0; attempt < 10; attempt++) {
                const nonce = generateNonce();
                Assert.equal(/^[0-9a-f]+$/.test(nonce), true);
            }
        });

        Test.case('generates nonces with proper padding', function() {
            // Test that single digit hex values are padded with leading zero
            const nonce = generateNonce();

            // Split into pairs and check each is 2 characters
            for(let characterIndex = 0; characterIndex < nonce.length; characterIndex += 2) {
                const hexPair = nonce.slice(characterIndex, characterIndex + 2);
                Assert.count(hexPair, 2);
                Assert.equal(/^[0-9a-f]{2}$/.test(hexPair), true);
            }
        });

        Test.case('has high entropy (statistical test)', function() {
            const nonces = [];
            const iterations = 100;

            // Generate multiple nonces
            for(let iteration = 0; iteration < iterations; iteration++) {
                nonces.push(generateNonce());
            }

            // Check that all nonces are unique
            const uniqueNonces = new Set(nonces);
            Assert.count(uniqueNonces, iterations);

            // Check character distribution (should be roughly even for good entropy)
            const characterCounts: Record<string, number> = {};
            const allChars = nonces.join('');

            for(const character of allChars) {
                characterCounts[character] = (characterCounts[character] ?? 0) + 1;
            }

            // Should have all 16 hex characters represented
            const hexChars = '0123456789abcdef';
            for(const hexCharacter of hexChars) {
                Assert.true((characterCounts[hexCharacter] ?? 0) > 0);
            }
        });
    });
});
