// Dependencies - Nexus
import { bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import {
    builtinImportsReachedFrom,
    builtinImportText,
    reasonsByPath,
} from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { CookieHeaders, type CookieInterface } from '@nexus/source/protocols/http/CookieHeaders';
import { Random } from '@nexus/source/security/Random';
import { encryptData } from '@nexus/source/security/cryptography/Encryption';
import { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';
import { Secret } from '@nexus/source/security/secrets/Secret';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..', '..');

// The moment the decode cases expire their cookies at, in the spelling encode writes.
const expiresAt = new Date(Date.UTC(2026, 11, 8, 12, 30, 0));

// The cookie a `Set-Cookie` line sets, for a line that must name one.
function decodedCookie(setCookieLine: string): CookieInterface {
    return requireSuccessOutcome(CookieHeaders.decode(setCookieLine)).cookie;
}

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

Test.group('CookieHeaders.decode', function() {
    Test.case('reads back the cookie encode wrote, every field of it', function() {
        const cookie: CookieInterface = {
            name: 'session',
            value: 'a b; c=d, "e" \\ 100% caf\u00e9 \u{1F36A}',
            domain: 'ahra.ai',
            expires: expiresAt,
            httpOnly: true,
            maximumAge: 3600,
            partitioned: true,
            path: '/account',
            secure: true,
            sameSite: 'Strict',
        };
        Assert.equal(decodedCookie(CookieHeaders.encode(cookie)), cookie);
    });

    Test.case('reads back the cookies set and remove wrote, with their safe defaults', function() {
        const headers = recordingHeaders();
        CookieHeaders.set(headers, { name: 'theme', value: 'dark', expires: expiresAt });
        CookieHeaders.remove(headers, 'session', { domain: 'ahra.ai' });
        Assert.equal(
            headers.appended.map(function([, setCookieLine]) {
                return decodedCookie(setCookieLine);
            }),
            [
                {
                    name: 'theme',
                    value: 'dark',
                    expires: expiresAt,
                    path: '/',
                    sameSite: 'Lax',
                    secure: true,
                    httpOnly: true,
                },
                {
                    name: 'session',
                    value: '',
                    domain: 'ahra.ai',
                    maximumAge: 0,
                    path: '/',
                    sameSite: 'Lax',
                    secure: true,
                    httpOnly: true,
                },
            ],
        );
    });

    Test.case(
        'reads a name and value trimmed of the spaces and tabs around them, as the line carries them',
        function() {
            Assert.equal(decodedCookie(' \tdevice = key-1:gcm:AbC+/dE= \t; Secure'), {
                name: 'device',
                value: 'key-1:gcm:AbC+/dE=',
                secure: true,
            });
            Assert.equal(decodedCookie('quoted="a b"'), { name: 'quoted', value: '"a b"' });
            Assert.equal(decodedCookie('empty='), { name: 'empty', value: '' });
            Assert.equal(decodedCookie('broken=100%'), { name: 'broken', value: '100%' });
        },
    );

    // RFC 6265 5.2: a line whose first pair has no `=`, or an empty name, is ignored whole.
    Test.case('answers NoCookie for a line whose first pair has no `=` or no name', function() {
        for(const setCookieLine of ['flag', 'flag; Path=/', '=orphan', ' \t=orphan; Secure', '', '; name=value']) {
            const decoded = CookieHeaders.decode(setCookieLine);
            Assert.equal(decoded.outcome === 'Failure' ? decoded.failure : decoded.outcome, 'NoCookie', setCookieLine);
        }
    });

    Test.case('matches attribute names without regard to case', function() {
        Assert.equal(decodedCookie('sid=x; DOMAIN=ahra.ai; path=/a; MAX-AGE=60; secure; HTTPONLY; samesite=none'), {
            name: 'sid',
            value: 'x',
            domain: 'ahra.ai',
            path: '/a',
            maximumAge: 60,
            secure: true,
            httpOnly: true,
            sameSite: 'None',
        });
    });

    Test.case('leaves out an attribute the protocol does not know', function() {
        Assert.equal(decodedCookie('sid=x; Priority=High; Version=1; Comment; =loose; ; Secure'), {
            name: 'sid',
            value: 'x',
            secure: true,
        });
    });

    Test.case('answers the last of an attribute given twice', function() {
        Assert.equal(
            decodedCookie('sid=x; Path=/one; Max-Age=1; SameSite=Strict; Path=/two; Max-Age=2; SameSite=Lax'),
            {
                name: 'sid',
                value: 'x',
                path: '/two',
                maximumAge: 2,
                sameSite: 'Lax',
            },
        );
    });

    Test.case('reads an Expires date in each spelling a server has sent one', function() {
        for(const expires of [
            'Tue, 08 Dec 2026 12:30:00 GMT',
            'Tuesday, 08-Dec-26 12:30:00 GMT',
            'Tue Dec  8 12:30:00 2026',
            'tue, 8 DECEMBER 2026 12:30:00 utc',
        ]) {
            Assert.equal(decodedCookie(`sid=x; Expires=${expires}`).expires, expiresAt, expires);
        }
        Assert.equal(
            decodedCookie('sid=x; Expires=Thu, 01 Jan 70 00:00:00 GMT').expires,
            new Date(Date.UTC(1970, 0, 1)),
        );
    });

    Test.case('leaves out an Expires that is no date, and keeps one given before it', function() {
        for(const expires of [
            'soon',
            'Tue, 08 Dec 2026',
            'Mon, 30 Feb 2026 12:30:00 GMT',
            'Tue, 08 Dec 2026 24:00:00 GMT',
            'Sat, 08 Dec 1600 12:30:00 GMT',
            '',
        ]) {
            Assert.equal(decodedCookie(`sid=x; Expires=${expires}`), { name: 'sid', value: 'x' }, expires);
        }
        Assert.equal(decodedCookie('sid=x; Expires=Tue, 08 Dec 2026 12:30:00 GMT; Expires=soon').expires, expiresAt);
    });

    Test.case('reads a Max-Age of whole seconds, negative too, and leaves out any other', function() {
        Assert.equal(decodedCookie('sid=x; Max-Age=-1').maximumAge, -1);
        for(const maximumAge of ['soon', '1.5', '+5', '5s', '-', '']) {
            Assert.equal(decodedCookie(`sid=x; Max-Age=${maximumAge}`), { name: 'sid', value: 'x' }, maximumAge);
        }
    });

    Test.case('reads a domain in lower case without its leading dot, and leaves out an empty one', function() {
        Assert.equal(decodedCookie('sid=x; Domain=.Ahra.AI').domain, 'ahra.ai');
        Assert.equal(decodedCookie('sid=x; Domain='), { name: 'sid', value: 'x' });
    });

    Test.case('leaves the cookie at its default path for a path that does not start with a slash', function() {
        Assert.equal(decodedCookie('sid=x; Path=account'), { name: 'sid', value: 'x' });
        Assert.equal(decodedCookie('sid=x; Path=/account; Path='), { name: 'sid', value: 'x' });
    });

    Test.case('leaves the cookie at its default SameSite for a value that is none of the three', function() {
        Assert.equal(decodedCookie('sid=x; SameSite=Sometimes'), { name: 'sid', value: 'x' });
        Assert.equal(decodedCookie('sid=x; SameSite=Strict; SameSite'), { name: 'sid', value: 'x' });
    });

    Test.case('reads the flags whatever value a line gives them', function() {
        Assert.equal(decodedCookie('sid=x; Secure=false; HttpOnly=0; Partitioned=no'), {
            name: 'sid',
            value: 'x',
            secure: true,
            httpOnly: true,
            partitioned: true,
        });
    });
});

/*
 * The modules the environment's test allows to name one built into Node, each because it loads it only on a host that
 * has it, are allowed here for the same reason: a Worker without Node compatibility has none, and loads nothing.
 */
Test.case('loads no module built into Node, so a Worker lacking Node compatibility loads it', function() {
    const allowed = reasonsByPath(
        requireSuccessOutcome(
            File.readText(Path.join(nexusRoot, 'source/environment/tests/EnvironmentNodeImports.json')),
        ).text,
        'source/environment/tests/EnvironmentNodeImports.json',
    );
    const unlisted = builtinImportsReachedFrom(nexusRoot, 'source/protocols/http/CookieHeaders.ts').filter(
        function(builtinImport) {
            return !allowed.has(builtinImport.module);
        },
    );
    Assert.empty(
        unlisted.map(builtinImportText),
        'CookieHeaders.ts reads and writes cookies in Workers, so nothing it loads may load a module built into Node',
    );
});
