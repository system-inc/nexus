// What a project checks and needs, as explain's report holds it, and a report said in plain words.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { errorCauseWithoutPath } from '@nexus/source/errors/ErrorNumberException';
import { orderedSteps } from '@nexus/source/steward/commands/StewardCommandFirstParent';
import { StewardVariables } from '@nexus/source/steward/commands/StewardCommandInputs';
import { plain } from '@nexus/source/steward/commands/StewardCommandOutput';
import type { ProjectInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import type {
    ArtifactInterface,
    BeginInterface,
    DeclarationInterface,
    DeclaredCommandInterface,
    DeclaredStepInterface,
    EndInterface,
    FailureInterface,
    FindingInterface,
    InstallInterface,
    LandingInterface,
    MetricInterface,
    PhaseType,
    StepEndedInterface,
} from '@nexus/source/steward/report/StewardReportObjects';
import type { ReadResultType } from '@nexus/source/steward/report/StewardReportReader';
import { readFile, readLog } from '@nexus/source/steward/report/StewardReportReader';
import { RefusedLinePrefixes } from '@nexus/source/steward/report/StewardReportReading';
import type { NoteKindType, ReasonType, Refusal } from '@nexus/source/steward/report/StewardReportReasons';
import { EndLinePrefix, FramePrefix } from '@nexus/source/steward/report/StewardReportWriter';
import { compareCodePoints } from '@nexus/source/text/String';

// The commands a declaration may hold, in the order the contract lists them.
const declaredCommands: readonly {
    readonly command: DeclaredCommandInterface['command'];
    readonly held: (project: ProjectInterface) => ProjectInterface['verify'];
}[] = [
    { command: 'Verify', held: (project) => project.verify },
    { command: 'Measure', held: (project) => project.measure },
    { command: 'Release', held: (project) => project.release },
    { command: 'Generate', held: (project) => project.generate },
];

/*
 * What the project checks and needs, as explain's report holds it. Its inputs name every STEWARD_ variable, since run
 * reads each of them strictly before any step, and then the project's own. Each command's steps hold the library's
 * FirstParent, since any command that runs steps may run on Land or Proof with a base, and a report that shows a step
 * the declaration never named would leave a person asking where it came from; its description says it is the
 * library's and when it runs. It holds builtFrom when the project's steward must be built from the base, and install, the install explain
 * derived for this run, when it is given: deriving reads the project's pins, so only explain does it, and help, which
 * says the steps alone, never does.
 */
export function declarationOf(project: ProjectInterface, install?: InstallInterface): DeclarationInterface {
    const commands: DeclaredCommandInterface[] = [];
    for(const known of declaredCommands) {
        const held = known.held(project);
        if(held === undefined) {
            continue;
        }
        const steps = orderedSteps(held, true);
        commands.push({
            command: known.command,
            steps: steps.map((step) => ({
                name: step.name,
                phase: step.phase,
                ...(step.description !== undefined && step.description !== '' ? { description: step.description } : {}),
            })),
        });
    }
    return {
        type: 'Declaration',
        commands,
        toolchains: project.toolchains ?? new Map(),
        inputs: [...StewardVariables, ...(project.inputs ?? [])],
        metrics: project.metrics ?? [],
        events: project.events ?? [],
        ...(project.builtFrom === 'Base' ? { builtFrom: 'Base' } : {}),
        ...(install !== undefined ? { install } : {}),
    };
}

function phaseColumn(phase: PhaseType): string {
    return phase.padEnd(10);
}

// Each step in the order it runs, its phase, its name and, where the project gives one, what it does, the
// descriptions lined up after the longest name.
export function describeSteps(steps: readonly DeclaredStepInterface[]): string {
    let nameWidth = 0;
    for(const step of steps) {
        nameWidth = Math.max(nameWidth, [...plain(step.name)].length);
    }
    let words = '';
    for(const step of steps) {
        const phase = phaseColumn(step.phase);
        if(step.description === undefined) {
            words += `  ${phase} ${plain(step.name)}\n`;
            continue;
        }
        const name = plain(step.name);
        words += `  ${phase} ${name}${' '.repeat(Math.max(0, nameWidth - [...name].length))}  ${plain(step.description)}\n`;
    }
    return words;
}

// A declaration in plain words.
export function describeDeclaration(project: string, declaration: DeclarationInterface): string {
    const held = [...declaration.commands.map((declared) => declared.command.toLowerCase()), 'explain'];
    let words = `${plain(project)} holds ${held.join(', ')}.\n`;
    for(const declared of declaration.commands) {
        words += `\n${declared.command.toLowerCase()} runs, in order:\n`;
        if(declared.steps.length === 0) {
            words += '  no steps\n';
        }
        words += describeSteps(declared.steps);
    }
    words += '\nToolchains it needs:\n';
    if(declaration.toolchains.size === 0) {
        words += '  none\n';
    }
    for(const name of [...declaration.toolchains.keys()].sort(compareCodePoints)) {
        words += `  ${plain(name)} ${plain(declaration.toolchains.get(name) ?? '')}\n`;
    }
    words += '\nInputs it reads:\n';
    for(const input of declaration.inputs) {
        words += `  ${plain(input)}\n`;
    }
    words += '\nMetrics it measures:\n';
    if(declaration.metrics.length === 0) {
        words += '  none\n';
    }
    for(const metric of declaration.metrics) {
        words += `  ${plain(metric.name)}, in ${plain(metric.unit)}, ${metric.better.toLowerCase()} is better\n`;
    }
    words += '\nEvents it prints:\n';
    if(declaration.events.length === 0) {
        words += '  none\n';
    }
    for(const event of declaration.events) {
        words += `  ${plain(event.name)}: ${event.fields.map((field) => `${plain(field.name)} ${field.type}`).join(', ')}\n`;
    }
    if(declaration.builtFrom === 'Base') {
        words += "\nIts steward must be built from the base, so a change can't exempt itself.\n";
    }
    if(declaration.install !== undefined) {
        // An install may hold thousands of modules, so it is said by how many of each system, and the files it came from.
        const systems = new Map<string, number>();
        for(const installed of declaration.install.modules) {
            systems.set(installed.system, (systems.get(installed.system) ?? 0) + 1);
        }
        const counted = [...systems].map(([system, total]) => `${String(total)} ${system}`);
        words += `\nIts install: ${counted.length === 0 ? 'no modules' : `${counted.join(', ')} modules`}, derived from ${
            declaration.install.paths.length === 0 ? 'no files' : declaration.install.paths.map(plain).join(', ')
        }.\n`;
    }
    return words;
}

// Tells a log from a file: a log holds frame lines, and a file's every line is a JSON object. A line under a prefix
// refused by name marks a log too, so the log reader refuses it saying which prefix.
function isLog(bytes: Uint8Array): boolean {
    const text = new TextDecoder().decode(bytes);
    const prefixes = [FramePrefix, EndLinePrefix, ...RefusedLinePrefixes.keys()];
    return text.split('\n').some((line) => prefixes.some((prefix) => line.startsWith(prefix)));
}

// Each reason a report is refused for in words, so a person learns why without the contract open beside them.
const refusalWords: ReadonlyMap<ReasonType, string> = new Map<ReasonType, string>([
    ['LineTooLong', 'a frame line is longer than any runner keeps'],
    ['ReportTooLarge', "the report's frames on the log are larger than a runner holds"],
    ['FrameMalformed', "a frame line doesn't parse"],
    ['PieceMissing', "an object's pieces stopped before its last"],
    ['PieceOutOfOrder', 'a frame came out of order'],
    ['EndLineRepeated', 'the report ended twice'],
    ['ObjectTooLarge', 'an object is cut into more pieces than a report allows'],
    ['EndLineMissing', 'the log ended with no end line, so the report was cut off'],
    ['CountDisagrees', 'the end line counts another number of objects than arrived'],
    ['HashDisagrees', "the end line's sha256 isn't the report's"],
    ['NotJson', "an object isn't JSON"],
    ['TypeUnknown', "an object's type isn't one the contract knows"],
    ['VersionUnknown', "the report is of a format or version this reader doesn't know"],
    ['FieldMissing', 'an object lacks a field it needs'],
    ['FieldWrongType', 'a field holds another type than it takes'],
    ['ValueNotInSet', 'a field holds a value outside its set'],
    ['FieldPastBound', "a field, or a type's objects, is past its bound"],
    ['FieldUnknown', "an object holds a field its type doesn't list"],
    ['FirstNotBegin', "the report doesn't start with Begin, or starts twice"],
    ['ObjectMisplaced', 'an object is where its type may not be'],
    ['StepOverlaps', 'a step started while another was open'],
    ['StepNotStarted', 'a step ended that never started'],
    ['StepRepeated', 'a step started or ended twice'],
    ['StepUnknown', 'an object names a step the report never started'],
    ['EventUndeclared', "an event doesn't match its declaration"],
]);

function describeRefusal(path: string, refusal: Refusal): string {
    let words = `The report ${JSON.stringify(path)} doesn't read, so it is no report: ${refusalWords.get(refusal.reason) ?? refusal.reason} (${refusal.reason}`;
    if(refusal.line > 0) {
        words += `, line ${String(refusal.line)}`;
    }
    if(refusal.object > 0) {
        words += `, object ${String(refusal.object)}`;
    }
    if(refusal.field !== undefined) {
        words += `, field ${plain(refusal.field)}`;
    }
    words += ').';
    if(refusal.named !== undefined) {
        words += ` ${plain(refusal.named)}.`;
    }
    return `${words} ${String(refusal.early)} objects read before it.\n`;
}

// Each note a reader adds, in words.
const noteWords: ReadonlyMap<NoteKindType, string> = new Map<NoteKindType, string>([
    ['EndMissing', 'the report has no End, so the steward stopped before it finished'],
    ['StepNeverEnded', 'a step started and never ended'],
    ['FailureNotSaid', 'a step failed and no Failure says why'],
    ['ExitUnknown', "the exit code is outside the contract's table"],
    ['ReportSaysFailed', 'the report says it failed, whatever the exit said'],
    ['EndDisagreesWithExit', "the report's End names another outcome than the exit"],
]);

// A report that read, in plain words: what ran, what failed and why, what was measured.
function describeRead(result: ReadResultType): string {
    let begin: BeginInterface | undefined;
    let end: EndInterface | undefined;
    const failures: FailureInterface[] = [];
    const findings: FindingInterface[] = [];
    const metrics: MetricInterface[] = [];
    const artifacts: ArtifactInterface[] = [];
    let landing: LandingInterface | undefined;
    const started = new Map<string, PhaseType>();
    const stepOrder: string[] = [];
    const ended = new Map<string, StepEndedInterface>();
    for(const read of result.objects) {
        switch(read.object.type) {
            case 'Begin':
                begin = read.object;
                break;
            case 'End':
                end = read.object;
                break;
            case 'StepStarted':
                started.set(read.object.name, read.object.phase);
                stepOrder.push(read.object.name);
                break;
            case 'StepEnded':
                if(!started.has(read.object.name)) {
                    stepOrder.push(read.object.name);
                }
                ended.set(read.object.name, read.object);
                break;
            case 'Failure':
                failures.push(read.object);
                break;
            case 'Finding':
                findings.push(read.object);
                break;
            case 'Metric':
                metrics.push(read.object);
                break;
            case 'Artifact':
                artifacts.push(read.object);
                break;
            case 'Landing':
                landing = read.object;
                break;
            case 'Machine':
            case 'UnitEnded':
            case 'Count':
            case 'Event':
            case 'Baseline':
            case 'Declaration':
                break;
        }
    }

    let words = `${begin?.command ?? 'Verify'} of ${plain(begin?.project ?? '')}`;
    // The event is said first, so a person never takes a proof for a land.
    if(begin?.event !== undefined) {
        words += ` on ${begin.event}`;
    }
    if(begin?.commit !== undefined) {
        words += ` at ${begin.commit}`;
    }
    if(begin?.base !== undefined) {
        words += ` against ${begin.base}`;
    }
    if(begin?.steps !== undefined) {
        words += `, the steps ${begin.steps.map(plain).join(', ')} alone`;
    }
    words += `: ${result.outcome}`;
    if(end !== undefined) {
        words += ` in ${end.seconds.toFixed(1)}s`;
    }
    words += '.\n';

    if(stepOrder.length > 0) {
        words += '\nSteps:\n';
    }
    for(const name of stepOrder) {
        const stepEnded = ended.get(name);
        if(stepEnded === undefined) {
            words += `  ${plain(name)} (${started.get(name) ?? ''}): started, never ended\n`;
        }
        else if(stepEnded.outcome === 'Skipped') {
            const why = stepEnded.reason === undefined ? '' : `, ${plain(stepEnded.reason)}`;
            words += `  ${plain(name)} (${stepEnded.phase}): Skipped${why}, not judged\n`;
        }
        else {
            words += `  ${plain(name)} (${stepEnded.phase}): ${stepEnded.outcome} in ${stepEnded.seconds.toFixed(1)}s\n`;
        }
    }

    if(failures.length > 0) {
        words += '\nWhat failed, and why:\n';
    }
    for(const failure of failures) {
        words += `  ${plain(failure.step)}: ${plain(failure.message)}\n`;
        if(failure.where !== undefined) {
            words += `    in ${plain(failure.where)}\n`;
        }
        if(failure.test !== undefined) {
            words += `    test ${plain(failure.test)}\n`;
        }
        if(failure.file !== undefined) {
            words += `    at ${plain(failure.file)}${failure.line !== undefined ? `:${String(failure.line)}` : ''}\n`;
        }
        for(const line of failure.lines ?? []) {
            words += `    | ${plain(line)}\n`;
        }
        if(failure.rerun !== undefined) {
            words += `    rerun it alone: ${plain(failure.rerun)}\n`;
        }
    }

    if(findings.length > 0) {
        words += '\nFindings:\n';
    }
    for(const finding of findings) {
        // A finding about no file, such as a measurement that failed, is said by its rule alone.
        let place = finding.file === undefined ? '' : `${plain(finding.file)} `;
        if(finding.line !== undefined) {
            place = `${place.trimEnd()}:${String(finding.line)}`;
            if(finding.column !== undefined) {
                place += `:${String(finding.column)}`;
            }
            place += ' ';
        }
        words += `  ${place}${plain(finding.rule)}: ${plain(finding.message)} (${plain(finding.step)})\n`;
        for(const line of finding.lines ?? []) {
            words += `    | ${plain(line)}\n`;
        }
    }

    if(metrics.length > 0) {
        words += '\nMeasured:\n';
    }
    for(const metric of metrics) {
        if(metric.value !== undefined) {
            words += `  ${plain(metric.name)}: ${String(metric.value)} ${plain(metric.unit)}, ${metric.better.toLowerCase()} is better\n`;
            continue;
        }
        words += `  ${plain(metric.name)}: not taken, ${metric.measured}\n`;
    }

    if(artifacts.length > 0) {
        words += '\nMade:\n';
    }
    for(const artifact of artifacts) {
        words += `  ${plain(artifact.name)}, ${String(artifact.bytes)} bytes, sha256 ${artifact.sha256}`;
        if(artifact.where !== undefined) {
            words += `, published to ${plain(artifact.where)}`;
        }
        words += '\n';
    }
    if(landing !== undefined) {
        words += `\nIt lands the tree ${landing.tree}: ${plain(landing.message)}\n`;
        for(const skipped of landing.measureSkipped ?? []) {
            words += `  ${plain(skipped.step)} measured nothing: ${plain(skipped.reason)}\n`;
        }
    }

    if(result.answer === 'Read' && result.notes.length > 0) {
        words += '\nNotes:\n';
        for(const note of result.notes) {
            words += `  ${noteWords.get(note.kind) ?? note.kind}${note.step !== undefined ? `: ${plain(note.step)}` : ''}\n`;
        }
    }
    return words;
}

// Reads the report at path, a file of plain lines or a log holding frames, and says it in plain words, readable false
// when it doesn't read, having said why. It is handed no exit code, so the outcome is the report's own End, and no
// event declaration, since it says what a report holds rather than judging it for a runner.
export function explainReportAt(
    path: string,
    workingDirectory: string,
): { readonly words: string; readonly readable: boolean } {
    const full = NodePath.isAbsolute(path) ? path : NodePath.join(workingDirectory, path);
    let bytes: Uint8Array;
    try {
        bytes = NodeFileSystem.readFileSync(full);
    }
    catch(error) {
        return {
            words: `The report ${JSON.stringify(path)} can't be read: ${errorCauseWithoutPath(error)}.\n`,
            readable: false,
        };
    }
    const result = isLog(bytes) ? readLog(bytes, {}) : readFile(bytes, {});
    if(result.answer === 'Refused') {
        return { words: describeRefusal(path, result.refusal), readable: false };
    }
    return { words: describeRead(result), readable: true };
}
