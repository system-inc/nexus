/*
 * A failure no test of a file's own can say, recorded as node:test records any failing test: a test file that couldn't
 * load, in a runner that loads several files into one process, as `node --test` says it for a file in a process of its
 * own. Kept apart from Test.ts, which seals the file that imports it, so a runner can import this without being judged
 * as a test file itself.
 */

// Dependencies - Node
import * as NodeTest from 'node:test';

/*
 * Registers a test named name at the root of this process's run that fails with thrown, counted and reported with every
 * other test.
 */
export function recordTestFailure(name: string, thrown: unknown): void {
    void NodeTest.test(name, function() {
        throw thrown;
    });
}
