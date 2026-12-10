// What a benchmark's body loops on, handed to it by Test.benchmark in Test.ts.

// Dependencies - Nexus
import { StopWatch } from '@nexus/source/time/StopWatch';

// How long a timed benchmark loops for.
const benchmarkDurationInMilliseconds = 1000;

/*
 * What a benchmark's body loops on: `while(benchmark.loop()) { ... }`, as Go's b.Loop. In an ordinary run it loops once,
 * so the benchmark is held to running at all; in a run with NEXUS_TEST_BENCHMARK=1 (the runner's --benchmark) it loops
 * for about a second and the case's report says how long one loop took.
 */
export class TestBenchmark {
    private readonly timing: boolean;
    private loops = 0;
    private readonly stopWatch = new StopWatch();
    private elapsedInMilliseconds: number | undefined;

    constructor(timing: boolean) {
        this.timing = timing;
    }

    // Whether to run the body once more: the first call starts the clock, and the last stops it.
    loop(): boolean {
        if(this.loops === 0) {
            this.stopWatch.start();
        }
        else {
            const elapsedInMilliseconds = this.stopWatch.elapsedSinceStartInMilliseconds();
            if(!this.timing || elapsedInMilliseconds >= benchmarkDurationInMilliseconds) {
                this.elapsedInMilliseconds ??= elapsedInMilliseconds;
                return false;
            }
        }
        this.loops++;
        return true;
    }

    // What one loop took, in words, or undefined when the body never finished looping.
    said(): string | undefined {
        if(this.elapsedInMilliseconds === undefined) {
            return undefined;
        }
        const nanoseconds = (this.elapsedInMilliseconds * 1_000_000) / this.loops;
        return `${String(this.loops)} loops, ${nanoseconds.toFixed(0)} ns a loop`;
    }
}
