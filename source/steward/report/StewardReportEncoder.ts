// Gathers the first field that can't be written at all, such as a number no JSON holds, and takes the roots it is
// handed out of every free text it writes.

// Dependencies - Nexus
import { relativeToRoots } from '@nexus/source/steward/report/StewardReportRoots';
import type { ProblemInterface } from '@nexus/source/steward/report/StewardReportShape';
import { oneLine, shortenToCodePoints } from '@nexus/source/text/String';

export class StewardReportEncoder {
    problem: ProblemInterface | undefined = undefined;
    readonly roots: readonly string[];

    constructor(roots: readonly string[]) {
        this.roots = roots;
    }

    // Readies free text for its field: each root taken out first, so a path is never cut in the middle, then held
    // to its bound.
    free(value: string, bound: number): string {
        return shortenToCodePoints(relativeToRoots(value, this.roots), bound);
    }

    // Readies a line for its field: each root taken out, then made one line, then held to its bound, so a run cleaned
    // away never counts against the bound and a cut never leaves half a run.
    line(value: string, bound: number): string {
        return shortenToCodePoints(oneLine(relativeToRoots(value, this.roots)), bound);
    }

    fail(problem: ProblemInterface): void {
        this.problem ??= problem;
    }
}
