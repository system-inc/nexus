// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';

// A synchronization primitive that can be used to limit the number of concurrent operations.
export class CountingSemaphore {
    private count: number;
    private queue: (() => void)[] = [];

    constructor(initialCount: number) {
        // A release hands its slot straight to a waiter without paying back a debt, so a negative count would let
        // acquirers through early. Refused here rather than given a meaning no caller needs.
        Assert.atLeast(initialCount, 0, 'a semaphore starts with no fewer than zero slots');
        this.count = initialCount;
    }

    public async acquire(): Promise<void> {
        if(this.count > 0) {
            this.count--;
            return;
        }

        await new Promise<void>((resolve) => {
            this.queue.push(resolve);
        });
    }

    public release(): void {
        if(this.queue.length > 0) {
            // A waiting task takes the slot instead of incrementing the count
            const nextTask = this.queue.shift();
            nextTask?.();
        }
        else {
            // Only increment if there are no waiting tasks
            this.count++;
        }
    }

    public getCount(): number {
        return this.count;
    }
}
