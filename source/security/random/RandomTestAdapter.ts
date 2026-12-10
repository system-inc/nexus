// A test case's randomness: RandomSeededAdapter, seeded from the run's seed and the case's path, which also says whether the
// case drew from it, so a failure names the seed only when a draw could have mattered.

// Dependencies - Nexus
import { RandomSeededAdapter } from '@nexus/source/security/random/RandomSeededAdapter';

export class RandomTestAdapter extends RandomSeededAdapter {
    // Whether anything has been drawn.
    hasDrawn(): boolean {
        return this.wordsDrawn > 0;
    }
}
