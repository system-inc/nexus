// Holds parseUrl and decodeUrlComponent to what they answer for text that is and isn't a URL or an encoded component.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { decodeUrlComponent, parseUrl } from '@nexus/source/protocols/url/Url';
import { Test } from '@nexus/source/testing/Test';

Test.group('parseUrl', function() {
    Test.case('answers the URL for text that is one', function() {
        const parsed = parseUrl('https://example.com:8443/a/b?c=d#e');
        Assert.succeeded(parsed);
        Assert.equal(parsed.url.hostname, 'example.com');
        Assert.equal(parsed.url.port, '8443');
        Assert.equal(parsed.url.pathname, '/a/b');
    });

    Test.case('resolves text against a base', function() {
        const parsed = parseUrl('../c?d=1', 'https://example.com/a/b/');
        Assert.succeeded(parsed);
        Assert.equal(parsed.url.href, 'https://example.com/a/c?d=1');
    });

    Test.case('answers Invalid for text that is no URL, without repeating the text', function() {
        const parsed = parseUrl('not a url with a secret-token');
        Assert.equal(parsed, { outcome: 'Failure', failure: 'Invalid', message: 'is not a valid URL' });
    });

    Test.case('answers Invalid for a relative path given no base, and for a base that is no URL', function() {
        Assert.equal(parseUrl('/a/b').outcome, 'Failure');
        Assert.equal(parseUrl('a/b', 'no base here'), {
            outcome: 'Failure',
            failure: 'Invalid',
            message: 'is not a valid URL against its base',
        });
    });
});

Test.group('decodeUrlComponent', function() {
    Test.case('answers the text an encoded component holds', function() {
        Assert.equal(decodeUrlComponent('a%20b%2Fc%E2%9C%93'), { outcome: 'Success', text: 'a b/c✓' });
    });

    Test.case('answers text with no escapes as it is', function() {
        Assert.equal(decodeUrlComponent('plain'), { outcome: 'Success', text: 'plain' });
    });

    Test.case('answers Malformed for a percent sign not followed by two hexadecimal digits', function() {
        Assert.equal(decodeUrlComponent('100%'), {
            outcome: 'Failure',
            failure: 'Malformed',
            message: 'has a percent escape that is malformed or not UTF-8',
        });
        Assert.equal(decodeUrlComponent('%zz').outcome, 'Failure');
    });

    Test.case('answers Malformed for escaped bytes that are not UTF-8', function() {
        Assert.equal(decodeUrlComponent('%E2%9C').outcome, 'Failure');
        Assert.equal(decodeUrlComponent('%FF').outcome, 'Failure');
    });
});
