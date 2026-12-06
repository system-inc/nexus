// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { objectToBuffer, stringifyObject } from '@nexus/source/security/cryptography/CryptographyObjectOperations';
import { Test } from '@nexus/source/testing/Test';

Test.group('CryptoObjectOperations', function() {
    Test.group('stringifyObject', function() {
        Test.case('canonicalizes a simple object with sorted keys', function() {
            const object = { name: 'test', age: 25, active: true };
            Assert.equal(stringifyObject(object), '{"active":true,"age":25,"name":"test"}');
        });

        Test.case('encodes null and undefined values distinctly', function() {
            Assert.equal(stringifyObject({ value: null }), '{"value":null}');
            Assert.equal(stringifyObject({ value: undefined }), '{"value":undefined}');
        });

        Test.case('handles the empty object', function() {
            Assert.equal(stringifyObject({}), '{}');
        });

        Test.case('canonicalizes nested objects', function() {
            const object = {
                user: { name: 'John', age: 30 },
                settings: { theme: 'dark', notifications: true },
            };
            Assert.equal(
                stringifyObject(object),
                '{"settings":{"notifications":true,"theme":"dark"},"user":{"age":30,"name":"John"}}',
            );
        });

        Test.case('encodes arrays structurally', function() {
            const object = { array: [1, 2, 3], boolean: false, number: 42 };
            Assert.equal(stringifyObject(object), '{"array":[1,2,3],"boolean":false,"number":42}');
        });

        Test.case('throws for non-object input', function() {
            Assert.throws(() => stringifyObject('not an object' as never), { message: /Invalid object/u });
            Assert.throws(() => stringifyObject(123 as never), { message: /Invalid object/u });
        });

        Test.case('returns "null" for null input', function() {
            Assert.equal(stringifyObject(null as never), 'null');
        });

        Test.case('is stable regardless of key insertion order', function() {
            Assert.equal(stringifyObject({ a: 1, b: 2, c: 3 }), stringifyObject({ c: 3, a: 1, b: 2 }));
        });

        // The reason this function exists: the canonical form must be
        // injective, since it is used as AES additional-authenticated-data.
        Test.group('collision resistance', function() {
            Test.case('distinguishes falsy values from each other', function() {
                const forms = [
                    stringifyObject({ a: 0 }),
                    stringifyObject({ a: false }),
                    stringifyObject({ a: '' }),
                    stringifyObject({ a: null }),
                    stringifyObject({ a: undefined }),
                ];
                Assert.count(new Set(forms), forms.length);
            });

            Test.case('does not let string content collide with structure', function() {
                Assert.notSame(stringifyObject({ a: 'x;b:y' }), stringifyObject({ a: 'x', b: 'y' }));
            });

            Test.case('distinguishes a number from its string form', function() {
                Assert.notSame(stringifyObject({ a: 1 }), stringifyObject({ a: '1' }));
            });
        });
    });

    Test.group('objectToBuffer', function() {
        Test.case('encodes an object as canonical UTF-8 bytes', function() {
            const buffer = objectToBuffer({ name: 'test', value: 42 });
            Assert.instanceOf(buffer, Uint8Array);
            Assert.equal(new TextDecoder().decode(buffer), '{"name":"test","value":42}');
        });

        Test.case('produces the same buffer for key-reordered objects', function() {
            Assert.equal(objectToBuffer({ a: 1, b: 2 }), objectToBuffer({ b: 2, a: 1 }));
        });

        Test.case('produces distinct buffers for colliding-shaped objects', function() {
            Assert.notEqual(objectToBuffer({ a: 0 }), objectToBuffer({ a: false }));
        });

        Test.case('throws for non-object input', function() {
            Assert.throws(() => objectToBuffer('string' as never), { message: /Invalid object/u });
        });

        Test.case('throws for null and undefined input', function() {
            Assert.throws(() => objectToBuffer(null as never), { message: /Invalid object/u });
            Assert.throws(() => objectToBuffer(undefined as never), { message: /Invalid object/u });
        });

        Test.case('handles the empty object', function() {
            Assert.equal(new TextDecoder().decode(objectToBuffer({})), '{}');
        });

        Test.case('handles unicode characters', function() {
            const content = new TextDecoder().decode(objectToBuffer({ chinese: '中文', emoji: '🚀🎉' }));
            Assert.contains(content, '中文');
            Assert.contains(content, '🚀🎉');
        });
    });
});
