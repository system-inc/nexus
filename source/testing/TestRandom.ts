// A test case's randomness: SeededRandom, seeded from the run's seed and the case's path, which also says whether the
// case drew from it, so a failure names the seed only when a draw could have mattered.

// Dependencies - Nexus
import { SeededRandom } from '@nexus/source/numbers/SeededRandom';

export class TestRandom extends SeededRandom {
    // Whether anything has been drawn.
    hasDrawn(): boolean {
        return this.wordsDrawn > 0;
    }
}
