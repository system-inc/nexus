/**
 * A synchronization aid that allows one or more threads to wait until
 * a set of operations being performed in other threads completes.
 */
export class CountdownLatch {
    private count: number;
    private resolveFunction: () => void;
    private promise: Promise<void>;

    constructor(initialCount: number) {
        this.count = initialCount;
        this.resolveFunction = function() {
            // A placeholder until the executor below hands over the real resolve. The executor runs
            // synchronously, so this is never the one called. Written inline rather than borrowed
            // from Function.ts because the coordination primitives import nothing.
        };
        this.promise = new Promise<void>((resolve) => {
            this.resolveFunction = resolve;
        });
        // A latch that starts already satisfied (count <= 0) must resolve
        // immediately — waiting for zero operations completes at once.
        // Otherwise wait() hangs forever: countDown only resolves on the
        // count reaching exactly 0, which a zero/negative start never hits.
        if(this.count <= 0) {
            this.resolveFunction();
        }
    }

    public async wait(): Promise<void> {
        await this.promise;
    }

    public countDown(): void {
        this.count--;

        if(this.count === 0) {
            this.resolveFunction();
        }
    }

    public getCount(): number {
        return this.count;
    }
}
