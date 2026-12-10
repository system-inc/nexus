// Dependencies - Nexus
import { BugError } from '@nexus/source/errors/Bug';

/**
 * Promises in flight together, answered one at a time in the order they settle: each next() answers the next member to
 * settle, with its value, or rejecting with its rejection, so whoever awaits the group hears every rejection rather
 * than the group swallowing it. A member that settles before anyone asks waits in the group, settled, for the next
 * next(), so no member's answer is lost between asks. A worker that runs tasks side by side and starts another as each
 * one finishes awaits next() until size is zero.
 *
 * @example
 * const tasks = new PromiseGroup<string>();
 * tasks.add(runTask(first));
 * tasks.add(runTask(second));
 * while(tasks.size > 0) {
 *     const finished = await tasks.next();
 * }
 */
export class PromiseGroup<Value> {
    // Members that settled before a next() asked for them, oldest first, each the settled promise itself.
    private readonly settled: Promise<Value>[] = [];

    // Each next() still waiting for a member to settle, oldest first.
    private readonly waiting: PromiseWithResolvers<Value>[] = [];

    // Members added whose answer no next() has claimed yet, settled or not.
    private unclaimed = 0;

    // How many members are left to answer: those added and not yet claimed by a next().
    get size(): number {
        return this.unclaimed;
    }

    // Adds a member, to be answered by a next() once it settles.
    add(promise: PromiseLike<Value>): void {
        this.unclaimed += 1;
        const member = Promise.resolve(promise);
        // The member itself is what a next() answers, so its rejection reaches whoever awaits it. Handling it here as
        // well keeps a member that rejects before anyone asks from being reported as unhandled while it waits.
        const answer = (): void => {
            this.answer(member);
        };
        member.then(answer, answer);
    }

    /**
     * The next member to settle: its value, or a rejection with its own. A member that has already settled answers at
     * once, the oldest first. Asking a group with nothing left to answer is a bug, since nothing could ever settle it:
     * check size first.
     */
    next(): Promise<Value> {
        if(this.unclaimed === 0) {
            return Promise.reject(
                new BugError('PromiseGroup.next() was asked with nothing left in the group to answer'),
            );
        }
        this.unclaimed -= 1;

        const settled = this.settled.shift();
        if(settled !== undefined) {
            return settled;
        }

        const waiter = Promise.withResolvers<Value>();
        this.waiting.push(waiter);
        return waiter.promise;
    }

    // Hands a settled member to the oldest next() waiting, or keeps it for the next one to ask.
    private answer(member: Promise<Value>): void {
        const waiter = this.waiting.shift();
        if(waiter === undefined) {
            this.settled.push(member);
            return;
        }
        waiter.resolve(member);
    }
}
