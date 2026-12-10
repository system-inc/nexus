// A clock a test moves by hand and passes to the code under test in place of ClockNativeAdapter. It patches nothing: code
// reads it, and schedules work on it, only because the test handed it in.

// Dependencies - Nexus
import type { ClockAdapterInterface, ClockTimerInterface } from '@nexus/source/time/Clock';

// Work waiting on the clock, due at an elapsed time, in the order it was scheduled among work due at the same time.
interface ScheduledWorkInterface {
    readonly dueInMilliseconds: number;
    readonly order: number;
    readonly work: () => void;
    cancelled: boolean;
}

// One turn of the real event loop: every promise continuation already queued runs before it resolves.
function turnOfTheEventLoop(): Promise<void> {
    return new Promise(function(resolve) {
        setImmediate(resolve);
    });
}

export class ClockManualAdapter implements ClockAdapterInterface {
    private wallTimeInMilliseconds: number;
    private elapsedTimeInMilliseconds = 0;
    private scheduled: ScheduledWorkInterface[] = [];
    private nextOrder = 0;

    // Starts at startAtInMilliseconds since the Unix epoch, and at the epoch itself when none is given, so a test reads
    // the same time on every machine. Elapsed time starts at 0.
    constructor(startAtInMilliseconds = 0) {
        this.wallTimeInMilliseconds = startAtInMilliseconds;
    }

    // The time, in milliseconds since the Unix epoch, as Date.now answers it.
    readonly nowInMilliseconds = (): number => this.wallTimeInMilliseconds;

    // Milliseconds since the clock was made, which move only when the clock advances and never backward.
    readonly elapsedInMilliseconds = (): number => this.elapsedTimeInMilliseconds;

    // Sets the time the clock starts at, for a test that needs a particular day. A clock that has already moved or
    // holds work is refused, since a start is where the clock begins; a test moves the time later with advance, or
    // with jumpWallTime the way a machine sets its time.
    startAt(startAtInMilliseconds: number): void {
        if(!Number.isFinite(startAtInMilliseconds)) {
            throw new RangeError(
                `a manual clock starts at a finite number of milliseconds, not ${String(startAtInMilliseconds)}`,
            );
        }
        if(this.wallTimeInMilliseconds !== 0 || this.elapsedTimeInMilliseconds !== 0 || this.nextOrder !== 0) {
            throw new Error('a manual clock starts at a time only before it has moved or held any work');
        }
        this.wallTimeInMilliseconds = startAtInMilliseconds;
    }

    // Moves the time nowInMilliseconds answers by stepInMilliseconds, backward when negative, and leaves elapsed time
    // where it is, the way a machine's clock jumps when it syncs its time, changes for daylight saving or wakes from
    // sleep. No work runs, since work waits on elapsed time, as setTimeout's does.
    jumpWallTime(stepInMilliseconds: number): void {
        if(!Number.isFinite(stepInMilliseconds)) {
            throw new RangeError(
                `a manual clock's wall time jumps by a finite number of milliseconds, not ${String(stepInMilliseconds)}`,
            );
        }
        this.wallTimeInMilliseconds += stepInMilliseconds;
    }

    // Holds work until the clock is advanced to its time. A negative or non-finite delay runs it at the next advance,
    // as setTimeout runs it at its next turn.
    readonly schedule = (work: () => void, delayInMilliseconds: number): ClockTimerInterface => {
        const delay = Number.isFinite(delayInMilliseconds) && delayInMilliseconds > 0 ? delayInMilliseconds : 0;
        const scheduledWork: ScheduledWorkInterface = {
            dueInMilliseconds: this.elapsedTimeInMilliseconds + delay,
            order: this.nextOrder++,
            work,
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

    // Moves the time and elapsed time forward together, running each piece of work that falls due on the way, earliest
    // first, at its own time. Work scheduled while advancing runs too when it falls due inside the step. Elapsed time
    // never runs backward, so a negative or non-finite step is refused.
    advance(stepInMilliseconds: number): void {
        const untilInMilliseconds = this.until(stepInMilliseconds);
        for(let due = this.nextDue(untilInMilliseconds); due !== undefined; due = this.nextDue(untilInMilliseconds)) {
            this.runDue(due);
        }
        this.moveTo(untilInMilliseconds);
    }

    // Advances as advance does, letting the event loop turn after each piece of work, so the promises it settled run
    // their continuations, which may schedule more work, before the clock moves on.
    async advanceAsynchronously(stepInMilliseconds: number): Promise<void> {
        const untilInMilliseconds = this.until(stepInMilliseconds);
        await turnOfTheEventLoop();
        for(let due = this.nextDue(untilInMilliseconds); due !== undefined; due = this.nextDue(untilInMilliseconds)) {
            this.runDue(due);
            await turnOfTheEventLoop();
        }
        this.moveTo(untilInMilliseconds);
    }

    // The elapsed time a step of stepInMilliseconds ends at.
    private until(stepInMilliseconds: number): number {
        if(!Number.isFinite(stepInMilliseconds) || stepInMilliseconds < 0) {
            throw new RangeError(
                `a manual clock advances by a finite number of milliseconds of at least 0, not ${String(stepInMilliseconds)}`,
            );
        }
        return this.elapsedTimeInMilliseconds + stepInMilliseconds;
    }

    // Moves elapsed time forward to elapsedInMilliseconds, and the time nowInMilliseconds answers by the same step, so
    // both readings move together as an advance moves them. A time already passed leaves both where they are.
    private moveTo(elapsedInMilliseconds: number): void {
        const stepInMilliseconds = Math.max(0, elapsedInMilliseconds - this.elapsedTimeInMilliseconds);
        this.elapsedTimeInMilliseconds += stepInMilliseconds;
        this.wallTimeInMilliseconds += stepInMilliseconds;
    }

    // The earliest work due by untilInMilliseconds of elapsed time, or undefined when none is.
    private nextDue(untilInMilliseconds: number): ScheduledWorkInterface | undefined {
        this.scheduled = this.scheduled.filter(function(scheduledWork) {
            return !scheduledWork.cancelled;
        });
        let earliest: ScheduledWorkInterface | undefined;
        for(const scheduledWork of this.scheduled) {
            if(
                scheduledWork.dueInMilliseconds <= untilInMilliseconds &&
                (earliest === undefined ||
                    scheduledWork.dueInMilliseconds < earliest.dueInMilliseconds ||
                    (scheduledWork.dueInMilliseconds === earliest.dueInMilliseconds &&
                        scheduledWork.order < earliest.order))
            ) {
                earliest = scheduledWork;
            }
        }
        return earliest;
    }

    private runDue(due: ScheduledWorkInterface): void {
        this.scheduled = this.scheduled.filter(function(scheduledWork) {
            return scheduledWork !== due;
        });
        this.moveTo(due.dueInMilliseconds);
        due.work();
    }
}
