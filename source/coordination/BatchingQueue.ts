// Dependencies - Nexus
import { StandardError } from '@nexus/source/system/standard-streams/StandardError';
import type { ClockInterface, ClockTimerInterface } from '@nexus/source/time/Clock';
import { currentClock } from '@nexus/source/time/Clock';

/**
 * A queue that batches items and flushes them after a
 * timeout or when the queue reaches a maximum size.
 */
export class BatchingQueue<T> {
    private queue: T[] = [];
    private timer: ClockTimerInterface | null = null;
    private isCanceled = false;

    constructor(
        private timeoutDuration: number,
        private onFlush: (items: T[]) => void | Promise<void>,
        private maximumBatchSize?: number,
        // Where the flush timeout is timed, the clock in effect when the queue is made unless a test passes one.
        private clock: ClockInterface = currentClock(),
    ) {}

    push(item: T): void {
        if(this.isCanceled) return;

        this.queue.push(item);

        if(this.maximumBatchSize && this.queue.length >= this.maximumBatchSize) {
            this.flush();
            return;
        }

        this.resetTimeout();
    }

    flush(): void {
        if(this.queue.length === 0) return;
        const itemsToProcess = [...this.queue];
        this.queue = [];
        this.clearTimeout();
        const result = this.onFlush(itemsToProcess);
        // The callback may be async; surface a rejection that the
        // callback didn't handle itself instead of letting it become an
        // unhandled promise rejection.
        if(result instanceof Promise) {
            result.catch(function(error: unknown) {
                StandardError.writeValues('[BatchingQueue] onFlush rejected:', error);
            });
        }
    }

    cancel(): void {
        this.clearTimeout();
        this.queue = [];
        this.isCanceled = true;
    }

    reset(): void {
        this.isCanceled = false;
    }

    private resetTimeout(): void {
        this.clearTimeout();
        this.timer = this.clock.schedule(() => {
            this.flush();
        }, this.timeoutDuration);
    }

    private clearTimeout(): void {
        if(this.timer) {
            this.timer.cancel();
            this.timer = null;
        }
    }
}
