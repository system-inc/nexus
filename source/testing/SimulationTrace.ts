/*
 * What happened in one simulated run, in order, one line per event: the world the seed chose, each fault decision, each
 * step of the clock, and how the run ended. Two runs from the same seed write the same lines, so the hash of the lines
 * stands for the whole run: the same seed twice gives the same hash, and a hash that differs says the run went another
 * way, which is how a simulation proves it replays.
 */

// Dependencies - Nexus
import { Hash } from '@nexus/source/encoding/hashing/Hash';

export class SimulationTrace {
    private readonly recorded: string[] = [];

    // Adds one event to the end of the trace.
    record(line: string): void {
        this.recorded.push(line);
    }

    // Every event so far, in the order it happened.
    lines(): readonly string[] {
        return this.recorded;
    }

    // The SHA-256 of every line so far, each ended by a newline, as lowercase hexadecimal.
    hash(): string {
        return Hash.digest(
            this.recorded
                .map(function(line) {
                    return `${line}\n`;
                })
                .join(''),
        );
    }
}
