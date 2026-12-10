/*
 * A class to measure different time intervals. It reads elapsed time on the clock in effect,
 * Clock.elapsedInMilliseconds (see Clock.ts), never the wall clock, which can step backward under it: outside every run
 * that is the machine's monotonic time, and work handed a clock of its own is measured on that clock.
 */

// Dependencies - Nexus
import { Clock } from '@nexus/source/time/Clock';

export class StopWatch {
    private startTime = 0;
    private stopTime = 0;
    private splits: { name: string; time: number }[] = [];
    private lastSplit = 'end';

    /**
     * Creates a new instance of a StopWatch.
     * @param startTimeInMilliseconds Optional start time for the StopWatch.
     */
    constructor(startTimeInMilliseconds?: number) {
        if(startTimeInMilliseconds) {
            this.startTime = startTimeInMilliseconds;
        }
    }

    /**
     * Starts the StopWatch.
     * This method isn't required if you pass in a start time in the constructor.
     * You can optionally pass in a start time to override the current start time.
     */
    start(startTimeInMilliseconds?: number) {
        this.startTime = startTimeInMilliseconds ?? Clock.elapsedInMilliseconds();
    }

    /**
     * Stops the StopWatch.
     * You can optionally pass in a stop time to override the current stop time.
     */
    stop(name: string, stopTimeInMilliseconds?: number) {
        this.lastSplit = name;
        this.stopTime = stopTimeInMilliseconds ?? Clock.elapsedInMilliseconds();
    }

    /**
     * Adds a split to the StopWatch.
     * @param name The name of the split.
     * @param timeInMilliseconds An optional time to override the current time.
     */
    split(name: string, timeInMilliseconds: number = Clock.elapsedInMilliseconds()): void {
        this.splits.push({ name, time: timeInMilliseconds });
    }

    /**
     * Get the duration of a split by comparing it to the previous split.
     * @param name The name of the split.
     */
    splitDurationInMilliseconds(name: string): number {
        const splitIndex = this.splits.findIndex((split) => split.name === name);
        const split = this.splits[splitIndex];
        if(!split) {
            throw new Error(`No split named '${name}'.`);
        }
        // Duration is measured from the immediately preceding split (or the
        // start time for the first split). `at(-1)` on index 0 would wrap to the
        // end of the array, so the first split is handled before indexing back.
        const previousSplit = splitIndex === 0 ? undefined : this.splits[splitIndex - 1];
        const previousTime = previousSplit ? previousSplit.time : this.startTime;
        return split.time - previousTime;
    }

    /**
     * Get the duration between two splits.
     *
     * @param startSplit The name of the start split.
     * @param endSplit The name of the end split.
     */
    durationBetweenSplitsInMilliseconds(startSplit: string, endSplit: string): number {
        // The last split matching each name wins, which is what the original
        // index scan did by overwriting as it went.
        let startTime = this.splits[0]?.time ?? this.startTime;
        let endTime = startTime;
        for(const split of this.splits) {
            if(split.name === startSplit) {
                startTime = split.time;
            }
            if(split.name === endSplit) {
                endTime = split.time;
            }
        }
        return endTime - startTime;
    }

    /**
     * Get the total elapsed time to a split.
     * @param name The name of the split.
     */
    elapsedToSplitInMilliseconds(name: string): number {
        const split = this.splits.find((candidate) => candidate.name === name);
        return split ? split.time - this.startTime : 0;
    }

    // Milliseconds from the most recent start to the current instant, read as elapsed time on the clock in effect.
    elapsedSinceStartInMilliseconds(): number {
        return Clock.elapsedInMilliseconds() - this.startTime;
    }

    // Milliseconds from the most recent start to the recorded stop.
    elapsedAtStopInMilliseconds(): number {
        return this.stopTime - this.startTime;
    }

    toString(): string {
        let result = 'StopWatch {\n';
        // Each split is measured against the one before it, so the previous time
        // is carried forward rather than looked up again by index.
        let previousTime = this.startTime;
        for(const split of this.splits) {
            result += `    ${split.name}: ${split.time - previousTime} ms\n`;
            previousTime = split.time;
        }
        result += `    ${this.lastSplit}: ${this.stopTime - previousTime} ms\n`;
        result += `} Total Duration: ${this.stopTime - this.startTime} ms\n`;
        return result;
    }
}

/**
 * Measures how long a synchronous callback takes, returning the rounded elapsed milliseconds alongside
 * whatever the callback returned.
 *
 * The tuple is the point. A timing helper that returns only the duration forces the caller to hoist a
 * variable and assign to it inside the callback, so a "just add timing" edit ends up restructuring the
 * code it set out to measure.
 *
 * @example
 * const [elapsedMilliseconds, files] = measureElapsedMilliseconds(() => getChangedFiles(root));
 */
export function measureElapsedMilliseconds<ReturnValue>(callbackFunction: () => ReturnValue): [number, ReturnValue] {
    const startInMilliseconds = Clock.elapsedInMilliseconds();
    const result = callbackFunction();
    return [Math.round(Clock.elapsedInMilliseconds() - startInMilliseconds), result];
}
