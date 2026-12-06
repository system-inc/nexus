// Takes a verify's Landing the way contract/Report.md's Taking a landing says, so a runner lands a tree only when every
// step that skipped is one the base's own plan names in the Measure phase, a measurement that never holds back a
// verify, and never because the candidate moved a step into Measure to skip its way past the judge.

// Dependencies - Nexus
import type {
    LandingInterface,
    MeasureSkippedInterface,
    PhaseType,
} from '@nexus/source/steward/report/StewardReportObjects';
import { readFile } from '@nexus/source/steward/report/StewardReportReader';

// Why a landing is held, one of Report.md's Taking a landing table, in the table's order.
export type LandingReasonType =
    'ReportUnread' | 'PlanUnread' | 'StepSkipped' | 'StepNotPlanned' | 'MeasureSkippedDisagrees';

// What taking a landing answers: Lands with the landing, or Held with the first reason that holds and, for a reason
// about one step, the step it names.
export type LandingAnswerType =
    | { readonly answer: 'Lands'; readonly landing: LandingInterface }
    | { readonly answer: 'Held'; readonly reason: LandingReasonType; readonly step?: string };

// The verify steps a plan names, each to its phase: the plan's own Declaration, from the explain report of the base's
// steward, or undefined when that report reads as none, isn't an Explain that passed, or holds no Verify.
function plannedPhases(plan: Uint8Array): ReadonlyMap<string, PhaseType> | undefined {
    const result = readFile(plan, {});
    if(result.answer !== 'Read' || result.outcome !== 'Passed') {
        return undefined;
    }
    const begin = result.objects[0]?.object;
    const declaration = result.objects[1]?.object;
    if(begin?.type !== 'Begin' || begin.command !== 'Explain' || declaration?.type !== 'Declaration') {
        return undefined;
    }
    const verify = declaration.commands.find((declared) => declared.command === 'Verify');
    if(verify === undefined) {
        return undefined;
    }
    return new Map(verify.steps.map((step) => [step.name, step.phase]));
}

/**
 * Takes the Landing from report, a verify's report as `--report <path>` writes it, held to plan, the explain report of
 * the base's own steward. Both are read as Reading says; report is handed exit when the runner has it, so a failing
 * exit holds the landing however green the report reads. The phase that lets a skip through is the plan's, never the
 * report's: a step the candidate moved into Measure is held as any other skip, and the reasons are checked in the
 * table's order, every skipped step for one reason before the next.
 */
export function takeLanding(plan: Uint8Array, report: Uint8Array, exit?: number): LandingAnswerType {
    const result = readFile(report, exit === undefined ? {} : { exit });
    const landing =
        result.answer === 'Read' && result.outcome === 'Passed'
            ? result.objects.find((read) => read.object.type === 'Landing')?.object
            : undefined;
    if(result.answer !== 'Read' || landing?.type !== 'Landing') {
        return { answer: 'Held', reason: 'ReportUnread' };
    }
    const phases = plannedPhases(plan);
    if(phases === undefined) {
        return { answer: 'Held', reason: 'PlanUnread' };
    }
    const skipped: MeasureSkippedInterface[] = [];
    for(const read of result.objects) {
        if(read.object.type === 'StepEnded' && read.object.outcome === 'Skipped') {
            skipped.push({ step: read.object.name, reason: read.object.reason ?? '' });
        }
    }
    for(const step of skipped) {
        const phase = phases.get(step.step);
        if(phase !== undefined && phase !== 'Measure') {
            return { answer: 'Held', reason: 'StepSkipped', step: step.step };
        }
    }
    for(const step of skipped) {
        if(!phases.has(step.step)) {
            return { answer: 'Held', reason: 'StepNotPlanned', step: step.step };
        }
    }
    // Every skipped step is one the plan names in Measure, so the landing must name exactly those, with their reasons,
    // in the order they ended.
    const named = landing.measureSkipped ?? [];
    const agrees =
        named.length === skipped.length &&
        named.every((entry, index) => entry.step === skipped[index]?.step && entry.reason === skipped[index]?.reason);
    if(!agrees) {
        return { answer: 'Held', reason: 'MeasureSkippedDisagrees' };
    }
    return { answer: 'Lands', landing };
}
