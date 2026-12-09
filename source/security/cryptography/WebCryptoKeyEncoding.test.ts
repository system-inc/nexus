// Dependencies - Nexus
import { base64ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { exportKey } from '@nexus/source/security/cryptography/WebCryptoKeyEncoding';
import { newAesKey } from '@nexus/source/security/cryptography/encryption/AesGcm';
import { generateEcdhP256KeyPair } from '@nexus/source/security/cryptography/key-agreement/EcdhP256';
import { Test } from '@nexus/source/testing/Test';

Test.group('exportKey', function() {
    Test.case('exports public key in SPKI format', async function() {
        const keyPair = await generateEcdhP256KeyPair();
        const exported = await exportKey(keyPair.publicKey);

        Assert.equal(typeof exported, 'string');
        Assert.true(exported.length > 0);
        // Base64 encoded string should be valid
        base64ToBytes(exported);
    });

    Test.case('exports private key in PKCS8 format', async function() {
        const keyPair = await generateEcdhP256KeyPair();
        const exported = await exportKey(keyPair.privateKey);

        Assert.equal(typeof exported, 'string');
        Assert.true(exported.length > 0);
        base64ToBytes(exported);
    });

    Test.case('exports AES key in raw format', async function() {
        const key = await newAesKey();
        const exported = await exportKey(key);

        Assert.equal(typeof exported, 'string');
        Assert.true(exported.length > 0);
        base64ToBytes(exported);
    });
});
