// Dependencies - Nexus
import { arrayGetRandom, arrayRequireRandom } from '@nexus/source/collections/Array';
import {
    GeneralRandomCharacterSet,
    generateRandomIdentifier,
    generateRandomToken,
    LowercaseRandomCharacterSet,
} from '@nexus/source/security/random/Random';

describe('arrayGetRandom', function() {
    test('should return undefined for empty array', function() {
        const result = arrayGetRandom([]);
        expect(result).toBeUndefined();
    });

    test('should return the single element for single-element array', function() {
        const result = arrayGetRandom(['only']);
        expect(result).toBe('only');
    });

    test('should return an element from the array', function() {
        const array = [1, 2, 3, 4, 5];
        const result = arrayGetRandom(array);
        expect(array).toContain(result);
    });

    test('should work with different data types', function() {
        const stringArray = ['a', 'b', 'c'];
        const stringResult = arrayGetRandom(stringArray);
        expect(stringArray).toContain(stringResult);

        const numberArray = [10, 20, 30];
        const numberResult = arrayGetRandom(numberArray);
        expect(numberArray).toContain(numberResult);

        const objectArray = [{ id: 1 }, { id: 2 }];
        const objectResult = arrayGetRandom(objectArray);
        expect(objectArray).toContain(objectResult);
    });

    test('should work with readonly arrays', function() {
        const readonlyArray: readonly string[] = ['x', 'y', 'z'];
        const result = arrayGetRandom(readonlyArray);
        expect(readonlyArray).toContain(result);
    });

    test('should return different values over multiple calls (probabilistic)', function() {
        const array = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
        const results = new Set();

        for(let attempt = 0; attempt < 50; attempt++) {
            results.add(arrayGetRandom(array));
        }

        expect(results.size).toBeGreaterThan(1);
    });

    test('should handle array with duplicate values', function() {
        const array = [1, 1, 1, 2, 2];
        const result = arrayGetRandom(array);
        expect([1, 2]).toContain(result);
    });
});

describe('arrayRequireRandom', function() {
    test('should throw error for empty array', function() {
        expect(() => arrayRequireRandom([])).toThrow('Array cannot be empty when requiring a random element.');
    });

    test('should return the single element for single-element array', function() {
        const result = arrayRequireRandom(['only']);
        expect(result).toBe('only');
    });

    test('should return an element from the array', function() {
        const array = [1, 2, 3, 4, 5];
        const result = arrayRequireRandom(array);
        expect(array).toContain(result);
    });

    test('should work with different data types', function() {
        const stringArray = ['a', 'b', 'c'];
        const stringResult = arrayRequireRandom(stringArray);
        expect(stringArray).toContain(stringResult);

        const numberArray = [10, 20, 30];
        const numberResult = arrayRequireRandom(numberArray);
        expect(numberArray).toContain(numberResult);

        const objectArray = [{ id: 1 }, { id: 2 }];
        const objectResult = arrayRequireRandom(objectArray);
        expect(objectArray).toContain(objectResult);
    });

    test('should work with readonly arrays', function() {
        const readonlyArray: readonly string[] = ['x', 'y', 'z'];
        const result = arrayRequireRandom(readonlyArray);
        expect(readonlyArray).toContain(result);
    });

    test('should return different values over multiple calls (probabilistic)', function() {
        const array = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
        const results = new Set();

        for(let attempt = 0; attempt < 50; attempt++) {
            results.add(arrayRequireRandom(array));
        }

        expect(results.size).toBeGreaterThan(1);
    });

    test('should handle array with duplicate values', function() {
        const array = [1, 1, 1, 2, 2];
        const result = arrayRequireRandom(array);
        expect([1, 2]).toContain(result);
    });

    test('should never return undefined', function() {
        const array = [1, 2, 3];
        for(let attempt = 0; attempt < 10; attempt++) {
            const result = arrayRequireRandom(array);
            expect(result).toBeDefined();
        }
    });
});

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
        it('should generate a token of the specified length', function() {
            const token = generateRandomToken(10);
            expect(token).toHaveLength(10);
        });

        it('should generate a token with only characters from GENERAL_RANDOM_CHARSET', function() {
            const token = generateRandomToken(50);
            for(const character of token) {
                expect(GeneralRandomCharacterSet).toContain(character);
            }
        });

        it('should generate different tokens on multiple calls', function() {
            const token1 = generateRandomToken(20);
            const token2 = generateRandomToken(20);
            expect(token1).not.toBe(token2);
        });

        it('should handle zero length', function() {
            const token = generateRandomToken(0);
            expect(token).toBe('');
        });

        it('should handle length of 1', function() {
            const token = generateRandomToken(1);
            expect(token).toHaveLength(1);
            expect(GeneralRandomCharacterSet).toContain(token);
        });
    });

    describe('generateRandomIdentifier', function() {
        it('should generate an identifier of the specified length', function() {
            const identifier = generateRandomIdentifier(8);
            expect(identifier).toHaveLength(8);
        });

        it('should use GENERAL_RANDOM_CHARSET by default', function() {
            const identifier = generateRandomIdentifier(30);
            for(const character of identifier) {
                expect(GeneralRandomCharacterSet).toContain(character);
            }
        });

        it('should use customized charset when provided', function() {
            const customCharacterSet = 'ABC123';
            const identifier = generateRandomIdentifier(20, customCharacterSet);
            for(const character of identifier) {
                expect(customCharacterSet).toContain(character);
            }
        });

        it('should use LOWERCASE_RANDOM_CHARSET when provided', function() {
            const identifier = generateRandomIdentifier(15, LowercaseRandomCharacterSet);
            for(const character of identifier) {
                expect(LowercaseRandomCharacterSet).toContain(character);
            }
        });

        it('should generate different identifiers on multiple calls', function() {
            const id1 = generateRandomIdentifier(12);
            const id2 = generateRandomIdentifier(12);
            expect(id1).not.toBe(id2);
        });

        it('should handle zero length', function() {
            const identifier = generateRandomIdentifier(0);
            expect(identifier).toBe('');
        });

        it('should handle length of 1 with custom charset', function() {
            const customCharacterSet = 'X';
            const identifier = generateRandomIdentifier(1, customCharacterSet);
            expect(identifier).toBe('X');
        });

        it('should handle undefined customizedCharacterSet parameter', function() {
            const identifier = generateRandomIdentifier(10, undefined);
            expect(identifier).toHaveLength(10);
            for(const character of identifier) {
                expect(GeneralRandomCharacterSet).toContain(character);
            }
        });
    });

    describe('CSPRNG sourcing', function() {
        it('draws entropy from crypto.getRandomValues, not Math.random', function() {
            const cryptoSpy = jest.spyOn(crypto, 'getRandomValues');
            const mathSpy = jest.spyOn(Math, 'random');
            try {
                generateRandomToken(16);
                expect(cryptoSpy).toHaveBeenCalled();
                expect(mathSpy).not.toHaveBeenCalled();
            }
            finally {
                cryptoSpy.mockRestore();
                mathSpy.mockRestore();
            }
        });

        it('rejects a charset longer than a byte can index', function() {
            const tooLong = 'a'.repeat(257);
            expect(function() {
                generateRandomIdentifier(4, tooLong);
            }).toThrow(RangeError);
        });
    });
});
