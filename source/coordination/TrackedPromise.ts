// The possible states of a tracked promise.
export type TrackedPromiseStateType = 'pending' | 'fulfilled' | 'rejected';

/**
 * A promise that tracks its state,
 * it can be resolved or rejected from outside.
 */
export type TrackedPromiseType<T> = {
    /**
     * Gets the current state of the promise.
     *
     * @returns The current state of the promise.
     */
    getState: () => TrackedPromiseStateType;

    /**
     * Resolves the promise with the given value if it is still pending.
     *
     * @param value The value to resolve the promise with.
     */
    resolve: (value: T | PromiseLike<T>) => void;

    /**
     * Rejects the promise with the given reason if it is still pending.
     *
     * @param reason The reason for rejecting the promise.
     */
    reject: (reason?: unknown) => void;

    // The promise itself.
    promise: Promise<T>;
};

export namespace TrackedPromiseType {
    /**
     * Creates a new tracked promise.
     *
     * @returns A new tracked promise.
     */
    export function create<T>(): TrackedPromiseType<T> {
        let state: TrackedPromiseStateType = 'pending';

        // `withResolvers` hands back the promise and both settle functions together, which is what
        // lets this type expose resolve and reject to the outside world
        const { promise, resolve, reject } = Promise.withResolvers<T>();

        return {
            getState: () => state,
            resolve: function(value) {
                if(state === 'pending') {
                    state = 'fulfilled';
                    resolve(value);
                }
            },
            reject: function(reason) {
                if(state === 'pending') {
                    state = 'rejected';
                    reject(reason);
                }
            },
            promise,
        };
    }
}
