// Dependencies - Node
import * as NodeUtil from 'node:util';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Secret } from '@nexus/source/security/secrets/Secret';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { Test } from '@nexus/source/testing/Test';

Test.group('Secret', function() {
    Test.group('reveal', function() {
        Test.case('round-trips the wrapped value', function() {
            const secret = new Secret('hunter2');
            Assert.equal(secret.reveal(), 'hunter2');
        });

        Test.case('works with non-string payloads', function() {
            const payload = { apiKey: 'abc', region: 'us-east' };
            const secret = new Secret(payload);
            Assert.same(secret.reveal(), payload);
        });
    });

    Test.group('redaction', function() {
        Test.case('encodeJson renders [redacted]', function() {
            const secret = new Secret('hunter2');
            Assert.equal(encodeJson(secret), '"[redacted]"');
        });

        Test.case('encodeJson of a containing object redacts the field', function() {
            const secret = new Secret('hunter2');
            const wrapper = { name: 'svc', secret };
            Assert.equal(encodeJson(wrapper), '{"name":"svc","secret":"[redacted]"}');
        });

        Test.case('template literal renders [redacted]', function() {
            const secret = new Secret('hunter2');
            // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- interpolating a Secret is what this test proves redacts
            Assert.equal(`value=${secret}`, 'value=[redacted]');
        });

        Test.case('String() renders [redacted]', function() {
            const secret = new Secret('hunter2');
            Assert.equal(String(secret), '[redacted]');
        });

        Test.case('util.inspect renders Secret([redacted])', function() {
            const secret = new Secret('hunter2');
            Assert.equal(NodeUtil.inspect(secret), 'Secret([redacted])');
        });

        Test.case('inspect of a containing object does not leak the value', function() {
            const secret = new Secret('hunter2');
            const wrapper = { name: 'svc', secret };
            const out = NodeUtil.inspect(wrapper);
            Assert.doesNotContain(out, 'hunter2');
            Assert.contains(out, 'Secret([redacted])');
        });
    });

    Test.group('enumeration', function() {
        Test.case('Object.keys does not reveal the value', function() {
            const secret = new Secret('hunter2');
            Assert.equal(Object.keys(secret), []);
        });

        Test.case('Object.entries does not reveal the value', function() {
            const secret = new Secret('hunter2');
            Assert.equal(Object.entries(secret), []);
        });

        Test.case('spread copies nothing enumerable', function() {
            const secret = new Secret('hunter2');
            // eslint-disable-next-line @typescript-eslint/no-misused-spread -- spreading the instance is what this test asserts copies nothing
            const spread = { ...secret };
            Assert.equal(Object.keys(spread), []);
            Assert.equal(encodeJson(spread), '{}');
        });
    });

    Test.group('map', function() {
        Test.case('produces a new Secret holding the transformed value', function() {
            const secret = new Secret('hunter2');
            const upper = secret.map((revealedValue) => revealedValue.toUpperCase());
            Assert.instanceOf(upper, Secret);
            Assert.equal(upper.reveal(), 'HUNTER2');
        });

        Test.case('map result also redacts on serialization', function() {
            const secret = new Secret('hunter2').map((revealedValue) => revealedValue.length);
            Assert.equal(encodeJson(secret), '"[redacted]"');
            Assert.equal(secret.reveal(), 7);
        });

        Test.case('map does not mutate the original', function() {
            const secret = new Secret('hunter2');
            secret.map((revealedValue) => revealedValue.toUpperCase());
            Assert.equal(secret.reveal(), 'hunter2');
        });
    });
});
