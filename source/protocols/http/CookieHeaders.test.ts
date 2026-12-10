// Dependencies - Nexus
import { bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { CookieHeaders } from '@nexus/source/protocols/http/CookieHeaders';
import { Random } from '@nexus/source/security/Random';
import { encryptData } from '@nexus/source/security/cryptography/Encryption';
import { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';
import { Secret } from '@nexus/source/security/secrets/Secret';
import { Test } from '@nexus/source/testing/Test';

// A key provider over one key of fresh random material.
function testKeyProvider(): EncryptionKeyProvider {
    return new EncryptionKeyProvider([
        {
            id: 'test-key-1',
            key: new Secret(bytesToBase64(Random.bytes(16))),
            settings: {
                encrypt: { name: 'AES-GCM', length: 128 },
                sign: { name: 'HMAC', hash: { name: 'SHA-256' } },
            },
        },
    ]);
}

function parseNumber(cookieValue: string): number | undefined {
    const parsed = Number(cookieValue);
    return Number.isNaN(parsed) ? undefined : parsed;
}

// Headers that record each header appended to them, in order.
function recordingHeaders(): { appended: [string, string][]; append: (name: string, value: string) => void } {
    const appended: [string, string][] = [];
    return {
        appended,
        append: function(name, value) {
            appended.push([name, value]);
        },
    };
}

/*
 * The cookies a request would carry back for what the headers were set with, name to value: each line's `name=value`
 * pair, joined into the one Cookie header a browser would send, and read as a server reads it.
 */
function carriedCookies(headers: { appended: [string, string][] }): Record<string, string> {
    const cookieHeaderText = headers.appended
        .map(function([, setCookie]) {
            return setCookie.split(';')[0] ?? '';
        })
        .join('; ');
    return CookieHeaders.parse(cookieHeaderText);
}

Test.group('CookieHeaders.parse', function() {
    Test.case("reads a Cookie header's pairs, name to value, trimmed of the spaces around them", function() {
        Assert.equal(CookieHeaders.parse('theme=dark; localeCode=fr ;  timeZone = America/Denver'), {
            theme: 'dark',
            localeCode: 'fr',
            timeZone: 'America/Denver',
        });
    });

    Test.case('decodes percent escapes, and keeps a value whose escape is malformed as it came', function() {
        Assert.equal(CookieHeaders.parse('timeZone=America%2FDenver; note=caf%C3%A9; broken=100%'), {
            timeZone: 'America/Denver',
            note: 'café',
            broken: '100%',
        });
    });

    Test.case('answers the first value of a name carried twice, the one with the longest path', function() {
        Assert.equal(CookieHeaders.parse('session=inner; session=outer'), { session: 'inner' });
    });

    // RFC 6265 4.1.1: a cookie-pair is a cookie-name, a token of at least one character, then `=` and its value.
    Test.case('leaves out a pair with no `=` or no name, which names no cookie', function() {
        Assert.equal(CookieHeaders.parse('flag; =orphan; kept=yes; ;'), { kept: 'yes' });
    });

    Test.case('keeps a value that is empty, or holds `=`, or is quoted, as the browser sent it', function() {
        Assert.equal(CookieHeaders.parse('empty=; device=key-1:gcm:AbC+/dE=; quoted="a b"'), {
            empty: '',
            device: 'key-1:gcm:AbC+/dE=',
            quoted: '"a b"',
        });
    });

    Test.case('answers no cookies for an absent or empty header', function() {
        Assert.equal(CookieHeaders.parse(null), {});
        Assert.equal(CookieHeaders.parse(undefined), {});
        Assert.equal(CookieHeaders.parse(''), {});
    });

    Test.case(
        'reads a name a plain object holds of its own, as `constructor` and `__proto__`, as any other',
        function() {
            const cookies = CookieHeaders.parse('constructor=one; __proto__=two');
            Assert.equal(Object.entries(cookies), [
                ['constructor', 'one'],
                ['__proto__', 'two'],
            ]);
        },
    );
});

Test.group('CookieHeaders.get', function() {
    Test.case('reads a cookie by name through the parser', function() {
        Assert.equal(CookieHeaders.get({ count: '7' }, 'count', parseNumber), 7);
    });

    Test.case('answers undefined for no cookies, a missing cookie, or a value the parser cannot read', function() {
        Assert.equal(CookieHeaders.get(undefined, 'count', parseNumber), undefined);
        Assert.equal(CookieHeaders.get({ other: '7' }, 'count', parseNumber), undefined);
        Assert.equal(CookieHeaders.get({ count: 'seven' }, 'count', parseNumber), undefined);
    });
});

Test.group('CookieHeaders.getEncrypted', function() {
    Test.case('decrypts an encrypted cookie with the key provider, then reads it through the parser', async function() {
        const keyProvider = testKeyProvider();
        const encrypted = await encryptData('42', keyProvider, 'device');
        Assert.equal(
            await CookieHeaders.getEncrypted({ device: encrypted }, 'device', parseNumber, keyProvider, 'device'),
            42,
        );
    });

    Test.case('answers undefined for an encrypted cookie that is absent', async function() {
        const keyProvider = testKeyProvider();
        Assert.equal(await CookieHeaders.getEncrypted(undefined, 'device', parseNumber, keyProvider), undefined);
        Assert.equal(await CookieHeaders.getEncrypted({}, 'device', parseNumber, keyProvider), undefined);
    });
});

Test.group('CookieHeaders.set', function() {
    Test.case('appends one Set-Cookie header, HttpOnly, Secure, SameSite=Lax and for the whole site', function() {
        const headers = recordingHeaders();
        CookieHeaders.set(headers, { name: 'session', value: 'v' });
        Assert.equal(headers.appended, [['set-cookie', 'session=v; Path=/; SameSite=Lax; Secure; HttpOnly']]);
    });

    Test.case('lets a field the caller gives win over its default', function() {
        const headers = recordingHeaders();
        CookieHeaders.set(headers, {
            name: 'theme',
            value: 'dark',
            domain: 'ahra.ai',
            maximumAge: 60,
            httpOnly: false,
            secure: false,
            sameSite: 'None',
            path: '/settings',
        });
        Assert.equal(headers.appended, [
            ['set-cookie', 'theme=dark; Domain=ahra.ai; Max-Age=60; Path=/settings; SameSite=None'],
        ]);
    });
});

Test.group('CookieHeaders.setEncrypted', function() {
    Test.case('sets a value getEncrypted reads back, sealed on the wire', async function() {
        const keyProvider = testKeyProvider();
        const headers = recordingHeaders();
        await CookieHeaders.setEncrypted(
            headers,
            { name: 'device', value: '42', maximumAge: 60 },
            keyProvider,
            'device',
        );

        const carried = carriedCookies(headers);
        Assert.notEqual(carried.device, '42');
        Assert.contains(headers.appended[0]?.[1] ?? '', '; Max-Age=60; Path=/; SameSite=Lax; Secure; HttpOnly');
        Assert.equal(await CookieHeaders.getEncrypted(carried, 'device', parseNumber, keyProvider, 'device'), 42);
    });

    Test.case('sets a value that does not open under other authenticated data', async function() {
        const keyProvider = testKeyProvider();
        const headers = recordingHeaders();
        await CookieHeaders.setEncrypted(headers, { name: 'device', value: '42' }, keyProvider, 'device');
        Assert.equal(
            await CookieHeaders.getEncrypted(carriedCookies(headers), 'device', parseNumber, keyProvider, 'other'),
            undefined,
        );
    });
});

Test.group('CookieHeaders.remove', function() {
    Test.case('sets the cookie empty and expired at once, with the safe defaults', function() {
        const headers = recordingHeaders();
        CookieHeaders.remove(headers, 'session');
        Assert.equal(headers.appended, [['set-cookie', 'session=; Max-Age=0; Path=/; SameSite=Lax; Secure; HttpOnly']]);
    });

    Test.case('clears at the domain and path it is given', function() {
        const headers = recordingHeaders();
        CookieHeaders.remove(headers, 'session', { domain: 'ahra.ai', path: '/account' });
        Assert.equal(headers.appended, [
            ['set-cookie', 'session=; Domain=ahra.ai; Max-Age=0; Path=/account; SameSite=Lax; Secure; HttpOnly'],
        ]);
    });
});

Test.group('CookieHeaders.encode', function() {
    Test.case('writes every field in Set-Cookie order, byte for byte', function() {
        Assert.equal(
            CookieHeaders.encode({
                name: 'session',
                value: 'v',
                domain: '.ahra.ai',
                expires: new Date(Date.UTC(2026, 11, 8, 12, 30, 0)),
                httpOnly: true,
                maximumAge: 3600,
                partitioned: true,
                path: '/',
                secure: true,
                sameSite: 'None',
            }),
            'session=v; Domain=.ahra.ai; Expires=Tue, 08 Dec 2026 12:30:00 GMT; Max-Age=3600; Path=/; SameSite=None; ' +
                'Partitioned; Secure; HttpOnly',
        );
    });

    Test.case('adds nothing the cookie does not give', function() {
        Assert.equal(CookieHeaders.encode({ name: 'sid', value: 'x' }), 'sid=x');
    });

    Test.case('emits Max-Age=0 (the delete-immediately value)', function() {
        Assert.contains(CookieHeaders.encode({ name: 'sid', value: '', maximumAge: 0 }), 'Max-Age=0');
    });

    Test.case('emits a positive Max-Age', function() {
        Assert.contains(CookieHeaders.encode({ name: 'sid', value: 'x', maximumAge: 3600 }), 'Max-Age=3600');
    });

    Test.case('omits Max-Age when not set', function() {
        Assert.doesNotContain(CookieHeaders.encode({ name: 'sid', value: 'x' }), 'Max-Age');
    });

    // RFC 6265 4.1.1: a cookie-value is cookie-octets alone, so a value holding any other character is encoded.
    Test.case('percent-encodes each character a cookie value cannot carry, and `%` itself', function() {
        Assert.equal(
            CookieHeaders.encode({ name: 'note', value: 'a b;c,d"e\\f%g\u00e9' }),
            'note=a%20b%3Bc%2Cd%22e%5Cf%25g%C3%A9',
        );
    });

    Test.case('writes a value that is already a valid cookie value byte for byte', function() {
        Assert.equal(
            CookieHeaders.encode({ name: 'device', value: 'key-1:gcm:AbC+/dE=' }),
            'device=key-1:gcm:AbC+/dE=',
        );
        Assert.equal(CookieHeaders.encode({ name: 'timeZone', value: 'America/Denver' }), 'timeZone=America/Denver');
    });

    Test.case('writes a value parse reads back exactly', function() {
        const value = 'a b; c=d, "e" \\ 100% caf\u00e9 \u{1F36A}';
        const pair = CookieHeaders.encode({ name: 'round', value });
        Assert.equal(CookieHeaders.parse(pair), { round: value });
    });
});
