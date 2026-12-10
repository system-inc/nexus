/*
 * The platform's cryptographic source, Web Crypto's getRandomValues, which Node, browsers and Workers all provide: the
 * random every draw in Random.ts takes from outside every run of runWithRandom, and the one a key, an initialization
 * vector or a nonce always draws from, whatever random is in effect.
 */

// Dependencies - Nexus
import type { RandomAdapterInterface } from '@nexus/source/security/Random';

// Web Crypto accepts at most 65,536 bytes in one draw, so a larger fill is drawn in pieces of this many.
const maximumBytesPerDraw = 65_536;
const maximumWordsPerDraw = maximumBytesPerDraw / Uint32Array.BYTES_PER_ELEMENT;

export const RandomNativeAdapter: RandomAdapterInterface = {
    fillBytes: function(bytes) {
        for(let offset = 0; offset < bytes.length; offset += maximumBytesPerDraw) {
            globalThis.crypto.getRandomValues(bytes.subarray(offset, offset + maximumBytesPerDraw));
        }
    },
    fillWords: function(words) {
        for(let offset = 0; offset < words.length; offset += maximumWordsPerDraw) {
            globalThis.crypto.getRandomValues(words.subarray(offset, offset + maximumWordsPerDraw));
        }
    },
};
