/*
 * A whole world built from one seed, for a simulation (testing/Simulation.ts) to run work in with
 * runWithEnvironment: simulatedEnvironment(seed) makes every adapter from the seed, so the same seed builds the same
 * world, and the work can't tell it from any other.
 *
 * - Random: seeded from the seed itself (RandomSeededAdapter.ts), so the work's draws replay.
 * - Clock: ClockSimulatedAdapter.ts, starting at a moment the seed picks between 2000 and 2038, which never waits and
 *   breaks ties between timers due at once by the seed.
 * - Time zone: one the seed picks from a list chosen to be awkward, half and quarter hours off UTC, a daylight saving
 *   shift of half an hour, and a zone fourteen hours ahead.
 * - File system: a memory one holding the files the options name, wrapped in FileSystemFaultyAdapter.ts so it fails,
 *   fills and crashes at the rates the options give, none by default.
 * - Environment variables: a test dictionary, empty, so nothing of this process's own reaches the work.
 * - Log: recorded, read afterward from logRecords, never printed.
 *
 * The program lives in it one life at a time. A life ends when the machine crashes, and startAgain begins the next on
 * what the disk kept: a file system of its own over the recovered files, a dictionary of variables of its own, and
 * none of the last life's timers, which died with its process, while the clock, the random and the log go on. Each
 * life has an overlay of its own, so work still running from a life that crashed reaches only that life's adapters,
 * whose file system refuses it, and never the next life's.
 *
 * Whatever it doesn't simulate yet, the network, programs, the process, the machine, the standard streams, it refuses
 * by name when the work asks, rather than reach the real machine, since one reach outside the seed and the run no longer
 * replays.
 *
 * Its draws for the world come from a stream of their own, and the clock's ties and each fault from theirs, so a
 * change in how often the work draws, or which faults are on, leaves the rest of the world where it was.
 */

// Dependencies - Nexus
import type { EnvironmentOverlayType } from '@nexus/source/environment/Environment';
import { environmentVariablesTestAdapter } from '@nexus/source/environment/environment-variables/EnvironmentVariablesTestAdapter';
import { BugError } from '@nexus/source/errors/Bug';
import type { FileSystemFaultyAdapterInterface } from '@nexus/source/file-system/FileSystemFaultyAdapter';
import { fileSystemFaultyAdapter } from '@nexus/source/file-system/FileSystemFaultyAdapter';
import { fileSystemMemoryAdapter } from '@nexus/source/file-system/FileSystemMemoryAdapter';
import type { LogLevelType } from '@nexus/source/log/Log';
import { logRecordingAdapter } from '@nexus/source/log/LogRecordingAdapter';
import { hashSeedText, RandomSeededAdapter } from '@nexus/source/security/random/RandomSeededAdapter';
import type { SimulationFaultRatesType } from '@nexus/source/testing/SimulationFaults';
import { SimulationFaults } from '@nexus/source/testing/SimulationFaults';
import { SimulationTrace } from '@nexus/source/testing/SimulationTrace';
import type { ClockAdapterInterface, ClockTimerInterface } from '@nexus/source/time/Clock';
import { ClockSimulatedAdapter } from '@nexus/source/time/clock/ClockSimulatedAdapter';
import { timeZoneFixedAdapter } from '@nexus/source/time/time-zone/TimeZoneFixedAdapter';

// The zones a simulated world is set in, one picked by the seed: UTC, an ordinary zone with daylight saving, and the
// zones whose offsets or shifts code most often gets wrong.
export const SimulatedTimeZones = [
    'UTC',
    'America/Denver',
    'Europe/London',
    // Three and a half hours behind UTC, with daylight saving.
    'America/St_Johns',
    // Five and a half hours ahead, none.
    'Asia/Kolkata',
    // Five hours and forty-five minutes ahead.
    'Asia/Kathmandu',
    // Daylight saving that moves the clock by half an hour.
    'Australia/Lord_Howe',
    // Twelve hours and forty-five minutes ahead, with daylight saving.
    'Pacific/Chatham',
    // Fourteen hours ahead, the earliest date on Earth.
    'Pacific/Kiritimati',
] as const;

