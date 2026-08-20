// Dependencies - Nexus
import {
    GeneralRandomCharacterSet,
    generateRandomIdentifier,
    generateRandomToken,
    LowercaseRandomCharacterSet,
} from '@nexus/source/security/random/Random';

describe('RandomGeneration', function() {
    describe('GENERAL_RANDOM_CHARSET', function() {
        it('should contain uppercase letters, lowercase letters, and numbers', function() {
            expect(GeneralRandomCharacterSet).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789');
            expect(GeneralRandomCharacterSet).toHaveLength(62);
        });
    });

    describe('LOWERCASE_RANDOM_CHARSET', function() {
        it('should contain only lowercase letters and numbers', function() {
            expect(LowercaseRandomCharacterSet).toBe('abcdefghijklmnopqrstuvwxyz0123456789');
            expect(LowercaseRandomCharacterSet).toHaveLength(36);
        });
    });

    describe('generateRandomToken', function() {
        it('should generate a token of the specified length', async function() {
            const token = await generateRandomToken(10);
            expect(token).toHaveLength(10);
        });

        it('should generate a token with only characters from GENERAL_RANDOM_CHARSET', async function() {
            const token = await generateRandomToken(50);
            for(const character of token) {
                expect(GeneralRandomCharacterSet).toContain(character);
            }
        });

        it('should generate different tokens on multiple calls', async function() {
            const token1 = await generateRandomToken(20);
            const token2 = await generateRandomToken(20);
            expect(token1).not.toBe(token2);
        });

        it('should handle zero length', async function() {
            const token = await generateRandomToken(0);
            expect(token).toBe('');
        });

        it('should handle length of 1', async function() {
            const token = await generateRandomToken(1);
            expect(token).toHaveLength(1);
            expect(GeneralRandomCharacterSet).toContain(token);
        });
    });

    describe('generateRandomIdentifier', function() {
        it('should generate an identifier of the specified length', async function() {
            const identifier = await generateRandomIdentifier(8);
            expect(identifier).toHaveLength(8);
        });

        it('should use GENERAL_RANDOM_CHARSET by default', async function() {
            const identifier = await generateRandomIdentifier(30);
            for(const character of identifier) {
                expect(GeneralRandomCharacterSet).toContain(character);
            }
        });

        it('should use customized charset when provided', async function() {
            const customCharacterSet = 'ABC123';
            const identifier = await generateRandomIdentifier(20, customCharacterSet);
            for(const character of identifier) {
                expect(customCharacterSet).toContain(character);
            }
        });

        it('should use LOWERCASE_RANDOM_CHARSET when provided', async function() {
            const identifier = await generateRandomIdentifier(15, LowercaseRandomCharacterSet);
            for(const character of identifier) {
                expect(LowercaseRandomCharacterSet).toContain(character);
            }
        });

        it('should generate different identifiers on multiple calls', async function() {
            const id1 = await generateRandomIdentifier(12);
            const id2 = await generateRandomIdentifier(12);
            expect(id1).not.toBe(id2);
        });

        it('should handle zero length', async function() {
            const identifier = await generateRandomIdentifier(0);
            expect(identifier).toBe('');
        });

        it('should handle length of 1 with custom charset', async function() {
            const customCharacterSet = 'X';
            const identifier = await generateRandomIdentifier(1, customCharacterSet);
            expect(identifier).toBe('X');
        });

        it('should handle undefined customizedCharacterSet parameter', async function() {
            const identifier = await generateRandomIdentifier(10, undefined);
            expect(identifier).toHaveLength(10);
            for(const character of identifier) {
                expect(GeneralRandomCharacterSet).toContain(character);
            }
        });
    });

    describe('CSPRNG sourcing', function() {
        it('draws entropy from crypto.getRandomValues, not Math.random', async function() {
            const cryptoSpy = jest.spyOn(crypto, 'getRandomValues');
            const mathSpy = jest.spyOn(Math, 'random');
            try {
                await generateRandomToken(16);
                expect(cryptoSpy).toHaveBeenCalled();
                expect(mathSpy).not.toHaveBeenCalled();
            }
            finally {
                cryptoSpy.mockRestore();
                mathSpy.mockRestore();
            }
        });

        it('rejects a charset longer than a byte can index', async function() {
            const tooLong = 'a'.repeat(257);
            await expect(generateRandomIdentifier(4, tooLong)).rejects.toThrow(RangeError);
        });
    });
});
