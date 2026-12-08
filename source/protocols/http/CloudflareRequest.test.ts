// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { Assert } from '@nexus/source/errors/Assert';
import { prepareCloudflareRequest } from '@nexus/source/protocols/http/CloudflareRequest';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import type { TestContext } from '@nexus/source/testing/Test';
import { Test } from '@nexus/source/testing/Test';

// A warning writer that keeps each warning it is given, for prepareCloudflareRequest to write to instead of the console.
function warningWriter(testContext: TestContext) {
    return testContext.fake<[string], void>(noOperation);
}

Test.group('CloudflareRequest', function() {
    Test.group('prepareCloudflareRequest', function() {
        Test.case('removes cache property and warn by default', function(testContext) {
            const writeWarning = warningWriter(testContext);
            const request: RequestInit = {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' },
                cache: 'no-cache',
                body: encodeJson({ test: 'data' }),
            };

            const result = prepareCloudflareRequest(request, undefined, writeWarning);

            Assert.false(Reflect.has(result, 'cache'));
            Assert.equal(result.method, 'GET');
            Assert.instanceOf(result.headers, Headers);
            Assert.instanceOf(
                result.headers,
                Headers,
                'prepareCloudflareRequest wraps given headers in a Headers instance.',
            );
            Assert.equal(result.headers.get('Content-Type'), 'application/json');
            Assert.equal(result.body, encodeJson({ test: 'data' }));
            Assert.equal(writeWarning.calls, [
                ['Unsupported `cache` fetch option used in Cloudflare Workers; removed.'],
            ]);
        });

        Test.case('removes credentials property and warn by default', function(testContext) {
            const writeWarning = warningWriter(testContext);
            const request: RequestInit = {
                method: 'POST',
                credentials: 'include',
                body: 'test data',
            };

            const result = prepareCloudflareRequest(request, undefined, writeWarning);

            Assert.false(Reflect.has(result, 'credentials'));
            Assert.equal(result.method, 'POST');
            Assert.equal(result.body, 'test data');
            Assert.equal(writeWarning.calls, [
                ['Unsupported `credentials` fetch option used in Cloudflare Workers; removed.'],
            ]);
        });

        Test.case('removes mode property and warn by default', function(testContext) {
            const writeWarning = warningWriter(testContext);
            const request: RequestInit = {
                method: 'PUT',
                mode: 'cors',
                headers: { Authorization: 'Bearer token' },
            };

            const result = prepareCloudflareRequest(request, undefined, writeWarning);

            Assert.false(Reflect.has(result, 'mode'));
            Assert.equal(result.method, 'PUT');
            Assert.instanceOf(result.headers, Headers);
            Assert.instanceOf(
                result.headers,
                Headers,
                'prepareCloudflareRequest wraps given headers in a Headers instance.',
            );
            Assert.equal(result.headers.get('Authorization'), 'Bearer token');
            Assert.equal(writeWarning.calls, [
                ['Unsupported `mode` fetch option used in Cloudflare Workers; removed.'],
            ]);
        });

        Test.case('removes all unsupported properties and warn for each', function(testContext) {
            const writeWarning = warningWriter(testContext);
            const request: RequestInit = {
                method: 'DELETE',
                cache: 'default',
                credentials: 'same-origin',
                mode: 'no-cors',
                headers: { 'X-Custom': 'header' },
            };

            const result = prepareCloudflareRequest(request, undefined, writeWarning);

            Assert.false(Reflect.has(result, 'cache'));
            Assert.false(Reflect.has(result, 'credentials'));
            Assert.false(Reflect.has(result, 'mode'));
            Assert.equal(result.method, 'DELETE');
            Assert.instanceOf(result.headers, Headers);
            Assert.instanceOf(
                result.headers,
                Headers,
                'prepareCloudflareRequest wraps given headers in a Headers instance.',
            );
            Assert.equal(result.headers.get('X-Custom'), 'header');

            Assert.equal(writeWarning.calls, [
                ['Unsupported `cache` fetch option used in Cloudflare Workers; removed.'],
                ['Unsupported `credentials` fetch option used in Cloudflare Workers; removed.'],
                ['Unsupported `mode` fetch option used in Cloudflare Workers; removed.'],
            ]);
        });

        Test.case("doesn't warn when warn parameter is false", function(testContext) {
            const writeWarning = warningWriter(testContext);
            const request: RequestInit = {
                method: 'GET',
                cache: 'no-cache',
                credentials: 'include',
                mode: 'cors',
            };

            const result = prepareCloudflareRequest(request, false, writeWarning);

            Assert.false(Reflect.has(result, 'cache'));
            Assert.false(Reflect.has(result, 'credentials'));
            Assert.false(Reflect.has(result, 'mode'));
            Assert.equal(result.method, 'GET');
            Assert.count(writeWarning.calls, 0);
        });

        Test.case('returns request unchanged when no unsupported properties exist', function(testContext) {
            const writeWarning = warningWriter(testContext);
            const request: RequestInit = {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: encodeJson({ update: 'data' }),
            };

            const result = prepareCloudflareRequest(request, undefined, writeWarning);

            // Function always creates new object with Headers instance
            Assert.equal(result.method, 'PATCH');
            Assert.equal(result.body, encodeJson({ update: 'data' }));
            Assert.instanceOf(result.headers, Headers);
            Assert.instanceOf(
                result.headers,
                Headers,
                'prepareCloudflareRequest wraps given headers in a Headers instance.',
            );
            Assert.equal(result.headers.get('Content-Type'), 'application/json');
            Assert.count(writeWarning.calls, 0);
        });

        Test.case('handles empty request object', function(testContext) {
            const writeWarning = warningWriter(testContext);
            const request: RequestInit = {};

            const result = prepareCloudflareRequest(request, undefined, writeWarning);

            // Function always creates object with all supported fields (even undefined)
            Assert.missing(result.method);
            Assert.equal(result.body, undefined);
            Assert.missing(result.headers);
            Assert.count(writeWarning.calls, 0);
        });

        Test.case('handles request with only supported properties', function(testContext) {
            const writeWarning = warningWriter(testContext);
            const request: RequestInit = {
                method: 'GET',
                headers: {
                    Accept: 'application/json',
                    'User-Agent': 'test-agent',
                },
                body: null,
                signal: new AbortController().signal,
            };

            const result = prepareCloudflareRequest(request, undefined, writeWarning);

            Assert.equal(result.method, 'GET');
            Assert.instanceOf(result.headers, Headers);
            Assert.instanceOf(
                result.headers,
                Headers,
                'prepareCloudflareRequest wraps given headers in a Headers instance.',
            );
            Assert.equal(result.headers.get('Accept'), 'application/json');
            Assert.equal(result.headers.get('User-Agent'), 'test-agent');
            Assert.equal(result.body, null);
            Assert.notEqual(result.signal, undefined);
            Assert.count(writeWarning.calls, 0);
        });

        Test.case("doesn't modify original request object", function(testContext) {
            const writeWarning = warningWriter(testContext);
            const request: RequestInit = {
                method: 'POST',
                cache: 'force-cache',
                body: 'test',
            };

            const result = prepareCloudflareRequest(request, undefined, writeWarning);

            // Verify the original request object was not modified
            Assert.true(Reflect.has(request, 'cache'));
            Assert.equal(request.cache, 'force-cache');
            Assert.equal(request.method, 'POST');
            Assert.equal(request.body, 'test');

            // Result should not have cache
            Assert.false(Reflect.has(result, 'cache'));
        });

        Test.case("doesn't warn for properties with undefined values", function(testContext) {
            const writeWarning = warningWriter(testContext);
            const request: RequestInit = {
                method: 'GET',
                cache: undefined,
                credentials: undefined,
                mode: undefined,
            };

            const result = prepareCloudflareRequest(request, undefined, writeWarning);

            // Undefined properties don't trigger warnings (only truthy values)
            Assert.false(Reflect.has(result, 'cache'));
            Assert.false(Reflect.has(result, 'credentials'));
            Assert.false(Reflect.has(result, 'mode'));
            Assert.equal(result.method, 'GET');
            Assert.count(writeWarning.calls, 0);
        });

        Test.case('carries Cloudflare-specific init members (cf, duplex) through', function() {
            // Built apart from the call, so the members RequestInit doesn't declare pass as extra properties of a RequestInit.
            const cache: RequestCache = 'no-store';
            const request = {
                method: 'POST',
                body: 'stream',
                duplex: 'half',
                cf: { cacheEverything: true, cacheTtl: 60 },
                cache,
            };

            const result = prepareCloudflareRequest(request, false);

            // cf and duplex are preserved...
            Assert.equal(Reflect.get(result, 'duplex'), 'half');
            Assert.equal(Reflect.get(result, 'cf'), { cacheEverything: true, cacheTtl: 60 });
            // ...while the unsupported cache option is still dropped
            Assert.false(Reflect.has(result, 'cache'));
        });
    });
});
