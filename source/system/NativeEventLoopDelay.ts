// Dependencies - Node
import * as NodePerfHooks from 'node:perf_hooks';

// Samples include the timer resolution. Reset begins a new observation period and stop releases the timer.
export interface EventLoopDelaySamplerInterface {
    readonly count: number;
    readonly maximumInMilliseconds: number;
    readonly percentileInMilliseconds: (percentile: number) => number;
    readonly reset: () => void;
    readonly stop: () => void;
}

export function startEventLoopDelaySampler(resolutionInMilliseconds: number): EventLoopDelaySamplerInterface {
    const histogram = NodePerfHooks.monitorEventLoopDelay({ resolution: resolutionInMilliseconds });
    histogram.enable();
    return {
        get count() {
            return histogram.count;
        },
        get maximumInMilliseconds() {
            return histogram.max / 1_000_000;
        },
        percentileInMilliseconds(percentile) {
            return histogram.percentile(percentile) / 1_000_000;
        },
        reset() {
            histogram.reset();
        },
        stop() {
            histogram.disable();
        },
    };
}
