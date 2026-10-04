// Dependencies - Nexus
import { generateNonce } from '@nexus/source/security/random/NonceGeneration';

describe('NonceGeneration', function() {
    describe('generateNonce', function() {
        it('should generate a nonce as hex string', function() {
            const nonce = generateNonce();

            expect(typeof nonce).toBe('string');
            expect(nonce.length).toBe(32); // 16 bytes * 2 hex chars per byte
            expect(/^[0-9a-f]+$/.test(nonce)).toBe(true);
        });

        it('should generate different nonces on multiple calls', function() {
            const nonce1 = generateNonce();
            const nonce2 = generateNonce();
            const nonce3 = generateNonce();

            expect(nonce1).not.toBe(nonce2);
            expect(nonce2).not.toBe(nonce3);
            expect(nonce1).not.toBe(nonce3);
        });

        it('should generate nonces with consistent length', function() {
            for(let attempt = 0; attempt < 10; attempt++) {
                const nonce = generateNonce();
                expect(nonce.length).toBe(32);
            }
        });

        it('should generate nonces with only hexadecimal characters', function() {
            for(let attempt = 0; attempt < 10; attempt++) {
                const nonce = generateNonce();
                expect(/^[0-9a-f]+$/.test(nonce)).toBe(true);
            }
        });

        it('should generate nonces with proper padding', function() {
            // Test that single digit hex values are padded with leading zero
            const nonce = generateNonce();

            // Split into pairs and check each is 2 characters
            for(let characterIndex = 0; characterIndex < nonce.length; characterIndex += 2) {
                const hexPair = nonce.slice(characterIndex, characterIndex + 2);
                expect(hexPair.length).toBe(2);
                expect(/^[0-9a-f]{2}$/.test(hexPair)).toBe(true);
            }
        });

        it('should have high entropy (statistical test)', function() {
            const nonces = [];
            const iterations = 100;

            // Generate multiple nonces
            for(let iteration = 0; iteration < iterations; iteration++) {
                nonces.push(generateNonce());
            }

            // Check that all nonces are unique
            const uniqueNonces = new Set(nonces);
            expect(uniqueNonces.size).toBe(iterations);

            // Check character distribution (should be roughly even for good entropy)
            const characterCounts: Record<string, number> = {};
            const allChars = nonces.join('');

            for(const character of allChars) {
                characterCounts[character] = (characterCounts[character] ?? 0) + 1;
            }

            // Should have all 16 hex characters represented
            const hexChars = '0123456789abcdef';
            for(const hexCharacter of hexChars) {
                expect(characterCounts[hexCharacter]).toBeGreaterThan(0);
            }
        });
    });
});
