// Builds the reports a stitch and an install reader are handed, as a steward writes them with `--report <path>`: an explain
// report holding verify's plan, and each part of a verify split by `--step`, its steps ending as a test says.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type { StitchPartInterface } from '@nexus/source/steward/report/StewardReportStitch';

// The base the candidate is judged against, the candidate, and a commit that is neither.
export const BaseCommit = '89abcdef0123456789abcdef0123456789abcdef';
export const CandidateCommit = '0123456789abcdef0123456789abcdef01234567';
export const OtherCommit = 'fedcba9876543210fedcba9876543210fedcba98';

// The plan's steps, as the base's steward declares verify, each with its phase.
export const PlannedSteps: readonly (readonly [string, string])[] = [
    ['Build', 'Build'],
    ['Lint', 'Check'],
    ['Tests', 'Test'],
];

export const EndPassed = '{"type":"End","outcome":"Passed","seconds":0.2}';

// The fields of a Begin after its command, written in Begin's table order. A field undefined is absent, so a test can
// take out a field a part's Begin would otherwise name.
export interface BeginFieldsInterface {
    readonly project?: string | undefined;
    readonly commit?: string | undefined;
    readonly base?: string | undefined;
    readonly builtFrom?: string | undefined;
    readonly steps?: readonly string[] | undefined;
}

// A Begin's JSON text for command, its project `example` unless fields name another.
export function beginOf(command: string, fields: BeginFieldsInterface): string {
    let text = `{"type":"Begin","format":"StewardReport","version":1,"command":"${command}","project":"${fields.project ?? 'example'}"`;
    if(fields.commit !== undefined) {
        text += `,"commit":"${fields.commit}"`;
    }
    if(fields.base !== undefined) {
        text += `,"base":"${fields.base}"`;
    }
    if(fields.builtFrom !== undefined) {
        text += `,"builtFrom":"${fields.builtFrom}"`;
    }
    if(fields.steps !== undefined) {
        text += `,"steps":[${fields.steps
            .map(function(step) {
                return `"${step}"`;
            })
            .join(',')}]`;
    }
    return `${text}}`;
}

// The commands member of a declaration holding verify's plan.
export const VerifyPlanned = `"Verify":{"steps":[${PlannedSteps.map(function([name, phase]) {
    return `{"name":"${name}","phase":"${phase}"}`;
}).join(',')}]}`;

// A declaration holding commands, its steward to be built from the base, with fields (each a JSON member led by a
// comma) after its own.
export function declarationOf(commands: string, fields = ''): string {
    return `{"type":"Declaration","commands":{${commands}},"toolchains":{"go":"1.27.4"},"inputs":["STEWARD_EVENT","STEWARD_BASE","STEWARD_BUILT_FROM"],"metrics":[],"events":{},"builtFrom":"Base"${fields}}`;
}

// A report's bytes as a file holds it: each object's JSON text followed by a newline.
export function reportBytes(objects: readonly string[]): Uint8Array {
    return utf8ToBytes(
        objects
            .map(function(object) {
                return `${object}\n`;
            })
            .join(''),
    );
}

// The explain report of a steward whose Begin is begin, its declaration holding verify's plan.
export function planWithBegin(begin: string): Uint8Array {
    return reportBytes([begin, declarationOf(VerifyPlanned), EndPassed]);
}

// The explain report the base's own steward prints: built from the base, its declaration holding verify's plan.
export function planFromBase(): Uint8Array {
    return planWithBegin(beginOf('Explain', { commit: BaseCommit, builtFrom: BaseCommit }));
}

// How a part's report ends a step: Passed after starting it, Replayed standing alone, Failed with its Failure, or
// Skipped standing alone with its reason.
export type StepEndingType = 'Passed' | 'Replayed' | 'Failed' | { readonly skipped: string };

