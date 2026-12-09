// Dependencies - Nexus
import { bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import {
    getCookie,
    getEncryptedCookie,
    normalizeCookieDomain,
    secureCookieOptions,
    SetCookie,
} from '@nexus/source/protocols/http/Cookie';
import { encryptData } from '@nexus/source/security/cryptography/Encryption';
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

Test.group('Cookie', function() {
    Test.case('reads a cookie by name through the parser', function() {
        Assert.equal(getCookie({ count: '7' }, 'count', parseNumber), 7);
    });

    Test.case('answers undefined for no cookies, a missing cookie, or a value the parser cannot read', function() {
        Assert.equal(getCookie(undefined, 'count', parseNumber), undefined);
        Assert.equal(getCookie({ other: '7' }, 'count', parseNumber), undefined);
        Assert.equal(getCookie({ count: 'seven' }, 'count', parseNumber), undefined);
    });

    Test.case('decrypts an encrypted cookie with the key provider, then reads it through the parser', async function() {
        const keyProvider = testKeyProvider();
        const encrypted = await encryptData('42', keyProvider, 'device');
        Assert.equal(await getEncryptedCookie({ device: encrypted }, 'device', parseNumber, keyProvider, 'device'), 42);
    });

    Test.case('answers undefined for an encrypted cookie that is absent', async function() {
        const keyProvider = testKeyProvider();
        Assert.equal(await getEncryptedCookie(undefined, 'device', parseNumber, keyProvider), undefined);
        Assert.equal(await getEncryptedCookie({}, 'device', parseNumber, keyProvider), undefined);
    });
});

Test.group('normalizeCookieDomain', function() {
    Test.case('writes a domain with its leading dot, once, so the cookie reaches every subdomain', function() {
        Assert.equal(normalizeCookieDomain('ahra.ai'), '.ahra.ai');
        Assert.equal(normalizeCookieDomain('.ahra.ai'), '.ahra.ai');
        Assert.equal(normalizeCookieDomain('  ahra.ai '), '.ahra.ai');
    });

    Test.case('answers no domain for none', function() {
        Assert.equal(normalizeCookieDomain(undefined), undefined);
        Assert.equal(normalizeCookieDomain(''), undefined);
    });
});

Test.group('secureCookieOptions', function() {
    Test.case('sets a secure cookie for the whole site, over HTTPS alone, across sites, unread by scripts', function() {
        Assert.equal(
            secureCookieOptions({ name: 'session', value: 'v', maximumAge: 60, domain: 'ahra.ai', partitioned: true }),
            {
                name: 'session',
                value: 'v',
                maximumAge: 60,
                secure: true,
                sameSite: 'None',
                httpOnly: true,
                partitioned: true,
                domain: '.ahra.ai',
                path: '/',
            },
        );
    });
});

Test.group('SetCookie.toString', function() {
    Test.case('emits Max-Age=0 (the delete-immediately value)', function() {
        const cookie = new SetCookie({ name: 'sid', value: '', maximumAge: 0 });
        Assert.contains(cookie.toString(), 'Max-Age=0');
    });

    Test.case('emits a positive Max-Age', function() {
        const cookie = new SetCookie({ name: 'sid', value: 'x', maximumAge: 3600 });
        Assert.contains(cookie.toString(), 'Max-Age=3600');
    });

    Test.case('omits Max-Age when not set', function() {
        const cookie = new SetCookie({ name: 'sid', value: 'x' });
        Assert.doesNotContain(cookie.toString(), 'Max-Age');
    });
});
