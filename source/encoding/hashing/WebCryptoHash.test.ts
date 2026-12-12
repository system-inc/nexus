// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { hash } from '@nexus/source/encoding/hashing/Hash';
import type { HashEncodingType } from '@nexus/source/encoding/hashing/HashOptions';
import {
    hashAsynchronously,
    hashBytesAsynchronously,
    type WebCryptoHashAlgorithmType,
} from '@nexus/source/encoding/hashing/WebCryptoHash';
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { builtinImportsReachedFrom, builtinImportText } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..', '..');

// Bytes no text spells, the same on every run: each byte a step of 31 from the one before.
const steppedBytes = Uint8Array.from({ length: 1_000 }, function(unused, index) {
    return (index * 31 + 7) % 256;
});

/*
 * The hashes of "abc" are the examples `FIPS 180-4` publishes for SHA-256, SHA-1 and SHA-512, the same Hash.test.ts
 * holds Hash.ts to.
 */
interface KnownHashRowInterface {
    readonly name: string;
    readonly algorithm: WebCryptoHashAlgorithmType;
    readonly hex: string;
}

Test.table<KnownHashRowInterface>(
    'a hash of abc matches its standard',
    [
        {
            name: 'SHA-256',
            algorithm: 'Sha256',
            hex: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
        },
        { name: 'SHA-1', algorithm: 'Sha1', hex: 'a9993e364706816aba3e25717850c26c9cd0d89d' },
        {
            name: 'SHA-512',
            algorithm: 'Sha512',
            hex:
                'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a' +
                '2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
        },
    ],
    async function(testContext, row) {
        Assert.equal(await hashAsynchronously('abc', { algorithm: row.algorithm }), row.hex);
        // Text is its UTF-8 bytes, so the bytes hash the same.
        Assert.equal(await hashAsynchronously(utf8ToBytes('abc'), { algorithm: row.algorithm }), row.hex);
    },
);

Test.case('a hash is SHA-256 in lowercase hex unless asked otherwise', async function() {
    Assert.equal(await hashAsynchronously('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    Assert.equal(await hashAsynchronously(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

interface SameAsHashRowInterface {
    readonly name: string;
    readonly algorithm: WebCryptoHashAlgorithmType;
    readonly encoding: HashEncodingType;
    readonly lengthInCharacters?: number;
}

Test.table<SameAsHashRowInterface>(
    'a hash equals the one Hash.ts makes of the same, in every spelling and length',
    [
        { name: 'SHA-256 in hex', algorithm: 'Sha256', encoding: 'Hex' },
        { name: 'SHA-256 in base64', algorithm: 'Sha256', encoding: 'Base64' },
        { name: 'SHA-256 in base64url, cut to 16', algorithm: 'Sha256', encoding: 'Base64Url', lengthInCharacters: 16 },
        { name: 'SHA-512 in base64url', algorithm: 'Sha512', encoding: 'Base64Url' },
        { name: 'SHA-1 in hex, cut to 12', algorithm: 'Sha1', encoding: 'Hex', lengthInCharacters: 12 },
    ],
    async function(testContext, row) {
        const options = {
            algorithm: row.algorithm,
            encoding: row.encoding,
            lengthInCharacters: row.lengthInCharacters,
        };
        Assert.equal(await hashAsynchronously(steppedBytes, options), hash(steppedBytes, options));
        Assert.equal(
            await hashAsynchronously('the house hashes alike', options),
            hash('the house hashes alike', options),
        );
    },
);

Test.case('bytes are hashed as the view shows them, not the whole buffer behind it', async function() {
    const view = steppedBytes.subarray(100, 300);
    Assert.equal(await hashAsynchronously(view), hash(view));
    Assert.equal(await hashAsynchronously(view), hash(Uint8Array.from(view)));
});

Test.case('bytes over a shared buffer, which Web Crypto refuses, are hashed from a copy', async function() {
    const shared = new Uint8Array(new SharedArrayBuffer(steppedBytes.length));
    shared.set(steppedBytes);
    Assert.equal(await hashAsynchronously(shared), hash(steppedBytes));
});

Test.case('hashBytesAsynchronously answers the hash itself, as plain bytes of their own', async function() {
    const bytes = await hashBytesAsynchronously('abc', { algorithm: 'Sha1' });
    Assert.equal(bytes.length, 20);
    Assert.equal(bytes[0], 0xa9);
    Assert.true(bytes.buffer.byteLength === 20, 'the bytes are not a view into a larger pool');
});

Test.case('a length the hash cannot be cut to rejects as a bug', async function() {
    await Assert.rejects(hashAsynchronously('abc', { lengthInCharacters: 65 }), {
        name: 'RangeError',
        message: /hashAsynchronously takes a lengthInCharacters/,
    });
});

Test.case('loads no module built into Node, so a Worker lacking Node compatibility loads it', function() {
    Assert.empty(
        builtinImportsReachedFrom(nexusRoot, 'source/encoding/hashing/WebCryptoHash.ts').map(builtinImportText),
        'WebCryptoHash.ts is the hash for where Node is not, so nothing it loads may load a module built into Node',
    );
});
