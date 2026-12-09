// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

// The RSA PKCS#1 v1.5 SHA-256 signature used by RS256. Keep the parsed key for repeated signatures.
export function rsaSha256Signer(privateKeyPem: string): (bytes: Uint8Array) => Uint8Array {
    const privateKey = NodeCrypto.createPrivateKey(privateKeyPem);
    if(privateKey.asymmetricKeyType !== 'rsa') throw new Error('RS256 requires an RSA private key');
    return function(bytes) {
        return NodeCrypto.sign('sha256', bytes, privateKey);
    };
}

export class RsaSha256Verifier {
    private readonly key: NodeCrypto.KeyObject;
    readonly modulusLengthInBits: number;

    constructor(modulusBase64Url: string, exponentBase64Url: string) {
        this.key = NodeCrypto.createPublicKey({
            key: { kty: 'RSA', n: modulusBase64Url, e: exponentBase64Url },
            format: 'jwk',
        });
        this.modulusLengthInBits = this.key.asymmetricKeyDetails?.modulusLength ?? 0;
    }

    verify(bytes: Uint8Array, signature: Uint8Array): boolean {
        return NodeCrypto.verify('sha256', bytes, this.key, signature);
    }
}
