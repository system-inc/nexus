// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { generateOAuth1aHeader } from '@nexus/source/protocols/OAuth1a';
import { Hmac } from '@nexus/source/security/cryptography/authentication/Hmac';
import { Secret } from '@nexus/source/security/secrets/Secret';
import { Test } from '@nexus/source/testing/Test';

// The parameters of an `Authorization` header, by name, their values still percent-encoded.
function headerParameters(header: string): Map<string, string> {
    Assert.startsWith(header, 'OAuth ');
    const parameters = new Map<string, string>();
    for(const pair of header.slice('OAuth '.length).split(',')) {
        const match = Assert.exists(/^([^=]+)="([^"]*)"$/u.exec(pair), `'${pair}' is a name="value" pair`);
        parameters.set(match[1] ?? '', match[2] ?? '');
    }
    return parameters;
}

Test.group('OAuth1a', function() {
    Test.group('generateOAuth1aHeader', function() {
        // RFC 5849's example (section 1.2, after the OAuth 1.0a specification's Appendix A): a photo fetched with its token.
        Test.case(
            'signs the specification example, whose query is signed and left out of the URL',
            { manualClock: true },
            async function(testContext) {
                testContext.clock.startAt(1191242096000);

                const header = await generateOAuth1aHeader({
                    method: 'GET',
                    url: 'http://photos.example.net/photos?file=vacation.jpg&size=original',
                    consumerKey: 'dpf43f3p2l4k3l03',
                    consumerSecret: new Secret('kd94hf93k423kf44'),
                    token: 'nnch734d00sl2jdk',
                    tokenSecret: new Secret('pfkkdhi9sl3r4s00'),
                    nonce: 'kllo9940pd9333jh',
                });

                Assert.equal(
                    header,
                    'OAuth ' +
                        'oauth_consumer_key="dpf43f3p2l4k3l03",' +
                        'oauth_nonce="kllo9940pd9333jh",' +
                        'oauth_signature="tR3%2BTy81lMeYAr%2FFid0kMTYa%2FWM%3D",' +
                        'oauth_signature_method="HMAC-SHA1",' +
                        'oauth_timestamp="1191242096",' +
                        'oauth_token="nnch734d00sl2jdk",' +
                        'oauth_version="1.0"',
                );
            },
        );

        /*
         * Twitter's documented example, its query and its form body signed together. The status holds `!`, a space and
         * `+`, which only RFC 3986's encoding writes as a provider does: `!` must be %21, which encodeURIComponent leaves
         * alone. The expected signature is HMAC-SHA1 of the correctly encoded base string under the example's key,
         * cross-checked against Node's crypto.
         */
        Test.case(
            'signs a form body and a query together, encoding as RFC 3986 does',
            { manualClock: true },
            async function(testContext) {
                testContext.clock.startAt(1318622958000);

                const header = await generateOAuth1aHeader({
                    method: 'post',
                    url: 'https://api.twitter.com/1.1/statuses/update.json?include_entities=true',
                    consumerKey: 'xvz1evFS4wEEPTGEFPHBog',
                    consumerSecret: new Secret('kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Y7uy'),
                    token: '370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb',
                    tokenSecret: new Secret('LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE'),
                    bodyParameters: { status: 'Hello Ladies + Gentlemen, a signed OAuth request!' },
                    nonce: 'kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg',
                });

                Assert.equal(headerParameters(header).get('oauth_signature'), '1H%2B0Q2yAyxS1Bg9KjquP%2FSQAbNM%3D');
            },
        );

        // Asking for a temporary token: no token yet, so the signing key ends in an empty token secret.
        Test.case(
            'signs with the consumer alone, its key ending in `&`, and sends the protocol parameters',
            { manualClock: true },
            async function(testContext) {
                testContext.clock.startAt(1700000000000);

                const header = await generateOAuth1aHeader({
                    method: 'POST',
                    url: 'https://api.example.com/oauth/request_token',
                    consumerKey: 'consumer',
                    consumerSecret: new Secret('consumer secret'),
                    protocolParameters: { oauth_callback: 'https://example.com/callback?step=1' },
                    nonce: 'nonce',
                });

                const parameters = headerParameters(header);
                Assert.false(parameters.has('oauth_token'));
                Assert.equal(parameters.get('oauth_callback'), 'https%3A%2F%2Fexample.com%2Fcallback%3Fstep%3D1');
                const baseText =
                    'POST&https%3A%2F%2Fapi.example.com%2Foauth%2Frequest_token&' +
                    'oauth_callback%3Dhttps%253A%252F%252Fexample.com%252Fcallback%253Fstep%253D1%26' +
                    'oauth_consumer_key%3Dconsumer%26oauth_nonce%3Dnonce%26oauth_signature_method%3DHMAC-SHA1%26' +
                    'oauth_timestamp%3D1700000000%26oauth_version%3D1.0';
                const signature = Hmac.sign('consumer%20secret&', baseText, { algorithm: 'Sha1', encoding: 'Base64' });
                Assert.equal(parameters.get('oauth_signature'), encodeURIComponent(signature));
            },
        );

        // RFC 5849 section 3.4.1.3.2: a name sent twice, here in the query and the body, sorts by its values.
        Test.case(
            'sorts a name sent twice by its values, and leaves a default port out of the signed URL',
            { manualClock: true },
            async function(testContext) {
                testContext.clock.startAt(1700000000000);

                const header = await generateOAuth1aHeader({
                    method: 'POST',
                    url: 'HTTPS://API.Example.com:443/items?name=b#section',
                    consumerKey: 'consumer',
                    consumerSecret: new Secret('consumer'),
                    token: 'token',
                    tokenSecret: new Secret('token'),
                    bodyParameters: { name: 'a' },
                    nonce: 'nonce',
                });

                const baseText =
                    'POST&https%3A%2F%2Fapi.example.com%2Fitems&' +
                    'name%3Da%26name%3Db%26oauth_consumer_key%3Dconsumer%26oauth_nonce%3Dnonce%26' +
                    'oauth_signature_method%3DHMAC-SHA1%26oauth_timestamp%3D1700000000%26oauth_token%3Dtoken%26' +
                    'oauth_version%3D1.0';
                const signature = Hmac.sign('consumer&token', baseText, { algorithm: 'Sha1', encoding: 'Base64' });
                Assert.equal(headerParameters(header).get('oauth_signature'), encodeURIComponent(signature));
            },
        );

        Test.case("keeps the parameters every request carries over a caller's protocol parameters", async function() {
            const header = await generateOAuth1aHeader({
                method: 'GET',
                url: 'https://api.example.com/items',
                consumerKey: 'consumer',
                consumerSecret: new Secret('consumer'),
                protocolParameters: { oauth_consumer_key: 'someone else', oauth_version: '2.0' },
            });

            const parameters = headerParameters(header);
            Assert.equal(parameters.get('oauth_consumer_key'), 'consumer');
            Assert.equal(parameters.get('oauth_version'), '1.0');
        });

        Test.case('draws a fresh nonce for each request when none is given', async function() {
            const options = {
                method: 'GET',
                url: 'https://api.example.com/items',
                consumerKey: 'consumer',
                consumerSecret: new Secret('consumer'),
            };

            const first = headerParameters(await generateOAuth1aHeader(options)).get('oauth_nonce');
            const second = headerParameters(await generateOAuth1aHeader(options)).get('oauth_nonce');

            Assert.matches(first ?? '', /^[0-9a-f]{32}$/u);
            Assert.notEqual(first, second);
        });
    });
});