// The span a simulated clock starts in: from the start of 2000 up to the start of 2038, in seconds since the Unix epoch.
const earliestStartInSeconds = Date.UTC(2000, 0, 1) / 1000;
const latestStartInSeconds = Date.UTC(2038, 0, 1) / 1000 - 1;

export interface SimulatedEnvironmentOptionsInterface {
    // How often each fault happens; none does unless named.
    readonly faultRates?: SimulationFaultRatesType;
    // The files the world's disk holds as it starts, by path, flushed.
    readonly files?: Readonly<Record<string, string | Uint8Array>>;
}

// One call the work made to the log.
export interface SimulatedLogRecordInterface {
    readonly level: LogLevelType;
    readonly values: readonly unknown[];
}

// One life of the program in a simulated world, from its start to a crash, and what it runs under.
export interface SimulatedLifeInterface {
    // Which life it is, 1 for the first.
    readonly number: number;
    // Every capability's adapter, the ones not simulated yet refusing when asked, for runWithEnvironment.
    readonly overlay: Required<EnvironmentOverlayType>;
    readonly fileSystem: FileSystemFaultyAdapterInterface;
}

// A simulated world: the life the program is in, and each piece that outlives a life, for the simulation that steps it
// and the test that reads what happened.
export interface SimulatedEnvironmentInterface {
    readonly seed: number;
    readonly trace: SimulationTrace;
    readonly faults: SimulationFaults;
    readonly clock: ClockSimulatedAdapter;
    readonly random: RandomSeededAdapter;
    readonly timeZone: string;
    readonly logRecords: readonly SimulatedLogRecordInterface[];
    // The life the program is in now.
    readonly life: () => SimulatedLifeInterface;
    // Begins the program's next life, once the one it is in has crashed, on what the disk kept.
    readonly startAgain: () => SimulatedLifeInterface;
}

// A life and how to cancel the timers it has waiting, which die with it.
interface SimulatedLifeHeldInterface {
    readonly life: SimulatedLifeInterface;
    readonly cancelTimers: () => void;
}

// The clock one life reads, and how to cancel every timer it still has waiting.
interface SimulatedLifeClockInterface {
    readonly clock: ClockAdapterInterface;
    readonly cancelTimers: () => void;
}

// The refusal of a capability the simulated world doesn't have yet, saying why it refuses rather than reach outside.
function refusal(capability: string, missing: string): Error {
    return new Error(
        `${capability} isn't simulated yet: the simulated environment has no ${missing}, and refuses rather than reach ` +
            "the real machine, since a run that reaches outside its seed doesn't replay",
    );
}

/**
 * The world seed builds, with the files and fault rates options give.
 *
 * @example
 * const world = simulatedEnvironment(17, { faultRates: { FileSystemCrash: 0.05 } });
 * await runWithEnvironment(world.life().overlay, work);
 */
