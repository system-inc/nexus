// Dependencies - Nexus
import { bytesToHex } from '@nexus/source/encoding/ByteEncoding';
import { Random } from '@nexus/source/security/Random';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';

// Sixteen bytes as hexadecimal, from the platform's cryptographic source always, never the random in effect, since a
// nonce someone could predict is no nonce.
export function generateNonce(): string {
    return bytesToHex(Random.bytes(16, RandomNativeAdapter.fillBytes));
}
