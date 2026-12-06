// Reads a report written to a file: its objects' JSON text, one a line, with no frames and no end line. A blank line
// is NotJson, and a last line without its newline is read as if it had one.

// Dependencies - Nexus
import { LineSplitter } from '@nexus/source/encoding/LineSplitter';
import type { ReadOptions, ReadResultType } from '@nexus/source/steward/report/StewardReportReader';
import { StewardReportReading } from '@nexus/source/steward/report/StewardReportReading';
import type { ProblemInterface } from '@nexus/source/steward/report/StewardReportShape';
import { plainProblem } from '@nexus/source/steward/report/StewardReportShape';

export class StewardReportFileReader {
    readonly reading: StewardReportReading;
    readonly lines: LineSplitter;
    problem: ProblemInterface | undefined = undefined;

    constructor(options: ReadOptions) {
        this.reading = new StewardReportReading(options);
        this.lines = new LineSplitter(undefined, (line) => {
            this.problem ??= this.reading.object(line);
        });
    }

    push(chunk: Uint8Array): void {
        if(this.problem === undefined) {
            this.lines.push(chunk);
        }
    }

    finish(): ReadResultType {
        if(this.problem === undefined) {
            this.lines.finish();
        }
        if(this.problem !== undefined) {
            return this.reading.refused(this.problem);
        }
        if(this.reading.state.objectCount === 0) {
            return this.reading.refused(plainProblem('FirstNotBegin'));
        }
        return this.reading.read();
    }
}
