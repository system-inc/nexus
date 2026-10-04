// Dependencies - Node
import * as NodeUtil from 'node:util';

// Dependencies - Nexus
import { Secret } from '@nexus/source/security/secrets/Secret';

describe('Secret', function() {
    describe('reveal', function() {
        test('round-trips the wrapped value', function() {
            const secret = new Secret('hunter2');
            expect(secret.reveal()).toBe('hunter2');
        });

        test('works with non-string payloads', function() {
            const payload = { apiKey: 'abc', region: 'us-east' };
            const secret = new Secret(payload);
            expect(secret.reveal()).toBe(payload);
        });
    });

    describe('redaction', function() {
        test('JSON.stringify renders [redacted]', function() {
            const secret = new Secret('hunter2');
            expect(JSON.stringify(secret)).toBe('"[redacted]"');
        });

        test('JSON.stringify of a containing object redacts the field', function() {
            const secret = new Secret('hunter2');
            const wrapper = { name: 'svc', secret };
            expect(JSON.stringify(wrapper)).toBe('{"name":"svc","secret":"[redacted]"}');
        });

        test('template literal renders [redacted]', function() {
            const secret = new Secret('hunter2');
            // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- interpolating a Secret is what this test proves redacts
            expect(`value=${secret}`).toBe('value=[redacted]');
        });

        test('String() renders [redacted]', function() {
            const secret = new Secret('hunter2');
            expect(String(secret)).toBe('[redacted]');
        });

        test('util.inspect renders Secret([redacted])', function() {
            const secret = new Secret('hunter2');
            expect(NodeUtil.inspect(secret)).toBe('Secret([redacted])');
        });

        test('inspect of a containing object does not leak the value', function() {
            const secret = new Secret('hunter2');
            const wrapper = { name: 'svc', secret };
            const out = NodeUtil.inspect(wrapper);
            expect(out).not.toContain('hunter2');
            expect(out).toContain('Secret([redacted])');
        });
    });

    describe('enumeration', function() {
        test('Object.keys does not reveal the value', function() {
            const secret = new Secret('hunter2');
            expect(Object.keys(secret)).toEqual([]);
        });

        test('Object.entries does not reveal the value', function() {
            const secret = new Secret('hunter2');
            expect(Object.entries(secret)).toEqual([]);
        });

        test('spread copies nothing enumerable', function() {
            const secret = new Secret('hunter2');
            // eslint-disable-next-line @typescript-eslint/no-misused-spread -- spreading the instance is what this test asserts copies nothing
            const spread = { ...secret };
            expect(Object.keys(spread)).toEqual([]);
            expect(JSON.stringify(spread)).toBe('{}');
        });
    });

    describe('map', function() {
        test('produces a new Secret holding the transformed value', function() {
            const secret = new Secret('hunter2');
            const upper = secret.map((revealedValue) => revealedValue.toUpperCase());
            expect(upper).toBeInstanceOf(Secret);
            expect(upper.reveal()).toBe('HUNTER2');
        });

        test('map result also redacts on serialization', function() {
            const secret = new Secret('hunter2').map((revealedValue) => revealedValue.length);
            expect(JSON.stringify(secret)).toBe('"[redacted]"');
            expect(secret.reveal()).toBe(7);
        });

        test('map does not mutate the original', function() {
            const secret = new Secret('hunter2');
            secret.map((revealedValue) => revealedValue.toUpperCase());
            expect(secret.reveal()).toBe('hunter2');
        });
    });
});
