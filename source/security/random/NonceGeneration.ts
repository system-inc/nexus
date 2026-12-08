// Dependencies - Nexus
import { bytesToHex } from '@nexus/source/encoding/ByteEncoding';
import { randomBytes } from '@nexus/source/security/random/Random';

export function generateNonce(): string {
    return bytesToHex(randomBytes(16));
}
