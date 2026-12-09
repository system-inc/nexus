// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

// A parsed X.509 certificate. Its subject and extended key usages describe the signer; callers decide which to trust.
export class X509Certificate {
    private readonly certificate: NodeCrypto.X509Certificate;

    constructor(encoded: string | Uint8Array) {
        this.certificate = new NodeCrypto.X509Certificate(encoded);
    }

    get der(): Uint8Array {
        return new Uint8Array(this.certificate.raw);
    }

    get subject(): string {
        return this.certificate.subject;
    }

    get extendedKeyUsage(): readonly string[] {
        return this.certificate.keyUsage ?? [];
    }

    get validFromInMilliseconds(): number {
        return this.certificate.validFromDate.getTime();
    }

    get validToInMilliseconds(): number {
        return this.certificate.validToDate.getTime();
    }

    matchesPrivateKey(privateKeyPem: string): boolean {
        return this.certificate.checkPrivateKey(NodeCrypto.createPrivateKey(privateKeyPem));
    }
}