export function simulatedEnvironment(
    seed: number,
    options: SimulatedEnvironmentOptionsInterface = {},
): SimulatedEnvironmentInterface {
    const random = new RandomSeededAdapter(seed);
    const worldRandom = new RandomSeededAdapter(hashSeedText(`${String(seed)} World`));
    const trace = new SimulationTrace();
    const faults = new SimulationFaults(seed, trace);
    const timeZone = worldRandom.pick(SimulatedTimeZones);
    const startAtInMilliseconds =
        worldRandom.integerBetween(earliestStartInSeconds, latestStartInSeconds) * 1000 +
        worldRandom.integerBelow(1000);
    const clock = new ClockSimulatedAdapter(
        new RandomSeededAdapter(hashSeedText(`${String(seed)} ClockTies`)),
        startAtInMilliseconds,
    );
    const logRecords: SimulatedLogRecordInterface[] = [];
    const log = logRecordingAdapter(function(level, values) {
        logRecords.push({ level, values });
    });
    trace.record(`seed ${String(seed)}`);
    trace.record(`time zone ${timeZone}`);
    trace.record(`starts at ${new Date(startAtInMilliseconds).toISOString()}`);

    // The clock as one life reads it, the world's, and how to cancel every timer the life still has waiting when it dies.
    const lifeClock = function(): SimulatedLifeClockInterface {
        const timers = new Set<ClockTimerInterface>();
        return {
            clock: {
                nowInMilliseconds: clock.nowInMilliseconds,
                elapsedInMilliseconds: clock.elapsedInMilliseconds,
                schedule: function(work, delayInMilliseconds) {
                    const timer = clock.schedule(function() {
                        timers.delete(timer);
                        work();
                    }, delayInMilliseconds);
                    timers.add(timer);
                    return {
                        cancel: function() {
                            timers.delete(timer);
                            timer.cancel();
                        },
                    };
                },
            },
            cancelTimers: function() {
                for(const timer of timers) {
                    timer.cancel();
                }
                timers.clear();
            },
        };
    };

    // Life number, over fileSystem.
    const beginLife = function(
        number: number,
        fileSystem: FileSystemFaultyAdapterInterface,
    ): SimulatedLifeHeldInterface {
        const timed = lifeClock();
        const overlay: Required<EnvironmentOverlayType> = {
            clock: timed.clock,
            random,
            timeZone: timeZoneFixedAdapter(timeZone),
            fileSystem,
            environmentVariables: environmentVariablesTestAdapter(),
            log,
            get machine(): never {
                throw refusal('Machine', 'machine to describe');
            },
            get process(): never {
                throw refusal('Process', 'process of its own yet, to end or replace');
            },
            get processes(): never {
                throw refusal('Processes', 'process table');
            },
            get program(): never {
                throw refusal('Program', 'programs to run');
            },
            get modules(): never {
                throw refusal('Modules', 'modules to load');
            },
            get dns(): never {
                throw refusal('Dns', 'network to resolve names on');
            },
            get socket(): never {
                throw refusal('Socket', 'network to connect over');
            },
            get datagram(): never {
                throw refusal('Datagram', 'network to send datagrams over');
            },
            get http(): never {
                throw refusal('Http', 'network to make requests over');
            },
            get http2Client(): never {
                throw refusal('Http2Client', 'network to make requests over');
            },
            get httpServer(): never {
                throw refusal('HttpServer', 'network to serve on');
            },
            get posix(): never {
                throw refusal('Posix', 'operating system to number signals and errors');
            },
            get standardOutput(): never {
                throw refusal(
                    'StandardOutput',
                    'standard output; say what the work does through Log, which it records',
                );
            },
            get standardError(): never {
                throw refusal('StandardError', 'standard error; say what went wrong through Log, which it records');
            },
            get cookies(): never {
                throw refusal('Cookies', 'browser to keep cookies');
            },
        };
        return { life: { number, overlay, fileSystem }, cancelTimers: timed.cancelTimers };
    };

    let held = beginLife(
        1,
        fileSystemFaultyAdapter(fileSystemMemoryAdapter(options.files), faults, { rates: options.faultRates ?? {} }),
    );

    return {
        seed,
        trace,
        faults,
        clock,
        random,
        timeZone,
        logRecords,
        life: function() {
            return held.life;
        },
        startAgain: function() {
            if(!held.life.fileSystem.crashed()) {
                throw new BugError(
                    `the simulated program starts again only after its life crashed; life ${String(held.life.number)} is running`,
                );
            }
            held.cancelTimers();
            held = beginLife(held.life.number + 1, held.life.fileSystem.restart());
            trace.record(`life ${String(held.life.number)} starts`);
            return held.life;
        },
    };
}
