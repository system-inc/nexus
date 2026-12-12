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
 * - Hash and HMAC: node:crypto's (HashNativeAdapter.ts, HmacNativeAdapter.ts), since a hash draws nothing and reaches
 *   nothing outside the program, so the same input hashes the same in every run.
 * - File system: a memory one holding the files the options name, wrapped in FileSystemFaultyAdapter.ts so it fails,
 *   fills and crashes at the rates the options give, none by default.
 * - DatabaseSqlite: databases held in memory (DatabaseSqliteMemoryAdapter.ts), wrapped in
 *   DatabaseSqliteFailingAdapter.ts so writes, begins and commits fail Busy or DiskFull at the rates the options give,
 *   and the machine crashes as a write or a commit starts, or as a commit lands, at its crash rate, none by default.
 *   They outlive a life, as committed rows outlive a crash; a transaction a life left open is rolled back as the life
 *   ends, and a connection a life opened fails Closed once its machine has crashed or the life has ended.
 * - Environment variables: a test dictionary, empty, so nothing of this process's own reaches the work.
 * - Log: recorded, read afterward from logRecords, never printed.
 * - Network: testing/SimulatedNetwork.ts, the program on one host and each host the options name on another, for
 *   Socket, Http, HttpServer and Dns, every message an event on the clock that the network delays, drops, duplicates,
 *   holds up or cuts off at the rates the options give.
 *
 * The program lives in it one life at a time. A life ends when the machine crashes, and startAgain begins the next on
 * what the disk kept: a file system of its own over the recovered files, a dictionary of variables of its own, its own
 * hold on the network, and none of the last life's timers, listeners or streams, which died with its process, while
 * the clock, the random, the log and the network's other hosts go on. Each
 * life has an overlay of its own, so work still running from a life that crashed reaches only that life's adapters,
 * whose file system refuses it, and never the next life's.
 *
 * Whatever it doesn't simulate yet, datagrams, HTTP/2, programs, the process, the machine, the standard streams, it refuses
 * by name when the work asks, rather than reach the real machine, since one reach outside the seed and the run no longer
 * replays.
 *
 * Its draws for the world come from a stream of their own, and the clock's ties and each fault from theirs, so a
 * change in how often the work draws, or which faults are on, leaves the rest of the world where it was.
 */

// Dependencies - Nexus
import { databaseSqliteFailingAdapter } from '@nexus/source/databases/DatabaseSqliteFailingAdapter';
import { databaseSqliteMemoryAdapter } from '@nexus/source/databases/DatabaseSqliteMemoryAdapter';
import { HashNativeAdapter } from '@nexus/source/encoding/hashing/hash/HashNativeAdapter';
import type { EnvironmentOverlayType } from '@nexus/source/environment/Environment';
import { environmentVariablesTestAdapter } from '@nexus/source/environment/environment-variables/EnvironmentVariablesTestAdapter';
import { BugError } from '@nexus/source/errors/Bug';
import type { FileSystemFaultyAdapterInterface } from '@nexus/source/file-system/FileSystemFaultyAdapter';
import { fileSystemFaultyAdapter } from '@nexus/source/file-system/FileSystemFaultyAdapter';
import { fileSystemMemoryAdapter } from '@nexus/source/file-system/FileSystemMemoryAdapter';
import type { LogLevelType } from '@nexus/source/log/Log';
import { logRecordingAdapter } from '@nexus/source/log/LogRecordingAdapter';
import { HmacNativeAdapter } from '@nexus/source/security/cryptography/authentication/hmac/HmacNativeAdapter';
import { hashSeedText, RandomSeededAdapter } from '@nexus/source/security/random/RandomSeededAdapter';
import { SimulatedNetwork } from '@nexus/source/testing/SimulatedNetwork';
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
    // The hosts on the network besides the program's own, by name, each given an address in the order named.
    readonly hosts?: readonly string[];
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

// A life and how to end what dies with it: the timers it has waiting, and its listeners and streams.
interface SimulatedLifeHeldInterface {
    readonly life: SimulatedLifeInterface;
    readonly end: () => void;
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
    const network = new SimulatedNetwork(clock, faults, options.faultRates ?? {}, options.hosts ?? []);
    const faultRates = options.faultRates ?? {};
    // The world's databases, which every life reaches through a failing adapter of its own.
    const databases = databaseSqliteMemoryAdapter();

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
        const networked = network.adaptersForLife();
        let lifeEnded = false;
        // The databases this life opened, whose transactions it may leave open as it ends.
        const openedPaths = new Set<string>();
        const databaseSqlite = databaseSqliteFailingAdapter(databases, function(operation) {
            // A process that crashed makes no more calls, as its file system refuses them.
            if(lifeEnded || fileSystem.crashed()) {
                return 'Closed';
            }
            if(operation.kind === 'Open') {
                openedPaths.add(operation.path);
                return undefined;
            }
            if(operation.kind === 'Read') {
                return undefined;
            }
            // The machine may crash as a write or a commit starts, or as a commit lands, as it may at a file's change.
            if(
                operation.kind !== 'Begin' &&
                faults.happens(
                    'DatabaseSqliteCrash',
                    faultRates.DatabaseSqliteCrash ?? 0,
                    `${operation.kind} ${operation.path}`,
                )
            ) {
                fileSystem.crash();
                return 'Closed';
            }
            if(operation.kind === 'Committed') {
                return undefined;
            }
            if(faults.happens('DatabaseSqliteBusy', faultRates.DatabaseSqliteBusy ?? 0, operation.path)) {
                return 'Busy';
            }
            if(
                operation.kind !== 'Begin' &&
                faults.happens('DatabaseSqliteDiskFull', faultRates.DatabaseSqliteDiskFull ?? 0, operation.path)
            ) {
                return 'DiskFull';
            }
            return undefined;
        });
        const overlay: Required<EnvironmentOverlayType> = {
            clock: timed.clock,
            random,
            timeZone: timeZoneFixedAdapter(timeZone),
            hash: HashNativeAdapter,
            hmac: HmacNativeAdapter,
            fileSystem,
            databaseSqlite,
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
            dns: networked.dns,
            socket: networked.socket,
            get datagram(): never {
                throw refusal('Datagram', 'datagrams to send');
            },
            http: networked.http,
            get http2Client(): never {
                throw refusal('Http2Client', 'HTTP/2 to make requests over');
            },
            httpServer: networked.httpServer,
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
        return {
            life: { number, overlay, fileSystem },
            end: function() {
                timed.cancelTimers();
                networked.end();
                lifeEnded = true;
                // A transaction the life left open across an await dies with its process, so nothing it wrote commits.
                for(const path of openedPaths) {
                    const reached = databases.open(path, {
                        readOnly: false,
                        mustExist: true,
                        createDirectory: false,
                        busyTimeoutInMilliseconds: 0,
                        extensionPaths: [],
                    });
                    if(reached.outcome === 'Failure') {
                        continue;
                    }
                    if(reached.connection.inTransaction()) {
                        reached.connection.execute('ROLLBACK');
                    }
                    reached.connection.close();
                }
            },
        };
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
            held.end();
            held = beginLife(held.life.number + 1, held.life.fileSystem.restart());
            trace.record(`life ${String(held.life.number)} starts`);
            return held.life;
        },
    };
}
