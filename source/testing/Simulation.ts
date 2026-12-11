/*
 * The run loop of a simulation: Simulation.run(seed, work) builds the world the seed makes (environment/environments/
 * SimulatedEnvironment.ts), runs work inside it, and drives it to an end. Each turn it lets every promise already queued
 * run, then steps the simulated clock to the next piece of scheduled work, so a run that waits an hour of timers takes
 * as long as its work does. It goes on until the work settles, the machine crashes, nothing is left to run while the
 * work still waits (it stalled), or the clock passes the deadline or the step limit, each an ending the run answers.
 *
 * Everything the world decides goes into the run's trace in order, the seed's choices, each fault decision and each
 * step of the clock, and the trace's hash stands for the run: the same seed twice gives the same hash.
 *
 * Where determinism ends: the seed chooses what the world does and which timer due at the same time runs first, but V8
 * owns the promise queue, so the order in which continuations already queued run is the engine's, the same on every run
 * of the same code, and not the seed's to vary. Work that leaves the simulation, through a raw setTimeout, setImmediate
 * or a node: module called directly, runs on the real event loop, which the run loop neither steps nor waits for; such
 * work usually ends the run Stalled, and its replay can't be trusted. Test tripwires (testing/test/TestTripwires.ts),
 * on under NEXUS_TEST_TRIPWIRES, catch a raw Date.now, Math.random, setTimeout or setInterval inside a test's simulated
 * body.
 */

// Dependencies - Nexus
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import type {
    SimulatedEnvironmentInterface,
    SimulatedEnvironmentOptionsInterface,
} from '@nexus/source/environment/environments/SimulatedEnvironment';
import { simulatedEnvironment } from '@nexus/source/environment/environments/SimulatedEnvironment';
import { recordIfBug } from '@nexus/source/errors/Bug';

/*
 * How a run ends:
 * - Settled: the work's promise fulfilled.
 * - Threw: the work threw or its promise rejected, or work it scheduled on the clock threw.
 * - Crashed: the simulated machine crashed, and the work's life with it.
 * - Stalled: the work still waits, and nothing is scheduled that could wake it.
 * - DeadlineReached: the next scheduled work falls due past the deadline, in simulated elapsed time.
 * - StepLimitReached: the clock stepped as many times as the run allows, as a timer that repeats forever makes it.
 */
export type SimulationEndingType = 'Settled' | 'Threw' | 'Crashed' | 'Stalled' | 'DeadlineReached' | 'StepLimitReached';

export interface SimulationOptionsInterface extends SimulatedEnvironmentOptionsInterface {
    // How much simulated elapsed time the work may take. Absent is a day.
    readonly deadlineInMilliseconds?: number;
    // How many times the clock may step. Absent is 100,000.
    readonly stepLimit?: number;
}

// What every run answers, however it ended.
interface SimulationRunCommonInterface {
    readonly seed: number;
    // The world the work ran in, to read what it left: its files, its log, its clock.
    readonly environment: SimulatedEnvironmentInterface;
    readonly trace: readonly string[];
    // The SHA-256 of the trace, as lowercase hexadecimal: the same for the same seed and work every time.
    readonly traceHash: string;
}

// A run's end, with the work's result when it settled and its error when it threw.
export type SimulationRunType<Result> = SimulationRunCommonInterface &
    (
        | { readonly ending: 'Settled'; readonly result: Result }
        | { readonly ending: 'Threw'; readonly error: unknown }
        | { readonly ending: 'Crashed' | 'Stalled' | 'DeadlineReached' | 'StepLimitReached' }
    );

const defaultDeadlineInMilliseconds = 24 * 60 * 60 * 1000;
const defaultStepLimit = 100_000;

// How the work's promise settled, once it has.
type SimulationSettledType<Result> =
    { readonly ending: 'Settled'; readonly result: Result } | { readonly ending: 'Threw'; readonly error: unknown };

