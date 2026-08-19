import {
    camelCaseToKebabCase,
    lowercaseFirstCharacter,
    titleCase,
    toScreamingSnakeCase,
    uppercaseFirstCharacter,
} from '@nexus/source/text/String';

describe('CaseConversion', function () {
    describe('lowercaseFirstCharacter', function () {
        test('should lowercase the first letter of a string', function () {
            expect(lowercaseFirstCharacter('Hello')).toBe('hello');
            expect(lowercaseFirstCharacter('WORLD')).toBe('wORLD');
            expect(lowercaseFirstCharacter('JavaScript')).toBe('javaScript');
        });

        test('should handle empty string', function () {
            expect(lowercaseFirstCharacter('')).toBe('');
        });

        test('should handle single character strings', function () {
            expect(lowercaseFirstCharacter('A')).toBe('a');
            expect(lowercaseFirstCharacter('z')).toBe('z');
        });

        test('should handle strings with numbers and special characters', function () {
            expect(lowercaseFirstCharacter('123abc')).toBe('123abc');
            expect(lowercaseFirstCharacter('!Hello')).toBe('!Hello');
        });
    });

    describe('uppercaseFirstCharacter', function () {
        test('should uppercase the first letter and leave the rest alone', function () {
            expect(uppercaseFirstCharacter('hello')).toBe('Hello');
            expect(uppercaseFirstCharacter('hello world')).toBe('Hello world');
        });

        test('should preserve capitals inside the string', function () {
            /*
             * The property the email template lookup depends on. A contact list identifier is a
             * camelCase slug and the template registry is keyed in PascalCase, so `earlyAccess` has
             * to arrive as `EarlyAccess`. A helper that lowercased the tail would produce
             * `Earlyaccess`, and `templates[...]` returns undefined rather than throwing, so the
             * confirmation email would simply stop sending with nothing to read in a log.
             */
            expect(uppercaseFirstCharacter('earlyAccess')).toBe('EarlyAccess');
            expect(uppercaseFirstCharacter('research')).toBe('Research');
            expect(uppercaseFirstCharacter('CodieSanchez2025')).toBe('CodieSanchez2025');
        });

        test('should handle empty and single-character input', function () {
            expect(uppercaseFirstCharacter('')).toBe('');
            expect(uppercaseFirstCharacter('a')).toBe('A');
            expect(uppercaseFirstCharacter('A')).toBe('A');
        });
    });

    describe('titleCase', function () {
        test('should lowercase small words and uppercase known acronyms', function () {
            expect(titleCase('state of the art')).toBe('State of the Art');
            expect(titleCase('user id')).toBe('User ID');
            expect(titleCase('api url')).toBe('API URL');
        });

        test('should render a dash as a visible separator', function () {
            // The display shape: `hygge-customers` reads as a list name rather than a slug.
            expect(titleCase('hygge-customers')).toBe('Hygge - Customers');
        });

        test('should normalize casing rather than preserve it', function () {
            /*
             * The reason this is the display helper and not the identifier helper: it lowercases
             * the tail of every word, so an internal capital does not survive.
             */
            expect(titleCase('earlyAccess')).toBe('Earlyaccess');
            expect(titleCase('UPPERCASE STRING')).toBe('Uppercase String');
        });

        test('should handle empty input', function () {
            expect(titleCase('')).toBe('');
        });
    });

    describe('camelCaseToKebabCase', function () {
        test('should convert camelCase to kebab-case', function () {
            expect(camelCaseToKebabCase('camelCase')).toBe('camel-case');
            expect(camelCaseToKebabCase('thisIsALongName')).toBe('this-is-a-long-name');
            expect(camelCaseToKebabCase('HTMLElement')).toBe('h-t-m-l-element');
        });

        test('should handle single words', function () {
            expect(camelCaseToKebabCase('hello')).toBe('hello');
            expect(camelCaseToKebabCase('HELLO')).toBe('h-e-l-l-o');
        });

        test('should handle empty string', function () {
            expect(camelCaseToKebabCase('')).toBe('');
        });

        test('should handle strings starting with uppercase', function () {
            expect(camelCaseToKebabCase('CamelCase')).toBe('camel-case');
        });
    });

    describe('toScreamingSnakeCase', function () {
        test('should convert camelCase to CAPS_AND_UNDERSCORES', function () {
            expect(toScreamingSnakeCase('camelCase')).toBe('CAMEL_CASE');
            expect(toScreamingSnakeCase('thisIsALongName')).toBe('THIS_IS_ALONG_NAME');
        });

        test('should convert space-separated strings', function () {
            expect(toScreamingSnakeCase('hello world')).toBe('HELLO_WORLD');
            expect(toScreamingSnakeCase('the quick brown fox')).toBe('THE_QUICK_BROWN_FOX');
        });

        test('should convert hyphen-separated strings', function () {
            expect(toScreamingSnakeCase('hello-world')).toBe('HELLO_WORLD');
            expect(toScreamingSnakeCase('kebab-case-string')).toBe('KEBAB_CASE_STRING');
        });

        test('should handle mixed formats', function () {
            expect(toScreamingSnakeCase('camelCase with spaces')).toBe('CAMEL_CASE_WITH_SPACES');
            expect(toScreamingSnakeCase('mixedFormat-withHyphens andSpaces')).toBe(
                'MIXED_FORMAT_WITH_HYPHENS_AND_SPACES',
            );
        });

        test('should handle empty string', function () {
            expect(toScreamingSnakeCase('')).toBe('');
        });

        test('should handle single words', function () {
            expect(toScreamingSnakeCase('hello')).toBe('HELLO');
        });
    });
});
