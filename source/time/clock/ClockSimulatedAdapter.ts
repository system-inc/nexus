/*
 * A clock that never waits: it holds every piece of scheduled work in one queue by the elapsed time it falls due, and
 * step runs the next, jumping the clock's elapsed and wall time straight to it, so an hour of timers runs in as long as
 * the work itself takes. It is a simulation's clock (testing/Simulation.ts), which steps it whenever the
 * work has nothing left to run but what waits on time. It never reads the real clock.
 *
 * Work due at the same time runs in an order the seed's random chooses, not the order it was scheduled in, so code
 * that leans on two timers of the same delay running first-in first-out is found out by some seed. Each piece of work
 * runs inside the asynchronous context it was scheduled from, as setTimeout's does, so work scheduled inside a
 * simulated environment runs inside it, whoever steps the clock.
 *
 * Like the test's manual clock (ClockManualAdapter.ts), it starts at a moment it is given, elapsed time at 0, and a
 * negative or non-finite delay runs at the clock's current time.
 */

// Dependencies - Nexus
import { bindAsynchronousContext } from '@nexus/source/coordination/AsynchronousContext';
import type { RandomSeededAdapter } from '@nexus/source/security/random/RandomSeededAdapter';
import type { ClockAdapterInterface, ClockTimerInterface } from '@nexus/source/time/Clock';

// Work waiting on the clock, due at an elapsed time, placed among work due at the same time by a draw from the seed,
// and by the order it was scheduled in when two draws are equal.
interface ClockSimulatedWorkInterface {
    readonly dueInMilliseconds: number;
    readonly tieBreak: number;
    readonly order: number;
    readonly work: () => void;
    cancelled: boolean;
}

// Whether first runs before second: the earlier due time, then the lower draw, then the earlier scheduled.
function runsBefore(first: ClockSimulatedWorkInterface, second: ClockSimulatedWorkInterface): boolean {
    if(first.dueInMilliseconds !== second.dueInMilliseconds) {
        return first.dueInMilliseconds < second.dueInMilliseconds;
    }
    if(first.tieBreak !== second.tieBreak) {
        return first.tieBreak < second.tieBreak;
    }
    return first.order < second.order;
}

export class ClockSimulatedAdapter implements ClockAdapterInterface {
    private readonly random: RandomSeededAdapter;
    private wallTimeInMilliseconds: number;
    private elapsedTimeInMilliseconds = 0;
    private scheduled: ClockSimulatedWorkInterface[] = [];
    private nextOrder = 0;

    // Starts at startAtInMilliseconds since the Unix epoch, elapsed time at 0, breaking ties with draws from random,
    // which the clock draws from only to break them.
    constructor(random: RandomSeededAdapter, startAtInMilliseconds: number) {
        if(!Number.isFinite(startAtInMilliseconds)) {
            throw new RangeError(
                `a simulated clock starts at a finite number of milliseconds, not ${String(startAtInMilliseconds)}`,
            );
        }
        this.random = random;
        this.wallTimeInMilliseconds = startAtInMilliseconds;
    }

    // The time, in milliseconds since the Unix epoch, as Date.now answers it.
    readonly nowInMilliseconds = (): number => this.wallTimeInMilliseconds;

    // Milliseconds since the clock was made, which move only when it steps and never backward.
    readonly elapsedInMilliseconds = (): number => this.elapsedTimeInMilliseconds;

    // Holds work until a step reaches its time, in the asynchronous context it was scheduled from.
    readonly schedule = (work: () => void, delayInMilliseconds: number): ClockTimerInterface => {
        const delay = Number.isFinite(delayInMilliseconds) && delayInMilliseconds > 0 ? delayInMilliseconds : 0;
        const scheduledWork: ClockSimulatedWorkInterface = {
            dueInMilliseconds: this.elapsedTimeInMilliseconds + delay,
            tieBreak: this.random.nextWord(),
            order: this.nextOrder++,
            work: bindAsynchronousContext(work),
            cancelled: false,
        };
        this.scheduled.push(scheduledWork);
        return {
            cancel: function() {
                scheduledWork.cancelled = true;
            },
        };
    };

    // How much work is waiting, cancelled work left out.
    pendingCount(): number {
        return this.scheduled.filter(function(scheduledWork) {
            return !scheduledWork.cancelled;
        }).length;
    }

    // The elapsed time the next piece of work falls due at, or undefined when none waits.
    nextDueInMilliseconds(): number | undefined {
        return this.next()?.dueInMilliseconds;
    }

    /*
     * Runs the next piece of work, after moving elapsed time and wall time forward together to when it falls due, and
     * answers the elapsed time it ran at, or undefined when no work waits. Work due already, scheduled with no delay,
     * runs at the time it is, and the clock doesn't move.
     */
    step(): number | undefined {
        const due = this.next();
        if(due === undefined) {
            return undefined;
        }
        this.scheduled = this.scheduled.filter(function(scheduledWork) {
            return scheduledWork !== due;
        });
        const stepInMilliseconds = Math.max(0, due.dueInMilliseconds - this.elapsedTimeInMilliseconds);
        this.elapsedTimeInMilliseconds += stepInMilliseconds;
        this.wallTimeInMilliseconds += stepInMilliseconds;
        due.work();
        return this.elapsedTimeInMilliseconds;
    }

    // The piece of work that runs next, cancelled work dropped on the way, or undefined when none waits.
    private next(): ClockSimulatedWorkInterface | undefined {
        this.scheduled = this.scheduled.filter(function(scheduledWork) {
            return !scheduledWork.cancelled;
        });
        let earliest: ClockSimulatedWorkInterface | undefined;
        for(const scheduledWork of this.scheduled) {
            if(earliest === undefined || runsBefore(scheduledWork, earliest)) {
                earliest = scheduledWork;
            }
        }
        return earliest;
    }
}
