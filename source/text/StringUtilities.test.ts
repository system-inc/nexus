// Dependencies - Nexus
import { joinStrings, hashString } from '@nexus/source/text/String';

describe('Utilities', function() {
    describe('hashString', function() {
        test('should generate consistent hash for same input', function() {
            const input = 'test string';
            const hash1 = hashString(input);
            const hash2 = hashString(input);
            expect(hash1).toBe(hash2);
        });

        test('should generate different hashes for different inputs', function() {
            const hash1 = hashString('hello');
            const hash2 = hashString('world');
            expect(hash1).not.toBe(hash2);
        });

        test('should return 0 for empty string', function() {
            expect(hashString('')).toBe(0);
        });

        test('should generate numeric hash', function() {
            const hash = hashString('test');
            expect(typeof hash).toBe('number');
        });
    });

    describe('joinStrings', function() {
        test('should concatenate strings with default joiner', function() {
            expect(joinStrings(['hello', 'world'])).toBe('hello, world');
            expect(joinStrings(['a', 'b', 'c'])).toBe('a, b, c');
        });

        test('should concatenate strings with custom joiner', function() {
            expect(joinStrings(['hello', 'world'], ' - ')).toBe('hello - world');
            expect(joinStrings(['a', 'b', 'c'], '|')).toBe('a|b|c');
        });

        test('should handle empty or undefined arrays', function() {
            expect(joinStrings([])).toBe('');
            expect(joinStrings(undefined)).toBe('');
        });

        test('should handle single element array', function() {
            expect(joinStrings(['single'])).toBe('single');
        });

        test('should work with readonly arrays', function() {
            const readonlyArray: ReadonlyArray<string> = ['readonly', 'array'];
            expect(joinStrings(readonlyArray)).toBe('readonly, array');
        });
    });
});
