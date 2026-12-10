// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { testHttpHeaders, testHttpResponse } from '@nexus/source/testing/TestHttpResponse';

Test.group('testHttpResponse', function() {
    Test.case('answers 200 and ok with no options', function() {
        const response = testHttpResponse();
        Assert.equal(response.status, 200);
        Assert.true(response.ok);
        Assert.equal(response.statusText, '');
    });

    Test.case('derives ok from the status as a real Response does', function() {
        Assert.false(testHttpResponse({ status: 500 }).ok);
        Assert.false(testHttpResponse({ status: 302 }).ok);
        Assert.true(testHttpResponse({ status: 204 }).ok);
    });

    Test.case('answers 500 when ok is given as false with no status', function() {
        Assert.equal(testHttpResponse({ ok: false }).status, 500);
    });

    Test.case('keeps an ok given apart from its status, for a client that reads the two apart', function() {
        const response = testHttpResponse({ ok: false, status: 200 });
        Assert.false(response.ok);
        Assert.equal(response.status, 200);
    });

    Test.case('answers its body through the functions given, a rejection included', async function() {
        const response = testHttpResponse({
            json: () => Promise.resolve({ sid: 'SM1' }),
            text: () => Promise.reject(new Error('the body was cut off')),
            bodyUsed: true,
            body: null,
        });

        Assert.equal(await response.json(), { sid: 'SM1' });
        await Assert.rejects(response.text(), { message: 'the body was cut off' });
        Assert.true(response.bodyUsed);
        Assert.equal(response.body, null);
    });

    Test.case('holds no member it was not given', function() {
        Assert.equal(Object.keys(testHttpResponse({ status: 404 })).sort(), ['ok', 'status', 'statusText']);
    });
});

Test.group('testHttpHeaders', function() {
    Test.case('answers each lookup through the function given, null included', function() {
        const asked: string[] = [];
        const headers = testHttpHeaders(function(name) {
            asked.push(name);
            return name === 'Retry-After' ? '5' : null;
        });

        Assert.equal(headers.get('Retry-After'), '5');
        Assert.equal(headers.get('X-Missing'), null);
        Assert.equal(asked, ['Retry-After', 'X-Missing']);
    });
});
