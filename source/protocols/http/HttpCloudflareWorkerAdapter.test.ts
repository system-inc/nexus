// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { HttpAdapterInterface } from '@nexus/source/protocols/Http';
import {
    httpCloudflareWorkerAdapterOver,
    requestOptionsForCloudflareWorker,
} from '@nexus/source/protocols/http/HttpCloudflareWorkerAdapter';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Test } from '@nexus/source/testing/Test';
import { testFake } from '@nexus/source/testing/TestFake';

Test.group('requestOptionsForCloudflareWorker', function() {
    Test.case('takes off cache, credentials and mode, keeping every other option', function() {
        const prepared = requestOptionsForCloudflareWorker({
            method: 'POST',
            body: encodeJson({ test: 'data' }),
            cache: 'no-store',
            credentials: 'include',
            mode: 'cors',
            redirect: 'manual',
        });

        Assert.false(Reflect.has(prepared, 'cache'));
        Assert.false(Reflect.has(prepared, 'credentials'));
        Assert.false(Reflect.has(prepared, 'mode'));
        Assert.equal(prepared.method, 'POST');
        Assert.equal(prepared.body, encodeJson({ test: 'data' }));
        Assert.equal(prepared.redirect, 'manual');
    });

    Test.case("keeps options it doesn't know, as a Worker's cf settings and a streamed body's duplex", function() {
        const options: RequestInit & { cf: { cacheTtl: number }; duplex: string } = {
            method: 'PUT',
            cf: { cacheTtl: 60 },
            duplex: 'half',
        };

        Assert.has<unknown>(requestOptionsForCloudflareWorker(options), {
            method: 'PUT',
            cf: { cacheTtl: 60 },
            duplex: 'half',
        });
    });

    Test.case('takes off an option set to undefined too, since a copy carries the key', function() {
        const prepared = requestOptionsForCloudflareWorker({ method: 'GET', cache: undefined });
        Assert.false(Reflect.has(prepared, 'cache'));
    });

    Test.case('takes the hop-by-hop headers off a copy, keeping the rest, from any form of headers', function() {
        const forms: HeadersInit[] = [
            {
                'Content-Type': 'application/json',
                Connection: 'keep-alive',
                Host: 'example.com',
                'Content-Length': '9',
            },
            [
                ['Content-Type', 'application/json'],
                ['Transfer-Encoding', 'chunked'],
                ['Upgrade', 'websocket'],
            ],
            new Headers({ 'Content-Type': 'application/json', TE: 'trailers', 'Proxy-Authorization': 'Basic a' }),
        ];

        for(const headers of forms) {
            const prepared = requestOptionsForCloudflareWorker({ headers });
            Assert.instanceOf(prepared.headers, Headers);
            Assert.equal([...prepared.headers.entries()], [['content-type', 'application/json']]);
        }
    });

    Test.case('leaves the options given as they were', function() {
        const headers = new Headers({ Connection: 'keep-alive' });
        const options: RequestInit = { method: 'GET', cache: 'no-cache', headers };

        requestOptionsForCloudflareWorker(options);

        Assert.equal(options.cache, 'no-cache');
        Assert.same(options.headers, headers);
        Assert.equal(headers.get('Connection'), 'keep-alive');
    });

    Test.case('answers empty options for none, adding no headers', function() {
        Assert.equal(requestOptionsForCloudflareWorker(), {});
        Assert.equal(requestOptionsForCloudflareWorker({}), {});
    });
});

Test.group('httpCloudflareWorkerAdapterOver', function() {
    Test.case('asks the adapter beneath with the same input and the options prepared for a Worker', async function() {
        const answer = new Response('fine');
        const beneath = testFake<Parameters<HttpAdapterInterface['fetch']>, Promise<Response>>(function() {
            return Promise.resolve(answer);
        });
        const adapter = httpCloudflareWorkerAdapterOver({ fetch: beneath });

        const response = await adapter.fetch('https://example.com/a', { method: 'GET', credentials: 'include' });

        Assert.same(response, answer);
        Assert.count(beneath.calls, 1);
        Assert.equal(beneath.calls[0]?.[0], 'https://example.com/a');
        Assert.equal(beneath.calls[0]?.[1], { method: 'GET' });
    });

    Test.case('asks with empty options for a request that gave none', async function() {
        const beneath = testFake<Parameters<HttpAdapterInterface['fetch']>, Promise<Response>>(function() {
            return Promise.resolve(new Response(null, { status: 204 }));
        });

        await httpCloudflareWorkerAdapterOver({ fetch: beneath }).fetch('https://example.com/b');

        Assert.equal(beneath.calls[0]?.[1], {});
    });
});
