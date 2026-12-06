// Reads a report framed on a runner's log, a chunk at a time, passing over every line that isn't a frame. push
// takes each chunk as it arrives and finish gives the answer once the log has ended; a report that doesn't read is an
// answer, never an error.

// Dependencies - Nexus
import { LineSplitter } from '@nexus/source/encoding/LineSplitter';
import type { ReadOptions, ReadResultType } from '@nexus/source/steward/report/StewardReportReader';
import { StewardReportReading } from '@nexus/source/steward/report/StewardReportReading';
import type { ProblemInterface } from '@nexus/source/steward/report/StewardReportShape';
import { plainProblem } from '@nexus/source/steward/report/StewardReportShape';
import { FrameLineBound } from '@nexus/source/steward/report/StewardReportWriter';

export class StewardReportLogReader {
    readonly reading: StewardReportReading;
    readonly lines: LineSplitter;
    lineNumber = 0;
    problem: ProblemInterface | undefined = undefined;

    constructor(options: ReadOptions) {
        this.reading = new StewardReportReading(options);
        this.lines = new LineSplitter(FrameLineBound, (line, tooLong) => {
            if(this.problem !== undefined) {
                return;
            }
            this.lineNumber++;
            this.problem = this.reading.logLine(this.lineNumber, line, tooLong);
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
        if(!this.reading.endLineSeen) {
            return this.reading.refused(plainProblem('EndLineMissing'));
        }
        return this.reading.read();
    }
}
