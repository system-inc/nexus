/*
 * Node's engine for hashing, node:crypto's createHash, which Node's environment, the test's and a simulated one hash
 * with. It makes every algorithm the house names, `RIPEMD-160` and MD5 among them, and answers at once; its
 * asynchronous answer is the same answer as a promise, so code written for every world hashes alike here. Each answer
 * is copied out of Node's Buffer into bytes over their own ArrayBuffer.
 */

// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

// Dependencies - Nexus
import type { HashAdapterInterface, HashAlgorithmType } from '@nexus/source/encoding/hashing/Hash';
import { HashAlgorithms } from '@nexus/source/encoding/hashing/Hash';

// Finishes Node's hash and copies its bytes into a Uint8Array of their own.
function finishedBytes(nativeHash: NodeCrypto.Hash): Uint8Array<ArrayBuffer> {
    return new Uint8Array(nativeHash.digest());
}

// The hash of input under algorithm.
function digestBytes(algorithm: HashAlgorithmType, input: Uint8Array): Uint8Array<ArrayBuffer> {
    const nativeHash = NodeCrypto.createHash(HashAlgorithms[algorithm].openSslName);
    nativeHash.update(input);
    return finishedBytes(nativeHash);
}

export const HashNativeAdapter: HashAdapterInterface = {
    digestBytes,
    digestBytesAsynchronously: async function(algorithm, input) {
        return digestBytes(algorithm, input);
    },
    start: function(algorithm) {
        const nativeHash = NodeCrypto.createHash(HashAlgorithms[algorithm].openSslName);
        return {
            add: function(input) {
                nativeHash.update(input);
            },
            // A copy is finished, so the hash itself stays open for more pieces.
            snapshotBytes: function() {
                return finishedBytes(nativeHash.copy());
            },
            finishBytes: function() {
                return finishedBytes(nativeHash);
            },
        };
    },
};
