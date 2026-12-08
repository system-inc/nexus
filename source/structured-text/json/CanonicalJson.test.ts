// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { encodeAuthenticatedObject, encodeCanonicalJson } from '@nexus/source/structured-text/json/CanonicalJson';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { Test } from '@nexus/source/testing/Test';

Test.group('encodeCanonicalJson', function() {
    Test.case('orders integer-looking keys as text at every depth, and preserves the array order', function() {
        const data = { '9': 2, '10': 1, a: [{ '2': 'two', '11': 'eleven' }, true] };
        Assert.equal(encodeCanonicalJson(data), '{"10":1,"9":2,"a":[{"11":"eleven","2":"two"},true]}');
        Assert.equal(
            encodeCanonicalJson(data, { keyOrder: 'ArrayIndicesFirst' }),
            '{"9":2,"10":1,"a":[{"2":"two","11":"eleven"},true]}',
        );
    });

    Test.case('uses JSON values for dates, undefined members and empty array slots', function() {
        const slots = new Array<undefined>(2);
        slots[1] = undefined;
        Assert.equal(
            encodeCanonicalJson({ date: new Date(0), omitted: undefined, slots }),
            '{"date":"1970-01-01T00:00:00.000Z","slots":[null,null]}',
        );
    });

    Test.case('includes an own __proto__ key, escapes names and passes each key to toJSON', function() {
        const object = {
            ['__proto__']: 'safe',
            '"': { toJSON: (key: string) => key },
            list: [{ toJSON: (key: string) => key }],
        };
        Assert.equal(encodeCanonicalJson(object), encodeJson({ '"': '"', ['__proto__']: 'safe', list: ['0'] }));
    });
});

Test.group('encodeAuthenticatedObject', function() {
    Test.case('canonicalizes a simple object with sorted keys', function() {
        const object = { name: 'test', age: 25, active: true };
        Assert.equal(encodeAuthenticatedObject(object), '{"active":true,"age":25,"name":"test"}');
    });

    Test.case('encodes null and undefined values distinctly', function() {
        Assert.equal(encodeAuthenticatedObject({ value: null }), '{"value":null}');
        Assert.equal(encodeAuthenticatedObject({ value: undefined }), '{"value":undefined}');
    });

    Test.case('handles the empty object', function() {
        Assert.equal(encodeAuthenticatedObject({}), '{}');
    });

    Test.case('canonicalizes nested objects', function() {
        const object = {
            user: { name: 'John', age: 30 },
            settings: { theme: 'dark', notifications: true },
        };
        Assert.equal(
            encodeAuthenticatedObject(object),
            '{"settings":{"notifications":true,"theme":"dark"},"user":{"age":30,"name":"John"}}',
        );
    });

    Test.case('encodes arrays structurally', function() {
        const object = { array: [1, 2, 3], boolean: false, number: 42 };
        Assert.equal(encodeAuthenticatedObject(object), '{"array":[1,2,3],"boolean":false,"number":42}');
    });

    Test.case('throws for non-object input', function() {
        Assert.throws(() => encodeAuthenticatedObject('not an object'), { message: /Invalid object/u });
        Assert.throws(() => encodeAuthenticatedObject(123), { message: /Invalid object/u });
    });

    Test.case('returns "null" for null input', function() {
        Assert.equal(encodeAuthenticatedObject(null), 'null');
    });

    Test.case('is stable regardless of key insertion order', function() {
        Assert.equal(encodeAuthenticatedObject({ a: 1, b: 2, c: 3 }), encodeAuthenticatedObject({ c: 3, a: 1, b: 2 }));
    });

    // These distinctions are authenticated bytes for existing ciphertext.
    Test.group('collision resistance', function() {
        Test.case('distinguishes falsy values from each other', function() {
            const forms = [
                encodeAuthenticatedObject({ a: 0 }),
                encodeAuthenticatedObject({ a: false }),
                encodeAuthenticatedObject({ a: '' }),
                encodeAuthenticatedObject({ a: null }),
                encodeAuthenticatedObject({ a: undefined }),
            ];
            Assert.count(new Set(forms), forms.length);
        });

        Test.case('does not let string content collide with structure', function() {
            Assert.notSame(encodeAuthenticatedObject({ a: 'x;b:y' }), encodeAuthenticatedObject({ a: 'x', b: 'y' }));
        });

        Test.case('distinguishes a number from its string form', function() {
            Assert.notSame(encodeAuthenticatedObject({ a: 1 }), encodeAuthenticatedObject({ a: '1' }));
        });
    });
});
