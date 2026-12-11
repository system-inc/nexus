/*
 * The one place a simulation asks "does this go wrong": faults.happens('FileSystemWriteFails', 0.01) answers from the
 * seed, so the same seed makes the same things go wrong in the same order, and each answer goes into the run's trace.
 * A fault's rate is said where it is asked, by the adapter that can go wrong, from the rates its simulation was given.
 *
 * Each decision name draws from a stream of its own, seeded from the run's seed and the name, so turning one fault on
 * or off leaves every other decision where it was: a seed that lost a file to a crash still loses it with partial
 * writes also turned on. A rate of 0 draws nothing and records nothing, so a fault turned off leaves no trace.
 *
 * Every fault can be turned off at once while a simulation's setup builds what its work runs on (disarm), and on again
 * as the work begins (arm), so a seed's faults are spent on the work rather than on its fixtures. A fault asked while
 * they are off draws nothing and records nothing, as a rate of 0 does, and the trace says where they went off and
 * where they were armed. A choice, such as how long a message takes to cross the network, is drawn either way.
 */

// Dependencies - Nexus
import { hashSeedText, RandomSeededAdapter } from '@nexus/source/security/random/RandomSeededAdapter';
import type { SimulationTrace } from '@nexus/source/testing/SimulationTrace';

/*
 * What a simulation decides from its seed, each by name:
 * - FileSystemWriteFails: a write fails before it changes anything, as a disk answering `EIO` does.
 * - FileSystemWritePartial: a write fails after writing only part of what it was given, `EIO` with a prefix written.
 * - FileSystemPartialLength: how many bytes a partial write got through.
 * - FileSystemDiskFills: the disk fills now, so every write after takes only the space something freed.
 * - FileSystemFlushFails: a flush to disk fails, `EIO`, and what it was to make durable stays unflushed.
 * - FileSystemCrash: the machine crashes as an operation starts or as it ends.
 * - FileSystemCrashRecovery: what a file written since its last flush holds after a crash: what was flushed, what was
 *   written, or a torn prefix of what was written.
 * - FileSystemTornLength: how many bytes of what was written a torn file kept.
 * - NetworkLatency: how many milliseconds a message or a segment takes to cross a link between two hosts.
 * - NetworkDrops: a message is lost on its way, or a stream's segment is, which then arrives late, sent again.
 * - NetworkDuplicates: a message arrives twice, the second a little after the first.
 * - NetworkReorders: a message is held up on its way, so messages sent after it can arrive before it.
 * - NetworkReorderDelay: how many milliseconds a held-up message is held.
 * - NetworkPartitions: the link between two hosts goes down as a message or a segment is sent across it.
 * - NetworkPartitionLength: how many milliseconds a link stays down.
 * - DatabaseSqliteBusy: a database write, or a transaction's begin or commit, finds another connection holding the lock
 *   past its busy timeout, and fails Busy, `SQLITE_BUSY`, before it changes anything.
 * - DatabaseSqliteDiskFull: a database write, or a transaction's commit, finds the disk full, and fails DiskFull,
 *   `SQLITE_FULL`, before it changes anything.
 * - DatabaseSqliteCrash: the machine crashes as a database write or a transaction's commit starts, or as a commit
 *   lands, so a transaction open at the crash is gone and what committed stays.
 */
export type SimulationFaultNameType =
    | 'FileSystemWriteFails'
    | 'FileSystemWritePartial'
    | 'FileSystemPartialLength'
    | 'FileSystemDiskFills'
    | 'FileSystemFlushFails'
    | 'FileSystemCrash'
    | 'FileSystemCrashRecovery'
    | 'FileSystemTornLength'
    | 'NetworkLatency'
    | 'NetworkDrops'
    | 'NetworkDuplicates'
    | 'NetworkReorders'
    | 'NetworkReorderDelay'
    | 'NetworkPartitions'
    | 'NetworkPartitionLength'
    | 'DatabaseSqliteBusy'
    | 'DatabaseSqliteDiskFull'
    | 'DatabaseSqliteCrash';

// How often each fault happens where it is asked, from 0, never, to 1, always. A fault not named never happens.
export type SimulationFaultRatesType = Readonly<Partial<Record<SimulationFaultNameType, number>>>;

// A decision's subject as the trace says it, after a space, or nothing when there is none.
function spokenSubject(subject: string): string {
    return subject === '' ? '' : ` ${subject}`;
}

export class SimulationFaults {
    readonly seed: number;
    private readonly trace: SimulationTrace;
    private readonly streams = new Map<SimulationFaultNameType, RandomSeededAdapter>();
    // Whether a fault may happen: true unless disarm turned every fault off.
    private armed = true;

    constructor(seed: number, trace: SimulationTrace) {
        this.seed = seed;
        this.trace = trace;
    }

    // Whether the fault happens here, at rate, said in the trace with subject, the path or thing it happens to.
    happens(name: SimulationFaultNameType, rate: number, subject = ''): boolean {
        if(!Number.isFinite(rate) || rate < 0 || rate > 1) {
            throw new RangeError(`a fault's rate is a number from 0 to 1, not ${String(rate)} for ${name}`);
        }
        if(rate === 0 || !this.armed) {
            return false;
        }
        const happened = this.stream(name).next() < rate;
        this.trace.record(`fault ${name}${spokenSubject(subject)} ${happened ? 'happens' : 'passes'}`);
        return happened;
    }

    // Turns every fault off until arm, said in the trace.
    disarm(): void {
        this.armed = false;
        this.trace.record('faults off');
    }

    // Turns the faults back on at their rates, said in the trace.
    arm(): void {
        this.armed = true;
        this.trace.record('faults armed');
    }

    // A whole number from 0 up to but not including count, chosen from the seed and said in the trace with subject.
    integerBelow(name: SimulationFaultNameType, count: number, subject = ''): number {
        const chosen = this.stream(name).integerBelow(count);
        this.trace.record(`choice ${name}${spokenSubject(subject)} ${String(chosen)} of ${String(count)}`);
        return chosen;
    }

    // One of the choices, every one equally likely, chosen from the seed and said in the trace by name with subject.
    pick<Choice extends string>(name: SimulationFaultNameType, choices: readonly Choice[], subject = ''): Choice {
        const chosen = this.stream(name).pick(choices);
        this.trace.record(`choice ${name}${spokenSubject(subject)} ${chosen}`);
        return chosen;
    }

    // The stream name draws from, seeded from the run's seed and the name, made the first time the name is asked.
    private stream(name: SimulationFaultNameType): RandomSeededAdapter {
        let stream = this.streams.get(name);
        if(stream === undefined) {
            stream = new RandomSeededAdapter(hashSeedText(`${String(this.seed)} ${name}`));
            this.streams.set(name, stream);
        }
        return stream;
    }
}