export function stepObjects(name: string, phase: string, ending: StepEndingType): string[] {
    if(ending === 'Passed') {
        return [
            `{"type":"StepStarted","name":"${name}","phase":"${phase}"}`,
            `{"type":"StepEnded","name":"${name}","phase":"${phase}","outcome":"Passed","seconds":12.5}`,
        ];
    }
    if(ending === 'Replayed') {
        return [`{"type":"StepEnded","name":"${name}","phase":"${phase}","outcome":"Replayed","seconds":0.4}`];
    }
    if(ending === 'Failed') {
        return [
            `{"type":"StepStarted","name":"${name}","phase":"${phase}"}`,
            `{"type":"Failure","step":"${name}","message":"${name} found a problem"}`,
            `{"type":"StepEnded","name":"${name}","phase":"${phase}","outcome":"Failed","seconds":3.5}`,
        ];
    }
    return [
        `{"type":"StepEnded","name":"${name}","phase":"${phase}","outcome":"Skipped","seconds":0,"reason":"${ending.skipped}"}`,
    ];
}

// What a part's report holds: the steps asked, how each ends when it isn't Passed, fields replacing its Begin's, its
// command when it isn't Verify, and steps it holds beyond the plan's.
export interface PartOptionsInterface {
    readonly asked: readonly string[];
    readonly endings?: Readonly<Record<string, StepEndingType>>;
    readonly begin?: BeginFieldsInterface;
    readonly command?: string;
    readonly extraSteps?: readonly (readonly [string, string])[];
}

// A part's report as its objects, with its exit.
export interface PartReportInterface {
    readonly objects: readonly string[];
    readonly exit: number;
}

/**
 * One part's report and exit, as a steward built from the base writes it for a run of the steps asked: Begin naming
 * the candidate, the base, the build and the steps, then every planned step in order, the ones asked ending as
 * endings says (Passed unless it says otherwise), every other one Skipped as not asked, and a step fail fast leaves
 * behind Skipped saying so. End's outcome and the exit are what the steps decide.
 */
export function partReport(options: PartOptionsInterface): PartReportInterface {
    const objects = [
        beginOf(options.command ?? 'Verify', {
            commit: CandidateCommit,
            base: BaseCommit,
            builtFrom: BaseCommit,
            steps: options.asked,
            ...options.begin,
        }),
    ];
    let failed = false;
    for(const [name, phase] of [...PlannedSteps, ...(options.extraSteps ?? [])]) {
        let ending: StepEndingType;
        if(!options.asked.includes(name)) {
            ending = { skipped: 'not asked' };
        }
        else if(failed) {
            ending = { skipped: 'an earlier step failed' };
        }
        else {
            ending = options.endings?.[name] ?? 'Passed';
        }
        if(ending === 'Failed') {
            failed = true;
        }
        objects.push(...stepObjects(name, phase, ending));
    }
    objects.push(
        failed
            ? '{"type":"End","outcome":"Failed","seconds":16.1}'
            : '{"type":"End","outcome":"Passed","seconds":12.9}',
    );
    return { objects, exit: failed ? 1 : 0 };
}

// A part's report as a runner hands it to a stitch.
export function handed(report: PartReportInterface): StitchPartInterface {
    return { report: reportBytes(report.objects), exit: report.exit };
}

// A part as a runner hands it, its report built by partReport.
export function partOf(options: PartOptionsInterface): StitchPartInterface {
    return handed(partReport(options));
}

// A whole verify handed as a part: every planned step run, and Begin naming no steps.
export function wholeVerify(): StitchPartInterface {
    const whole = partReport({
        asked: PlannedSteps.map(function([name]) {
            return name;
        }),
    });
    return handed({
        objects: [
            beginOf('Verify', { commit: CandidateCommit, base: BaseCommit, builtFrom: BaseCommit }),
            ...whole.objects.slice(1),
        ],
        exit: whole.exit,
    });
}

// A part's report with step's Skipped, not asked, end replaced by the step started and ended Passed, as a steward that
// ran a step it wasn't asked would write it.
export function passingUnasked(report: PartReportInterface, name: string, phase: string): StitchPartInterface {
    const skipped = stepObjects(name, phase, { skipped: 'not asked' }).join('');
    return handed({
        objects: report.objects.flatMap(function(object) {
            return object === skipped ? stepObjects(name, phase, 'Passed') : [object];
        }),
        exit: report.exit,
    });
}
