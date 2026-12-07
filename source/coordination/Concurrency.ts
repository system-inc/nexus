/*
 * Running one async operation over every item of a collection: one at a time, a bounded few at a time,
 * or all at once.
 *
 * `runWithConcurrencyLimit` is the primitive the other two are built on. `runSequentially` is a limit of
 * one, for work whose order is the point: creation order a server can observe, one physical device, a
 * rate limit that allows no overlap. `runConcurrently` is a limit of every item, for independent work.
 * `runSequentiallyWhile` is `runSequentially` that may stop early, asked before each item whether to go on.
 *
 * All three share one failure contract, and it is the reason to reach for them over a hand-written loop
 * or a bare `Promise.all`. When an operation rejects, no item that has not started yet is started, every
 * operation already running is allowed to finish, and only then does the returned promise reject, with
 * the error of the first operation that failed. So when the call settles, nothing it started is still
 * running. `Promise.all` rejects on the first failure while the rest keep going, which leaves writes
 * landing after the caller has already handled the error.
 *
 * Results come back in the order of the items, not the order the operations finished.
 */

// Dependencies - Nexus
import { recordIfBug } from '@nexus/source/errors/Bug';

/**
 * Runs `operation` over every item with at most `concurrencyLimit` operations in flight at once, and
 * resolves to their results in item order.
 *
 * On failure, no further item starts, the operations already in flight run to completion, and the
 * returned promise then rejects with the first failure's error. Reach for it when the collection can be
 * large, or the far side rate-limits, and the items are otherwise independent.
 *
 * @example
 * const profiles = await runWithConcurrencyLimit(userIdentifiers, 4, fetchProfile); // 4 requests at a time
 */
export async function runWithConcurrencyLimit<Item, Result>(
    items: readonly Item[],
    concurrencyLimit: number,
    operation: (item: Item, index: number) => Promise<Result>,
): Promise<Result[]> {
    if(!Number.isInteger(concurrencyLimit) || concurrencyLimit < 1) {
        throw new Error(`Concurrency limit must be a positive integer, received ${concurrencyLimit}.`);
    }

    const results = new Array<Result>(items.length);
    // One iterator shared by every worker is the whole queue: whichever worker is free takes the next
    // entry, so a slow item never holds up the ones behind it.
    const pendingEntries = items.entries();
    // Wrapped so that a rejection with `undefined` still counts as a failure.
    let firstFailure: { error: unknown } | undefined;

    async function runWorker(): Promise<void> {
        let entry = pendingEntries.next();
        while(!entry.done && firstFailure === undefined) {
            const [index, item] = entry.value;
            try {
                results[index] = await operation(item, index);
            }
            catch(error) {
                // A bug is kept as the first failure too, so it is the error the call rejects with once every operation
                // in flight has settled.
                if(
                    recordIfBug(error, function(bug) {
                        firstFailure ??= { error: bug };
                    })
                ) {
                    return;
                }
                firstFailure ??= { error };
                return;
            }
            entry = pendingEntries.next();
        }
    }

    const workerCount = Math.min(concurrencyLimit, items.length);
    await Promise.all(Array.from({ length: workerCount }, runWorker));

    if(firstFailure !== undefined) {
        throw firstFailure.error;
    }
    return results;
}

/**
 * Runs `operation` over every item one at a time, in item order, and resolves to their results.
 *
 * Each operation starts only after the previous one resolved. On failure, nothing after the failing item
 * starts and the returned promise rejects with its error, exactly as a `for...of` loop that awaits each
 * item would. Reach for it when the order is the point, so the call says so where it lives.
 *
 * @example
 * await runSequentially(posts, createPost); // The server sees the posts created in this order
 */
export function runSequentially<Item, Result>(
    items: readonly Item[],
    operation: (item: Item, index: number) => Promise<Result>,
): Promise<Result[]> {
    return runWithConcurrencyLimit(items, 1, operation);
}

/**
 * Starts `operation` on every item at once and resolves to their results in item order.
 *
 * On failure, the returned promise waits for every other operation to settle and then rejects with the
 * first failure's error, so nothing is still running when the caller handles it. Reach for it over a bare
 * `Promise.all` when the operations write, and the collection is small enough to start all at once.
 *
 * @example
 * const artifacts = await runConcurrently(downloads, saveDownload);
 */
export function runConcurrently<Item, Result>(
    items: readonly Item[],
    operation: (item: Item, index: number) => Promise<Result>,
): Promise<Result[]> {
    return runWithConcurrencyLimit(items, Math.max(items.length, 1), operation);
}

/**
 * What `runSequentiallyWhile` ran: the results of the items it ran, in item order, and whether it stopped
 * before the last item because `shouldContinue` answered false.
 */
export interface SequentialRunOutcomeInterface<Result> {
    results: Result[];
    stopped: boolean;
}

/**
 * Runs `operation` over the items one at a time, in item order, as `runSequentially` does, and asks
 * `shouldContinue` before each item whether to go on. When it answers false, that item and every item after
 * it never start, and the call resolves to the results so far with `stopped` true. It is never asked when
 * there are no items, and an outcome that ran every item has `stopped` false.
 *
 * The failure contract is the same as its siblings': a rejection starts nothing after the failing item, and
 * the returned promise rejects with its error, with nothing it started still running. Reach for it when the
 * order is the point and the work may stop early on a budget or an answer: a round that reads at most what
 * its time allows, a search that ends at the first match.
 *
 * @example
 * const started = Date.now();
 * // At least one log, then only while the round's budget lasts
 * const read = await runSequentiallyWhile(logs, readLog, (index) => index === 0 || Date.now() - started < budget);
 */
export async function runSequentiallyWhile<Item, Result>(
    items: readonly Item[],
    operation: (item: Item, index: number) => Promise<Result>,
    shouldContinue: (index: number, resultsSoFar: readonly Result[]) => boolean,
): Promise<SequentialRunOutcomeInterface<Result>> {
    const results: Result[] = [];
    // One iterator walked by one worker, as runWithConcurrencyLimit's queue is, so each item starts only
    // after the one before it settled.
    const pendingEntries = items.entries();
    let entry = pendingEntries.next();
    while(!entry.done) {
        const [index, item] = entry.value;
        if(!shouldContinue(index, results)) {
            return { results, stopped: true };
        }
        results.push(await operation(item, index));
        entry = pendingEntries.next();
    }
    return { results, stopped: false };
}
