// Shared reference inputs for the whole-buffer and streaming codecs.
// Dependencies - Nexus
import type { RandomTestAdapter } from '@nexus/source/security/random/RandomTestAdapter';

// Text that compresses well, long enough to span more than one of zlib's pieces of output.
export const RepeatedCompressionText = 'the quick brown fox jumps over the lazy dog. '.repeat(2_000);

// Words drawn from the case's randomness out of a few dozen, text whose repeats lie far apart and vary, where a higher
// level finds more of them than a lower one; a text that only repeats one sentence is as small at every level.
export function wordyText(random: RandomTestAdapter): string {
    const words = 'amber birch cedar delta ember fable grove harbor island jasper kettle lantern meadow north orchard'
        .split(' ')
        .flatMap(function(word) {
            return [word, `${word}s`, `${word}ed`];
        });
    return Array.from({ length: 40_000 }, function() {
        return random.pick(words);
    }).join(' ');
}

// The same bytes with one byte in the middle flipped, so a checksum or the data itself no longer holds.
export function damaged(bytes: Uint8Array): Uint8Array {
    const copy = bytes.slice();
    const middle = Math.floor(copy.length / 2);
    copy[middle] = (copy[middle] ?? 0) ^ 0xff;
    return copy;
}
