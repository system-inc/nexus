// A barrier that waits for a set of promises to settle.
export class PromiseBarrier {
    private promises = new Set<Promise<unknown>>();
    private resolveCallback?: () => void;
    private settled = false;

    get size(): number {
        return this.promises.size;
    }

    add<T>(promise: Promise<T>): void {
        if(this.settled) {
            throw new Error('Cannot add promises after wait() has resolved');
        }

        this.promises.add(promise);

        // The original promise is observed by the caller; this chain only
        // runs the barrier-internal cleanup. Swallow rejections on the
        // chain itself so a rejected member doesn't surface twice (once
        // to the caller, once as an unhandled rejection here).
        promise
            .finally(() => {
                this.promises.delete(promise);
                if(this.promises.size === 0 && this.resolveCallback) {
                    this.settled = true;
                    this.resolveCallback();
                }
            })
            .catch(function() {
                // Swallowed on purpose, for the reason above
            });
    }

    /*
     * Returns a promise on both paths rather than leaning on `async` to wrap the early one. The
     * contract is unchanged, and callers that reach for `.then` still get a real promise; the
     * keyword was only papering over a bare `return` in the already-settled case.
     */
    wait(): Promise<void> {
        if(this.promises.size === 0) {
            return Promise.resolve();
        }

        return new Promise<void>((resolve) => {
            this.resolveCallback = resolve;
        });
    }
}
