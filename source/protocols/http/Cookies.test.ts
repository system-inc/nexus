// Dependencies - Nexus
import { bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { Cookies } from '@nexus/source/protocols/http/Cookies';
import { encryptData } from '@nexus/source/security/cryptography/encryption/Encryption';
import { randomBytes } from '@nexus/source/security/random/Random';
import { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';
import { Secret } from '@nexus/source/security/secrets/Secret';
import { Test } from '@nexus/source/testing/Test';

// A key provider over one key of fresh random material.
function testKeyProvider(): EncryptionKeyProvider {
    return new EncryptionKeyProvider([
        {
            id: 'test-key-1',
            key: new Secret(bytesToBase64(randomBytes(16))),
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

// The cookies a request would carry back for what the headers were set with, name to value.
function carriedCookies(headers: { appended: [string, string][] }): Record<string, string> {
    const carried: Record<string, string> = {};
    for(const [, setCookie] of headers.appended) {
        const nameAndValue = setCookie.split(';')[0] ?? '';
        const separatorIndex = nameAndValue.indexOf('=');
        carried[nameAndValue.slice(0, separatorIndex)] = nameAndValue.slice(separatorIndex + 1);
    }
    return carried;
}

Test.group('Cookies.get', function() {
    Test.case('reads a cookie by name through the parser', function() {
        Assert.equal(Cookies.get({ count: '7' }, 'count', parseNumber), 7);
    });

    Test.case('answers undefined for no cookies, a missing cookie, or a value the parser cannot read', function() {
        Assert.equal(Cookies.get(undefined, 'count', parseNumber), undefined);
        Assert.equal(Cookies.get({ other: '7' }, 'count', parseNumber), undefined);
        Assert.equal(Cookies.get({ count: 'seven' }, 'count', parseNumber), undefined);
    });
});

Test.group('Cookies.getEncrypted', function() {
    Test.case('decrypts an encrypted cookie with the key provider, then reads it through the parser', async function() {
        const keyProvider = testKeyProvider();
        const encrypted = await encryptData('42', keyProvider, 'device');
        Assert.equal(
            await Cookies.getEncrypted({ device: encrypted }, 'device', parseNumber, keyProvider, 'device'),
            42,
        );
    });

    Test.case('answers undefined for an encrypted cookie that is absent', async function() {
        const keyProvider = testKeyProvider();
        Assert.equal(await Cookies.getEncrypted(undefined, 'device', parseNumber, keyProvider), undefined);
        Assert.equal(await Cookies.getEncrypted({}, 'device', parseNumber, keyProvider), undefined);
    });
});

Test.group('Cookies.set', function() {
    Test.case('appends one Set-Cookie header, HttpOnly, Secure, SameSite=Lax and for the whole site', function() {
        const headers = recordingHeaders();
        Cookies.set(headers, { name: 'session', value: 'v' });
        Assert.equal(headers.appended, [['set-cookie', 'session=v; Path=/; SameSite=Lax; Secure; HttpOnly']]);
    });

    Test.case('lets a field the caller gives win over its default', function() {
        const headers = recordingHeaders();
        Cookies.set(headers, {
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

Test.group('Cookies.setEncrypted', function() {
    Test.case('sets a value getEncrypted reads back, sealed on the wire', async function() {
        const keyProvider = testKeyProvider();
        const headers = recordingHeaders();
        await Cookies.setEncrypted(headers, { name: 'device', value: '42', maximumAge: 60 }, keyProvider, 'device');

        const carried = carriedCookies(headers);
        Assert.notEqual(carried.device, '42');
        Assert.contains(headers.appended[0]?.[1] ?? '', '; Max-Age=60; Path=/; SameSite=Lax; Secure; HttpOnly');
        Assert.equal(await Cookies.getEncrypted(carried, 'device', parseNumber, keyProvider, 'device'), 42);
    });

    Test.case('sets a value that does not open under other authenticated data', async function() {
        const keyProvider = testKeyProvider();
        const headers = recordingHeaders();
        await Cookies.setEncrypted(headers, { name: 'device', value: '42' }, keyProvider, 'device');
        Assert.equal(
            await Cookies.getEncrypted(carriedCookies(headers), 'device', parseNumber, keyProvider, 'other'),
            undefined,
        );
    });
});

Test.group('Cookies.remove', function() {
    Test.case('sets the cookie empty and expired at once, with the safe defaults', function() {
        const headers = recordingHeaders();
        Cookies.remove(headers, 'session');
        Assert.equal(headers.appended, [['set-cookie', 'session=; Max-Age=0; Path=/; SameSite=Lax; Secure; HttpOnly']]);
    });

    Test.case('clears at the domain and path it is given', function() {
        const headers = recordingHeaders();
        Cookies.remove(headers, 'session', { domain: 'ahra.ai', path: '/account' });
        Assert.equal(headers.appended, [
            ['set-cookie', 'session=; Domain=ahra.ai; Max-Age=0; Path=/account; SameSite=Lax; Secure; HttpOnly'],
        ]);
    });
});

Test.group('Cookies.encode', function() {
    Test.case('writes every field in Set-Cookie order, byte for byte', function() {
        Assert.equal(
            Cookies.encode({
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
        Assert.equal(Cookies.encode({ name: 'sid', value: 'x' }), 'sid=x');
    });

    Test.case('emits Max-Age=0 (the delete-immediately value)', function() {
        Assert.contains(Cookies.encode({ name: 'sid', value: '', maximumAge: 0 }), 'Max-Age=0');
    });

    Test.case('emits a positive Max-Age', function() {
        Assert.contains(Cookies.encode({ name: 'sid', value: 'x', maximumAge: 3600 }), 'Max-Age=3600');
    });

    Test.case('omits Max-Age when not set', function() {
        Assert.doesNotContain(Cookies.encode({ name: 'sid', value: 'x' }), 'Max-Age');
    });
});
