// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { assert } from '@nexus/source/errors/Assert';
import { prepareCloudflareRequest } from '@nexus/source/protocols/http/CloudflareRequest';

describe('CloudflareRequest', function() {
    describe('prepareCloudflareRequest', function() {
        let consoleSpy: jest.SpyInstance;

        beforeEach(function() {
            consoleSpy = jest.spyOn(console, 'warn').mockImplementation(noOperation);
        });

        afterEach(function() {
            consoleSpy.mockRestore();
        });

        test('should remove cache property and warn by default', function() {
            const request: RequestInit = {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' },
                cache: 'no-cache',
                body: JSON.stringify({ test: 'data' }),
            };

            const result = prepareCloudflareRequest(request);

            expect(result).not.toHaveProperty('cache');
            expect(result.method).toBe('GET');
            expect(result.headers).toBeInstanceOf(Headers);
            assert(
                result.headers instanceof Headers,
                'prepareCloudflareRequest wraps given headers in a Headers instance.',
            );
            expect(result.headers.get('Content-Type')).toBe('application/json');
            expect(result.body).toBe(JSON.stringify({ test: 'data' }));
            expect(consoleSpy).toHaveBeenCalledWith(
                'Unsupported `cache` fetch option used in Cloudflare Workers; removed.',
            );
        });

        test('should remove credentials property and warn by default', function() {
            const request: RequestInit = {
                method: 'POST',
                credentials: 'include',
                body: 'test data',
            };

            const result = prepareCloudflareRequest(request);

            expect(result).not.toHaveProperty('credentials');
            expect(result.method).toBe('POST');
            expect(result.body).toBe('test data');
            expect(consoleSpy).toHaveBeenCalledWith(
                'Unsupported `credentials` fetch option used in Cloudflare Workers; removed.',
            );
        });

        test('should remove mode property and warn by default', function() {
            const request: RequestInit = {
                method: 'PUT',
                mode: 'cors',
                headers: { Authorization: 'Bearer token' },
            };

            const result = prepareCloudflareRequest(request);

            expect(result).not.toHaveProperty('mode');
            expect(result.method).toBe('PUT');
            expect(result.headers).toBeInstanceOf(Headers);
            assert(
                result.headers instanceof Headers,
                'prepareCloudflareRequest wraps given headers in a Headers instance.',
            );
            expect(result.headers.get('Authorization')).toBe('Bearer token');
            expect(consoleSpy).toHaveBeenCalledWith(
                'Unsupported `mode` fetch option used in Cloudflare Workers; removed.',
            );
        });

        test('should remove all unsupported properties and warn for each', function() {
            const request: RequestInit = {
                method: 'DELETE',
                cache: 'default',
                credentials: 'same-origin',
                mode: 'no-cors',
                headers: { 'X-Custom': 'header' },
            };

            const result = prepareCloudflareRequest(request);

            expect(result).not.toHaveProperty('cache');
            expect(result).not.toHaveProperty('credentials');
            expect(result).not.toHaveProperty('mode');
            expect(result.method).toBe('DELETE');
            expect(result.headers).toBeInstanceOf(Headers);
            assert(
                result.headers instanceof Headers,
                'prepareCloudflareRequest wraps given headers in a Headers instance.',
            );
            expect(result.headers.get('X-Custom')).toBe('header');

            expect(consoleSpy).toHaveBeenCalledTimes(3);
            expect(consoleSpy).toHaveBeenCalledWith(
                'Unsupported `cache` fetch option used in Cloudflare Workers; removed.',
            );
            expect(consoleSpy).toHaveBeenCalledWith(
                'Unsupported `credentials` fetch option used in Cloudflare Workers; removed.',
            );
            expect(consoleSpy).toHaveBeenCalledWith(
                'Unsupported `mode` fetch option used in Cloudflare Workers; removed.',
            );
        });

        test('should not warn when warn parameter is false', function() {
            const request: RequestInit = {
                method: 'GET',
                cache: 'no-cache',
                credentials: 'include',
                mode: 'cors',
            };

            const result = prepareCloudflareRequest(request, false);

            expect(result).not.toHaveProperty('cache');
            expect(result).not.toHaveProperty('credentials');
            expect(result).not.toHaveProperty('mode');
            expect(result.method).toBe('GET');
            expect(consoleSpy).not.toHaveBeenCalled();
        });

        test('should return request unchanged when no unsupported properties exist', function() {
            const request: RequestInit = {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ update: 'data' }),
            };

            const result = prepareCloudflareRequest(request);

            // Function always creates new object with Headers instance
            expect(result.method).toBe('PATCH');
            expect(result.body).toBe(JSON.stringify({ update: 'data' }));
            expect(result.headers).toBeInstanceOf(Headers);
            assert(
                result.headers instanceof Headers,
                'prepareCloudflareRequest wraps given headers in a Headers instance.',
            );
            expect(result.headers.get('Content-Type')).toBe('application/json');
            expect(consoleSpy).not.toHaveBeenCalled();
        });

        test('should handle empty request object', function() {
            const request: RequestInit = {};

            const result = prepareCloudflareRequest(request);

            // Function always creates object with all supported fields (even undefined)
            expect(result.method).toBeUndefined();
            expect(result.body).toBeUndefined();
            expect(result.headers).toBeUndefined();
            expect(consoleSpy).not.toHaveBeenCalled();
        });

        test('should handle request with only supported properties', function() {
            const request: RequestInit = {
                method: 'GET',
                headers: {
                    Accept: 'application/json',
                    'User-Agent': 'test-agent',
                },
                body: null,
                signal: new AbortController().signal,
            };

            const result = prepareCloudflareRequest(request);

            expect(result.method).toBe('GET');
            expect(result.headers).toBeInstanceOf(Headers);
            assert(
                result.headers instanceof Headers,
                'prepareCloudflareRequest wraps given headers in a Headers instance.',
            );
            expect(result.headers.get('Accept')).toBe('application/json');
            expect(result.headers.get('User-Agent')).toBe('test-agent');
            expect(result.body).toBeNull();
            expect(result.signal).toBeDefined();
            expect(consoleSpy).not.toHaveBeenCalled();
        });

        test('should not modify original request object', function() {
            const request: RequestInit = {
                method: 'POST',
                cache: 'force-cache',
                body: 'test',
            };

            const result = prepareCloudflareRequest(request);

            // Verify the original request object was not modified
            expect(request).toHaveProperty('cache');
            expect(request.cache).toBe('force-cache');
            expect(request.method).toBe('POST');
            expect(request.body).toBe('test');

            // Result should not have cache
            expect(result).not.toHaveProperty('cache');
        });

        test('should not warn for properties with undefined values', function() {
            const request: RequestInit = {
                method: 'GET',
                cache: undefined,
                credentials: undefined,
                mode: undefined,
            };

            const result = prepareCloudflareRequest(request);

            // Undefined properties don't trigger warnings (only truthy values)
            expect(result).not.toHaveProperty('cache');
            expect(result).not.toHaveProperty('credentials');
            expect(result).not.toHaveProperty('mode');
            expect(result.method).toBe('GET');
            expect(consoleSpy).not.toHaveBeenCalled();
        });

        test('carries Cloudflare-specific init members (cf, duplex) through', function() {
            const request = {
                method: 'POST',
                body: 'stream',
                duplex: 'half',
                cf: { cacheEverything: true, cacheTtl: 60 },
                cache: 'no-store',
            } as unknown as RequestInit;

            const result = prepareCloudflareRequest(request, false) as Record<string, unknown>;

            // cf and duplex are preserved...
            expect(result.duplex).toBe('half');
            expect(result.cf).toEqual({ cacheEverything: true, cacheTtl: 60 });
            // ...while the unsupported cache option is still dropped
            expect(result).not.toHaveProperty('cache');
        });
    });
});
