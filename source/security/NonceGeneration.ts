// Dependencies - Nexus
import { bytesToHex } from '@nexus/source/encoding/ByteEncoding';
import { randomBytes } from '@nexus/source/security/Random';
import { NativeRandom } from '@nexus/source/security/random/NativeRandom';

// Sixteen bytes as hexadecimal, from the platform's cryptographic source always, never the random in effect, since a
// nonce someone could predict is no nonce.
export function generateNonce(): string {
    return bytesToHex(randomBytes(16, NativeRandom.fillBytes));
}