// One turn of the real event loop: every promise continuation already queued runs before it resolves.
function turnOfTheEventLoop(): Promise<void> {
    return new Promise(function(resolve) {
        setImmediate(resolve);
    });
}

/**
 * Runs work in the world seed builds, stepping its clock until the work settles or the run ends otherwise, and answers
 * how it ended with the world and its trace.
 *
 * @example
 * const run = await Simulation.run(17, saveDocument, { faultRates: { FileSystemCrash: 0.1 } });
 * if(run.ending === 'Crashed') {
 *     const restarted = run.environment.fileSystem.restart();
 * }
 */
async function run<Result>(
    seed: number,
    work: () => Result | Promise<Result>,
    options: SimulationOptionsInterface = {},
): Promise<SimulationRunType<Result>> {
    const deadlineInMilliseconds = options.deadlineInMilliseconds ?? defaultDeadlineInMilliseconds;
    const stepLimit = options.stepLimit ?? defaultStepLimit;
    if(!Number.isFinite(deadlineInMilliseconds) || deadlineInMilliseconds < 0) {
        throw new RangeError(
            `a simulation's deadline is a finite number of milliseconds of at least 0, not ${String(deadlineInMilliseconds)}`,
        );
    }
    if(!Number.isSafeInteger(stepLimit) || stepLimit < 0) {
        throw new RangeError(`a simulation's step limit is a whole number of at least 0, not ${String(stepLimit)}`);
    }
    const environment = simulatedEnvironment(seed, options);
    let settled: SimulationSettledType<Result> | undefined;
    // An error thrown by work the clock ran, which a real event loop would report as uncaught.
    let thrownByScheduledWork: { readonly error: unknown } | undefined;
    void runWithEnvironment(environment.overlay, async function(): Promise<Result> {
        const result = await work();
        return result;
    }).then(
        function(result) {
            settled = { ending: 'Settled', result };
        },
        function(error: unknown) {
            settled = { ending: 'Threw', error };
        },
    );

    let steps = 0;
    let ended: SimulationSettledType<Result> | { readonly ending: Exclude<SimulationEndingType, 'Settled' | 'Threw'> };
    for(;;) {
        await turnOfTheEventLoop();
        // A crash ends the run before anything else, since the work's own ending after it is a dead process's.
        if(environment.fileSystem.crashed()) {
            ended = { ending: 'Crashed' };
            break;
        }
        if(thrownByScheduledWork !== undefined) {
            ended = { ending: 'Threw', error: thrownByScheduledWork.error };
            break;
        }
        if(settled !== undefined) {
            ended = settled;
            break;
        }
        const dueInMilliseconds = environment.clock.nextDueInMilliseconds();
        if(dueInMilliseconds === undefined) {
            ended = { ending: 'Stalled' };
            break;
        }
        if(dueInMilliseconds > deadlineInMilliseconds) {
            ended = { ending: 'DeadlineReached' };
            break;
        }
        if(steps >= stepLimit) {
            ended = { ending: 'StepLimitReached' };
            break;
        }
        steps++;
        environment.trace.record(`step to ${String(dueInMilliseconds)} milliseconds elapsed`);
        try {
            environment.clock.step();
        }
        catch(error) {
            // A real event loop reports what a timer throws as uncaught; here it ends the run as the work's throw, a
            // bug in it as much as any other error.
            if(
                !recordIfBug(error, function(bug) {
                    thrownByScheduledWork = { error: bug };
                })
            ) {
                thrownByScheduledWork = { error };
            }
        }
    }
    environment.trace.record(`ends ${ended.ending}`);
    return {
        ...ended,
        seed,
        environment,
        trace: environment.trace.lines(),
        traceHash: environment.trace.hash(),
    };
}

// Simulation as callers reach it.
export interface SimulationInterface {
    readonly run: typeof run;
}

export const Simulation: SimulationInterface = {
    run,
};
