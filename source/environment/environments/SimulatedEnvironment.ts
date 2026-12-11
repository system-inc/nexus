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
import type { FileSystemFaultyAdapterInterface } from '@nexus/source/file-system/FileSystemFaultyAdapter';
import { fileSystemFaultyAdapter } from '@nexus/source/file-system/FileSystemFaultyAdapter';
import { fileSystemMemoryAdapter } from '@nexus/source/file-system/FileSystemMemoryAdapter';
import type { LogLevelType } from '@nexus/source/log/Log';
import { logRecordingAdapter } from '@nexus/source/log/LogRecordingAdapter';
import { hashSeedText, RandomSeededAdapter } from '@nexus/source/security/random/RandomSeededAdapter';
import type { SimulationFaultRatesType } from '@nexus/source/testing/SimulationFaults';
import { SimulationFaults } from '@nexus/source/testing/SimulationFaults';
import { SimulationTrace } from '@nexus/source/testing/SimulationTrace';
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

// A simulated world: the overlay work runs under, and each piece of it, for the simulation that steps it and the test
// that reads what happened.
export interface SimulatedEnvironmentInterface {
    readonly seed: number;
    // Every capability's adapter, the ones not simulated yet refusing when asked, for runWithEnvironment.
    readonly overlay: Required<EnvironmentOverlayType>;
    readonly trace: SimulationTrace;
    readonly faults: SimulationFaults;
    readonly clock: ClockSimulatedAdapter;
    readonly random: RandomSeededAdapter;
    readonly fileSystem: FileSystemFaultyAdapterInterface;
    readonly timeZone: string;
    readonly logRecords: readonly SimulatedLogRecordInterface[];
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
 * await runWithEnvironment(world.overlay, work);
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
    const fileSystem = fileSystemFaultyAdapter(fileSystemMemoryAdapter(options.files), faults, {
        rates: options.faultRates ?? {},
    });
    const logRecords: SimulatedLogRecordInterface[] = [];
    trace.record(`seed ${String(seed)}`);
    trace.record(`time zone ${timeZone}`);
    trace.record(`starts at ${new Date(startAtInMilliseconds).toISOString()}`);

    const overlay: Required<EnvironmentOverlayType> = {
        clock,
        random,
        timeZone: timeZoneFixedAdapter(timeZone),
        fileSystem,
        environmentVariables: environmentVariablesTestAdapter(),
        log: logRecordingAdapter(function(level, values) {
            logRecords.push({ level, values });
        }),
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
            throw refusal('StandardOutput', 'standard output; say what the work does through Log, which it records');
        },
        get standardError(): never {
            throw refusal('StandardError', 'standard error; say what went wrong through Log, which it records');
        },
        get cookies(): never {
            throw refusal('Cookies', 'browser to keep cookies');
        },
    };

    return { seed, overlay, trace, faults, clock, random, fileSystem, timeZone, logRecords };
}
