// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { CookiesAdapterInterface } from '@nexus/source/protocols/http/Cookies';
import { Cookies, currentCookies, runWithCookies } from '@nexus/source/protocols/http/Cookies';
import { cookiesTestAdapter } from '@nexus/source/protocols/http/cookies/CookiesTestAdapter';
import { Test } from '@nexus/source/testing/Test';

// A jar that records each line stored in it and reads as the text it is given.
function recordingJar(text = ''): CookiesAdapterInterface & { readonly stored: string[] } {
    const stored: string[] = [];
    return {
        stored,
        text: function() {
            return text;
        },
        store: function(setCookieLine) {
            stored.push(setCookieLine);
        },
    };
}

Test.group('Cookies', function() {
    Test.case('reads a cookie by name from the jar in effect, its escapes decoded', function() {
        const jar = recordingJar('theme=dark; timeZone=America%2FDenver');
        runWithCookies(jar, function() {
            Assert.equal(Cookies.read('theme'), 'dark');
            Assert.equal(Cookies.read('timeZone'), 'America/Denver');
            Assert.equal(Cookies.read('missing'), undefined);
            Assert.equal(Cookies.read('toString'), undefined);
        });
    });

    Test.case('writes one Set-Cookie line, for the whole site and SameSite=Lax unless told otherwise', function() {
        const jar = recordingJar();
        runWithCookies(jar, function() {
            Cookies.write('localeCode', 'fr', { maximumAge: 60 });
            Cookies.write('theme', 'dark', { path: '/settings', sameSite: 'Strict', secure: true });
        });
        Assert.equal(jar.stored, [
            'localeCode=fr; Max-Age=60; Path=/; SameSite=Lax',
            'theme=dark; Path=/settings; SameSite=Strict; Secure',
        ]);
    });

    Test.case('writes a value with characters a cookie value cannot carry percent-encoded', function() {
        const jar = recordingJar();
        runWithCookies(jar, function() {
            Cookies.write('note', 'a b;c');
        });
        Assert.equal(jar.stored, ['note=a%20b%3Bc; Path=/; SameSite=Lax']);
    });

    Test.case('removes a cookie by writing it empty and expired at once, where it was written', function() {
        const jar = recordingJar();
        runWithCookies(jar, function() {
            Cookies.remove('theme');
            Cookies.remove('theme', { domain: 'ahra.ai', path: '/settings' });
        });
        Assert.equal(jar.stored, ['theme=; Max-Age=0; Path=/', 'theme=; Domain=ahra.ai; Max-Age=0; Path=/settings']);
    });

    Test.case('reads back what it writes, and nothing once removed, in a jar of a test of its own', function() {
        runWithCookies(cookiesTestAdapter({ currencyCode: 'USD' }), function() {
            Assert.equal(Cookies.read('currencyCode'), 'USD');
            Cookies.write('timeZone', 'Asia/Kolkata');
            Cookies.write('note', 'a b; c=d');
            Assert.equal(Cookies.read('timeZone'), 'Asia/Kolkata');
            Assert.equal(Cookies.read('note'), 'a b; c=d');
            Cookies.remove('currencyCode');
            Assert.equal(Cookies.read('currencyCode'), undefined);
        });
    });

    Test.case('answers the jar runWithCookies hands the work, through awaits', async function() {
        const jar = cookiesTestAdapter();
        await runWithCookies(jar, async function() {
            await Promise.resolve();
            Assert.same(currentCookies(), jar);
        });
    });

    Test.case('refuses in the test environment outside a run, naming how a case is handed a jar', function() {
        Assert.throws(
            function() {
                Cookies.read('theme');
            },
            {
                message:
                    "Cookies isn't in the Test environment until work asks for one: run the case under " +
                    'runWithCookies with cookiesTestAdapter(), a jar of its own',
            },
        );
    });
});
