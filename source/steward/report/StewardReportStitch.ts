// Stitches the reports of one verify split into parts into one verdict, the way contract/Report.md's Stitching says,
// so every runner that splits a verify across machines lands a change only when the parts together are exactly the
// plan the base's own steward declares.

// Dependencies - Nexus
import type {
    BeginInterface,
    DeclarationInterface,
    OutcomeType,
} from '@nexus/source/steward/report/StewardReportObjects';
import type { ReadObjectInterface } from '@nexus/source/steward/report/StewardReportReader';
import { readFile } from '@nexus/source/steward/report/StewardReportReader';

// Why a stitch isn't Passed, one of Report.md's Stitching table, in the table's order.
export type StitchReasonType =
    | 'PlanUnread'
    | 'NoParts'
    | 'PartUnread'
    | 'PartWhole'
    | 'PartsDisagree'
    | 'PlanNotFromBase'
    | 'StepNotPlanned'
    | 'StepDoubled'
    | 'PartFailed'
    | 'StepMissing';

// One part as a runner hands it: its report as a file of plain JSON lines, and its exit code.
export interface StitchPartInterface {
    readonly report: Uint8Array;
    readonly exit: number;
}

// A stitch's verdict. Passed says every planned step passed in exactly one part and every part passed. Otherwise the
// reason is the first row of the table that holds, naming the part it is about (from 1, in the order handed) or the
// step, and Void is never green: the change is judged again rather than landed.
export type StitchAnswerType =
    | { readonly verdict: 'Passed' }
    | {
          readonly verdict: 'Failed' | 'Void';
          readonly reason: StitchReasonType;
          readonly part?: number;
          readonly step?: string;
      };

// A part whose report read, with its Begin and the outcome its reading gave.
interface ReadPartInterface {
    readonly begin: BeginInterface;
    readonly outcome: OutcomeType;
    readonly objects: readonly ReadObjectInterface[];
}

// The first object of a report that read, which Reading holds to be its Begin.
function beginOf(objects: readonly ReadObjectInterface[]): BeginInterface | undefined {
    const first = objects[0]?.object;
    return first?.type === 'Begin' ? first : undefined;
}

// A plan: the Begin of the explain report it came from, and the steps of verify its declaration holds, in order.
interface PlanInterface {
    readonly begin: BeginInterface;
    readonly steps: readonly string[];
}

// The plan an explain report holds, or undefined when it is no plan: a report that reads as none, one that isn't an
// Explain, one whose outcome isn't Passed, or a declaration without verify. An explain that didn't pass, such as one
// cut off before its End, isn't trusted to describe anything.
function readPlan(plan: Uint8Array): PlanInterface | undefined {
    const result = readFile(plan, {});
    const begin = result.answer === 'Read' && result.outcome === 'Passed' ? beginOf(result.objects) : undefined;
    if(begin?.command !== 'Explain') {
        return undefined;
    }
    const declaration = result.objects.find(function(read) {
        return read.object.type === 'Declaration';
    })?.object;
    const declared: DeclarationInterface | undefined = declaration?.type === 'Declaration' ? declaration : undefined;
    const verify = declared?.commands.find(function(command) {
        return command.command === 'Verify';
    });
    if(verify === undefined) {
        return undefined;
    }
    return {
        begin,
        steps: verify.steps.map(function(step) {
            return step.name;
        }),
    };
}

// Whether a part that asked step ended it Passed or Replayed. A step a part wasn't asked is never its pass, so a
// part's report that ends an unasked step Passed can't stand in for the part that should have run it.
function passedIn(part: ReadPartInterface, step: string): boolean {
    if(part.begin.steps?.includes(step) !== true) {
        return false;
    }
    return part.objects.some(function(read) {
        return (
            read.object.type === 'StepEnded' &&
            read.object.name === step &&
            (read.object.outcome === 'Passed' || read.object.outcome === 'Replayed')
        );
    });
}

// Whether part names the same project, commit, base and steward build as first, and names a commit and a build.
function agreesWith(part: BeginInterface, first: BeginInterface): boolean {
    return (
        part.commit !== undefined &&
        part.builtFrom !== undefined &&
        part.project === first.project &&
        part.commit === first.commit &&
        part.base === first.base &&
        part.builtFrom === first.builtFrom
    );
}

/**
 * Stitches the parts of one verify into a verdict. plan is the explain report the base's own steward printed, and
 * each part is a report as `--report <path>` writes it with the part's exit code. Each row of Report.md's Stitching
 * table is checked across every part before the next row, so the answer is the first row that holds, in the table's
 * order. Within a row, parts are taken in the order handed and each part's steps in the order its Begin names them;
 * a missing step is the first in the plan's order.
 */
export function stewardReportStitch(plan: Uint8Array, parts: readonly StitchPartInterface[]): StitchAnswerType {
    const planned = readPlan(plan);
    if(planned === undefined) {
        return { verdict: 'Void', reason: 'PlanUnread' };
    }
    if(parts.length === 0) {
        return { verdict: 'Void', reason: 'NoParts' };
    }

    const readParts: ReadPartInterface[] = [];
    for(const [index, part] of parts.entries()) {
        const result = readFile(part.report, { exit: part.exit });
        const begin = result.answer === 'Read' ? beginOf(result.objects) : undefined;
        if(result.answer !== 'Read' || begin === undefined) {
            return { verdict: 'Void', reason: 'PartUnread', part: index + 1 };
        }
        readParts.push({ begin, outcome: result.outcome, objects: result.objects });
    }

    for(const [index, part] of readParts.entries()) {
        if(part.begin.steps === undefined || part.begin.command !== 'Verify') {
            return { verdict: 'Void', reason: 'PartWhole', part: index + 1 };
        }
    }

    // Every part read, and there is at least one, so the first is there; the guard says so to the compiler.
    const first = readParts[0];
    if(first === undefined) {
        return { verdict: 'Void', reason: 'NoParts' };
    }
    for(const [index, part] of readParts.entries()) {
        if(!agreesWith(part.begin, first.begin)) {
            return { verdict: 'Void', reason: 'PartsDisagree', part: index + 1 };
        }
    }
    // The plan speaks for the base only when the base's own steward printed it: built from the base the parts name,
    // for their project. An absent base is no base, so no plan matches it.
    if(
        planned.begin.builtFrom === undefined ||
        planned.begin.builtFrom !== first.begin.base ||
        planned.begin.project !== first.begin.project
    ) {
        return { verdict: 'Void', reason: 'PlanNotFromBase' };
    }

    for(const part of readParts) {
        for(const step of part.begin.steps ?? []) {
            if(!planned.steps.includes(step)) {
                return { verdict: 'Void', reason: 'StepNotPlanned', step };
            }
        }
    }

    // The stitch is never first wins: a step two parts both asked voids the whole, whichever of them passed it.
    const asked = new Set<string>();
    for(const part of readParts) {
        for(const step of part.begin.steps ?? []) {
            if(asked.has(step)) {
                return { verdict: 'Void', reason: 'StepDoubled', step };
            }
            asked.add(step);
        }
    }

    for(const [index, part] of readParts.entries()) {
        if(part.outcome !== 'Passed') {
            return { verdict: 'Failed', reason: 'PartFailed', part: index + 1 };
        }
    }

    for(const step of planned.steps) {
        const passed = readParts.some(function(part) {
            return passedIn(part, step);
        });
        if(!passed) {
            return { verdict: 'Void', reason: 'StepMissing', step };
        }
    }

    return { verdict: 'Passed' };
}
