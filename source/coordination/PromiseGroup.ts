// Dependencies - Nexus
import { StandardError } from '@nexus/source/system/standard-streams/StandardError';

/**
 * A group of promises that when awaited returns when the first
 * promise in the group resolves.
 */
export class PromiseGroup<T> {
    private promises = new Set<Promise<T>>();
    private waiting: {
        resolve: (value: T) => void;
        reject: (reason?: unknown) => void;
    }[] = [];

    constructor(
        // Where a member's rejection is reported. Default console.error; a test passes one that keeps what it is told.
        private readonly errorOutput: (message: string, error: unknown) => void = function(message, error) {
            StandardError.writeValues(message, error);
        },
    ) {}

    get size(): number {
        return this.promises.size;
    }

    add(promise: Promise<T>): void {
        this.promises.add(promise);

        promise
            .then((result) => {
                this.promises.delete(promise);
                const waiter = this.waiting.shift();
                if(waiter) {
                    waiter.resolve(result);
                }
            })
            .catch((error: unknown) => {
                this.errorOutput('PromiseGroup: unexpected error in Promise:', error);
                this.promises.delete(promise);
                const waiter = this.waiting.shift();
                if(waiter) {
                    waiter.reject(error);
                }
            });
    }

    next(): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            if(this.promises.size === 0) {
                reject(new Error('No promises in group'));
                return;
            }

            this.waiting.push({ resolve, reject });
        });
    }
}
