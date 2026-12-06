// What a benchmark's body loops on, handed to it by Test.benchmark in Test.ts.

// How long a timed benchmark loops for.
const benchmarkMilliseconds = 1000;

/*
 * What a benchmark's body loops on: `while(benchmark.loop()) { ... }`, as Go's b.Loop. In an ordinary run it loops once,
 * so the benchmark is held to running at all; in a run with NEXUS_TEST_BENCHMARK=1 (the runner's --benchmark) it loops
 * for about a second and the case's report says how long one loop took.
 */
export class TestBenchmark {
    private readonly timing: boolean;
    private loops = 0;
    private startedAt: number | undefined;
    private endedAt: number | undefined;

    constructor(timing: boolean) {
        this.timing = timing;
    }

    // Whether to run the body once more: the first call starts the clock, and the last stops it.
    loop(): boolean {
        const now = performance.now();
        this.startedAt ??= now;
        const goOn = this.timing ? now - this.startedAt < benchmarkMilliseconds || this.loops === 0 : this.loops === 0;
        if(goOn) {
            this.loops++;
        }
        else {
            this.endedAt ??= now;
        }
        return goOn;
    }

    // What one loop took, in words, or undefined when the body never finished looping.
    said(): string | undefined {
        if(this.startedAt === undefined || this.endedAt === undefined || this.loops === 0) {
            return undefined;
        }
        const nanoseconds = ((this.endedAt - this.startedAt) * 1_000_000) / this.loops;
        return `${String(this.loops)} loops, ${nanoseconds.toFixed(0)} ns a loop`;
    }
}
