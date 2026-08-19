// A class to measure different time intervals.
export class StopWatch {
    private startTime: number = 0;
    private stopTime: number = 0;
    private splits: { name: string; time: number }[] = [];
    private lastSplit: string = 'end';

    /**
     * Creates a new instance of a StopWatch.
     * @param startTime Optional start time for the StopWatch.
     */
    constructor(startTime?: number) {
        if(startTime) {
            this.startTime = startTime;
        }
    }

    /**
     * Starts the StopWatch.
     * This method isn't required if you pass in a start time in the constructor.
     * You can optionally pass in a start time to override the current start time.
     */
    start(startTime?: number) {
        if(!startTime) {
            this.startTime = performance.now();
        }
        else {
            this.startTime = startTime;
        }
    }

    /**
     * Stops the StopWatch.
     * You can optionally pass in a stop time to override the current stop time.
     */
    stop(name: string, stopTime?: number) {
        this.lastSplit = name;
        if(!stopTime) {
            this.stopTime = performance.now();
        }
        else {
            this.stopTime = stopTime;
        }
    }

    /**
     * Adds a split to the StopWatch.
     * @param name The name of the split.
     * @param time An optional time to override the current time.
     */
    split(name: string, time: number = performance.now()): void {
        this.splits.push({ name, time });
    }

    /**
     * Get the duration of a split by comparing it to the previous split.
     * @param name The name of the split.
     */
    getSplitDuration(name: string): number {
        const splitIndex = this.splits.findIndex((split) => split.name === name);
        if(splitIndex === -1) {
            throw new Error(`No split named '${name}'.`);
        }
        // Duration is measured from the immediately preceding split (or the
        // start time for the first split)
        const previousTime = splitIndex === 0 ? this.startTime : this.splits[splitIndex - 1].time;
        return this.splits[splitIndex].time - previousTime;
    }

    /**
     * Get the duration between two splits.
     *
     * @param startSplit The name of the start split.
     * @param endSplit The name of the end split.
     */
    getDurationBetweenSplits(startSplit: string, endSplit: string): number {
        let startSplitIndex = 0;
        let endSplitIndex = 0;
        for(let splitIndex = 0; splitIndex < this.splits.length; splitIndex++) {
            if(this.splits[splitIndex].name === startSplit) {
                startSplitIndex = splitIndex;
            }
            if(this.splits[splitIndex].name === endSplit) {
                endSplitIndex = splitIndex;
            }
        }
        return this.splits[endSplitIndex].time - this.splits[startSplitIndex].time;
    }

    /**
     * Get the total elapsed time to a split.
     * @param name The name of the split.
     */
    getElapsedTimeToSplit(name: string): number {
        for(let splitIndex = 0; splitIndex < this.splits.length; splitIndex++) {
            if(this.splits[splitIndex].name === name) {
                return this.splits[splitIndex].time - this.startTime;
            }
        }
        return 0;
    }

    // Get the total elapsed time.
    getTotalElapsedTime(): number {
        return this.stopTime - this.startTime;
    }

    toString(): string {
        let result = 'StopWatch {\n';
        for(let splitIndex = 0; splitIndex < this.splits.length; splitIndex++) {
            const split = this.splits[splitIndex];
            if(splitIndex === 0) {
                result += `    ${split.name}: ${split.time - this.startTime} ms\n`;
            }
            else if(splitIndex <= this.splits.length - 1) {
                result += `    ${split.name}: ${split.time - this.splits[splitIndex - 1].time} ms\n`;
            }
        }
        result += `    ${this.lastSplit}: ${this.stopTime - this.splits[this.splits.length - 1].time} ms\n`;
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
    const startedAt = performance.now();
    const result = callbackFunction();
    return [Math.round(performance.now() - startedAt), result];
}
