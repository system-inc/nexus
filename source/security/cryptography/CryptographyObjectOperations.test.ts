// Dependencies - Nexus
import { objectToBuffer, stringifyObject } from '@nexus/source/security/cryptography/CryptographyObjectOperations';

describe('CryptoObjectOperations', function() {
    describe('stringifyObject', function() {
        it('canonicalizes a simple object with sorted keys', function() {
            const object = { name: 'test', age: 25, active: true };
            expect(stringifyObject(object)).toBe('{"active":true,"age":25,"name":"test"}');
        });

        it('encodes null and undefined values distinctly', function() {
            expect(stringifyObject({ value: null })).toBe('{"value":null}');
            expect(stringifyObject({ value: undefined })).toBe('{"value":undefined}');
        });

        it('handles the empty object', function() {
            expect(stringifyObject({})).toBe('{}');
        });

        it('canonicalizes nested objects', function() {
            const object = {
                user: { name: 'John', age: 30 },
                settings: { theme: 'dark', notifications: true },
            };
            expect(stringifyObject(object)).toBe(
                '{"settings":{"notifications":true,"theme":"dark"},' + '"user":{"age":30,"name":"John"}}',
            );
        });

        it('encodes arrays structurally', function() {
            const object = { array: [1, 2, 3], boolean: false, number: 42 };
            expect(stringifyObject(object)).toBe('{"array":[1,2,3],"boolean":false,"number":42}');
        });

        it('throws for non-object input', function() {
            expect(() => stringifyObject('not an object' as never)).toThrow('Invalid object');
            expect(() => stringifyObject(123 as never)).toThrow('Invalid object');
        });

        it('returns "null" for null input', function() {
            expect(stringifyObject(null as never)).toBe('null');
        });

        it('is stable regardless of key insertion order', function() {
            expect(stringifyObject({ a: 1, b: 2, c: 3 })).toBe(stringifyObject({ c: 3, a: 1, b: 2 }));
        });

        // The reason this function exists: the canonical form must be
        // injective, since it is used as AES additional-authenticated-data.
        describe('collision resistance', function() {
            it('distinguishes falsy values from each other', function() {
                const forms = [
                    stringifyObject({ a: 0 }),
                    stringifyObject({ a: false }),
                    stringifyObject({ a: '' }),
                    stringifyObject({ a: null }),
                    stringifyObject({ a: undefined }),
                ];
                expect(new Set(forms).size).toBe(forms.length);
            });

            it('does not let string content collide with structure', function() {
                expect(stringifyObject({ a: 'x;b:y' })).not.toBe(stringifyObject({ a: 'x', b: 'y' }));
            });

            it('distinguishes a number from its string form', function() {
                expect(stringifyObject({ a: 1 })).not.toBe(stringifyObject({ a: '1' }));
            });
        });
    });

    describe('objectToBuffer', function() {
        it('encodes an object as canonical UTF-8 bytes', function() {
            const buffer = objectToBuffer({ name: 'test', value: 42 });
            expect(buffer).toBeInstanceOf(Uint8Array);
            expect(new TextDecoder().decode(buffer)).toBe('{"name":"test","value":42}');
        });

        it('produces the same buffer for key-reordered objects', function() {
            expect(objectToBuffer({ a: 1, b: 2 })).toEqual(objectToBuffer({ b: 2, a: 1 }));
        });

        it('produces distinct buffers for colliding-shaped objects', function() {
            expect(objectToBuffer({ a: 0 })).not.toEqual(objectToBuffer({ a: false }));
        });

        it('throws for non-object input', function() {
            expect(() => objectToBuffer('string' as never)).toThrow('Invalid object');
        });

        it('throws for null and undefined input', function() {
            expect(() => objectToBuffer(null as never)).toThrow('Invalid object');
            expect(() => objectToBuffer(undefined as never)).toThrow('Invalid object');
        });

        it('handles the empty object', function() {
            expect(new TextDecoder().decode(objectToBuffer({}))).toBe('{}');
        });

        it('handles unicode characters', function() {
            const content = new TextDecoder().decode(objectToBuffer({ chinese: '中文', emoji: '🚀🎉' }));
            expect(content).toContain('中文');
            expect(content).toContain('🚀🎉');
        });
    });
});
