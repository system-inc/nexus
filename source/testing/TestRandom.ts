// Randomness a test case can replay: every draw follows from one seed, so a case that failed on a draw fails the same
// way when its seed is given back. It is for choosing test inputs, never for anything secret. Its draws fit the seams
// nexus's own random functions take (RandomByteSourceType, RandomWordSourceType), and next fits code that takes
// `() => number` in place of Math.random.

// Dependencies - Nexus
import type { RandomByteSourceType, RandomWordSourceType } from '@nexus/source/security/random/Random';

// A 32-bit hash of text, FNV-1a, to turn a seed and a case's name into the case's own seed.
export function testRandomHash(text: string): number {
    let hash = 0x81_1c_9d_c5;
    for(let index = 0; index < text.length; index++) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 0x01_00_01_93) >>> 0;
    }
    return hash >>> 0;
}

// One step of SplitMix32, which spreads a seed into the generator's four words so nearby seeds draw unrelated values.
// It answers the next value of the walk and the word mixed from it; the walk goes on from that value.
interface SplitMix32StepInterface {
    readonly value: number;
    readonly mix: number;
}

function splitMix32(value: number): SplitMix32StepInterface {
    const nextValue = (value + 0x9e_37_79_b9) >>> 0;
    let mixed = nextValue;
    mixed = Math.imul(mixed ^ (mixed >>> 16), 0x85_eb_ca_6b) >>> 0;
    mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2_b2_ae_35) >>> 0;
    return { value: nextValue, mix: (mixed ^ (mixed >>> 16)) >>> 0 };
}

// Rotates the 32 bits of a word left by count places.
function rotateLeft(word: number, count: number): number {
    return ((word << count) | (word >>> (32 - count))) >>> 0;
}

// xoshiro128**: small, fast, and the same draws on every machine, from a seed of 32 bits.
export class TestRandom {
    readonly seed: number;
    private readonly words: Uint32Array;
    private drawn = false;

    constructor(seed: number) {
        if(!Number.isInteger(seed) || seed < 0 || seed > 0xff_ff_ff_ff) {
            throw new RangeError(`a test's random seed is a whole number from 0 to 4294967295, not ${String(seed)}`);
        }
        this.seed = seed;
        const first = splitMix32(seed);
        const second = splitMix32(first.value);
        const third = splitMix32(second.value);
        const fourth = splitMix32(third.value);
        this.words = new Uint32Array([first.mix, second.mix, third.mix, fourth.mix]);
    }

    // Whether anything has been drawn, so a failure says the seed only when a draw could have mattered.
    hasDrawn(): boolean {
        return this.drawn;
    }

    // The next 32 random bits, as a whole number from 0 to 4294967295.
    readonly nextWord = (): number => {
        this.drawn = true;
        const first = this.words[0] ?? 0;
        const second = this.words[1] ?? 0;
        const third = this.words[2] ?? 0;
        const fourth = this.words[3] ?? 0;
        const result = Math.imul(rotateLeft(Math.imul(second, 5) >>> 0, 7), 9) >>> 0;
        const shifted = (second << 9) >>> 0;
        const nextThird = (third ^ first) >>> 0;
        const nextFourth = (fourth ^ second) >>> 0;
        this.words[1] = (second ^ nextThird) >>> 0;
        this.words[0] = (first ^ nextFourth) >>> 0;
        this.words[2] = (nextThird ^ shifted) >>> 0;
        this.words[3] = rotateLeft(nextFourth, 11);
        return result;
    };

    // A number from 0 up to but not including 1, as Math.random answers, so it can stand in for it.
    readonly next = (): number => this.nextWord() / 0x1_00_00_00_00;

    // A whole number from 0 up to but not including count, every one equally likely.
    readonly integerBelow = (count: number): number => {
        if(!Number.isInteger(count) || count < 1 || count > 0x1_00_00_00_00) {
            throw new RangeError(`integerBelow takes a whole count from 1 to 4294967296, not ${String(count)}`);
        }
        // Draws past the last whole multiple of count are drawn again, so no value is favored.
        const limit = 0x1_00_00_00_00 - (0x1_00_00_00_00 % count);
        for(;;) {
            const word = this.nextWord();
            if(word < limit) {
                return word % count;
            }
        }
    };

    // One of the items, every one equally likely.
    readonly pick = <Item>(items: readonly Item[]): Item => {
        const item = items[this.integerBelow(items.length)];
        if(item === undefined) {
            throw new RangeError('pick takes at least one item');
        }
        return item;
    };

    // Fills the bytes with random ones, in the shape nexus's random functions take as their byte source.
    readonly fillBytes: RandomByteSourceType = (bytes): void => {
        for(let index = 0; index < bytes.length; index++) {
            bytes[index] = this.nextWord() & 0xff;
        }
    };

    // Fills the words with random ones, in the shape nexus's random functions take as their word source.
    readonly fillWords: RandomWordSourceType = (words): void => {
        for(let index = 0; index < words.length; index++) {
            words[index] = this.nextWord();
        }
    };
}
