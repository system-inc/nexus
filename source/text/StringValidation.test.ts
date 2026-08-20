// Dependencies - Nexus
import { containsWhitespace, isAlphanumericWithHyphens } from '@nexus/source/text/String';

describe('Validation', function() {
    describe('containsWhitespace', function() {
        test('should return true for strings containing whitespace', function() {
            expect(containsWhitespace('hello world')).toBe(true);
            expect(containsWhitespace('a b')).toBe(true);
            expect(containsWhitespace(' leading')).toBe(true);
            expect(containsWhitespace('trailing ')).toBe(true);
            expect(containsWhitespace('middle space')).toBe(true);
        });

        test('should return true for strings with tabs and newlines', function() {
            expect(containsWhitespace('hello\tworld')).toBe(true);
            expect(containsWhitespace('hello\nworld')).toBe(true);
            expect(containsWhitespace('hello\r\nworld')).toBe(true);
        });

        test('should return false for strings without whitespace', function() {
            expect(containsWhitespace('hello')).toBe(false);
            expect(containsWhitespace('helloworld')).toBe(false);
            expect(containsWhitespace('123456')).toBe(false);
            expect(containsWhitespace('')).toBe(false);
        });
    });

    describe('isAlphanumericWithHyphens', function() {
        test('should return true for valid alphanumeric strings with hyphens and dots', function() {
            expect(isAlphanumericWithHyphens('hello-world')).toBe(true);
            expect(isAlphanumericWithHyphens('test123')).toBe(true);
            expect(isAlphanumericWithHyphens('ABC-123-xyz')).toBe(true);
            expect(isAlphanumericWithHyphens('simple')).toBe(true);
            expect(isAlphanumericWithHyphens('123')).toBe(true);
            expect(isAlphanumericWithHyphens('hello.world')).toBe(true);
            expect(isAlphanumericWithHyphens('www.google.com')).toBe(true);
        });

        test('should return false for strings with invalid characters', function() {
            expect(isAlphanumericWithHyphens('hello world')).toBe(false);
            expect(isAlphanumericWithHyphens('hello_world')).toBe(false);
            expect(isAlphanumericWithHyphens('hello@world')).toBe(false);
            expect(isAlphanumericWithHyphens('')).toBe(false);
        });
    });
});
