/*
 * Test support for the coordination primitives, which is why it sits beside them rather than
 * inside one of them. The primitives themselves import nothing, so that a failing semaphore test
 * is a fact about the semaphore and not about whatever it borrowed to observe itself. A shared
 * test helper is a different relationship from a shared primitive, and this folder draws that line.
 */

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';

/*
 * The fake clock these helpers drive, and the only place the coordination tests name a test runner.
 *
 * Jest owns it today; install, advance and uninstall are the complete surface these tests use, so
 * swapping runners is one edit here rather than thirty-eight across three files. Scope, stated
 * honestly: this makes the clock swappable, not the suite. The wider nexus tests also reach for
 * `fn`, `spyOn` and the mock lifecycle, which are a different surface and a different seam, unbuilt.
 */
const controlledClock = {
    installed: false,
    install(): void {
        jest.useFakeTimers();
        this.installed = true;
    },
    advanceByTimeInMilliseconds(milliseconds: number): void {
        jest.advanceTimersByTime(milliseconds);
    },
    uninstall(): void {
        jest.useRealTimers();
        this.installed = false;
    },
};

export function useFakeClock(): void {
    controlledClock.install();
}

export function useRealClock(): void {
    controlledClock.uninstall();
}

/*
 * Any positive span works, and nothing here is waiting for a duration to elapse: the primitives
 * resolve promises directly rather than on a timer, so this number is the vehicle's fuel rather
 * than a measurement. Held at the value the converted call sites already ran with, because this
 * suite cannot currently be executed to prove a smaller one behaves the same.
 */
const turnDurationInMilliseconds = 10;

/**
 * Resolves on the next turn of the event loop, so work the engine has already queued gets a chance
 * to run before the caller looks at the result.
 *
 * A test that has just triggered a resolution cannot observe it on the following line: the waiting
 * side wakes up in a queue the engine only visits once the current run of code finishes. Awaiting
 * this is the pause that lets it get there.
 *
 * This yields a turn and nothing more. It makes no claim about what finished, because it cannot
 * know. If a site ever needs two turns, await it twice.
 *
 * Under a frozen clock the vehicle is awkward and that is the whole reason this function exists to
 * hide it: a `setTimeout` never fires unless the clock is told to move, so the timer has to be
 * registered and then advanced past, on two lines that must agree on the same number. Callers used
 * to write that pair by hand at every site.
 *
 * Worth trying once this suite can be run: `Promise.resolve()` may buy the same turn with no timer
 * and no clock, which would delete the seam above outright. Unverified, because jest is not
 * installed in this tree.
 *
 * @example
 * semaphore.release();
 * await nextEventLoopTurn(); // The waiter's continuation runs here
 * expect(acquisitionOrder).toEqual([1, 2, 3]);
 */
export function nextEventLoopTurn(): Promise<void> {
    /*
     * Register before advancing. The advance fires everything due in the window synchronously, so a
     * timer registered after it has already missed its window and never fires — the caller's await
     * would then wait forever, which surfaces as a hung test rather than a failed one. delay registers
     * its timer inside the promise executor, which runs during this call, so the order holds.
     */
    const turnReached = delay(turnDurationInMilliseconds);

    /*
     * Only shove the clock when one is frozen. On a real clock the timer fires on its own, and
     * advancing a clock nobody installed would throw. Callers should not have to know which kind
     * of clock their file runs under — that is the difference this function exists to absorb.
     */
    if(controlledClock.installed) {
        controlledClock.advanceByTimeInMilliseconds(turnDurationInMilliseconds);
    }

    return turnReached;
}
