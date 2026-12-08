// A run's report as the JSON values its objects' text holds, read back through the report's own strict reader, so a
// command test holds what a steward printed with Assert.equal, an object's keys in any order; and the objects most
// tests expect, written as those values. A run in a test reads a clock that stands still unless the test moves it, so
// every seconds field is 0 there.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import type {
    CommandType,
    OutcomeType,
    PhaseType,
    StewardRunEventType,
} from '@nexus/source/steward/report/StewardReportObjects';
import type { ReadResultType } from '@nexus/source/steward/report/StewardReportReader';
import { readFile, readLog } from '@nexus/source/steward/report/StewardReportReader';
import type { RanInterface } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { decodeJsonValue } from '@nexus/source/steward/tests/StewardTestJson';
import type { StrictJsonValueType } from '@nexus/source/structured-text/json/StrictJson';

// One object of a report as a JSON value: its members by key.
export type ReportJsonType = Readonly<Record<string, StrictJsonValueType | undefined>>;

// What a Begin names beside its command and project, each absent when the run names none.
export interface BeginFieldsInterface {
    readonly commit?: string;
    readonly base?: string;
    readonly builtFrom?: string;
    readonly steps?: readonly string[];
    readonly event?: StewardRunEventType;
}

// A Begin of the example project for command, naming what fields give.
export function beginJson(command: CommandType, fields: BeginFieldsInterface = {}): ReportJsonType {
    return { type: 'Begin', format: 'StewardReport', version: 1, command, project: 'example', ...fields };
}

export function startedJson(name: string, phase: PhaseType): ReportJsonType {
    return { type: 'StepStarted', name, phase };
}

export function endedJson(
    name: string,
    phase: PhaseType,
    outcome: 'Passed' | 'Failed' | 'Skipped' | 'Replayed',
): ReportJsonType {
    return { type: 'StepEnded', name, phase, outcome, seconds: 0 };
}

// A step Skipped with the reason the report holds.
export function skippedJson(name: string, phase: PhaseType, reason: string): ReportJsonType {
    return { type: 'StepEnded', name, phase, outcome: 'Skipped', seconds: 0, reason };
}

// A step a verify of named steps wasn't asked: Skipped, standing alone, saying so.
export function notAskedJson(name: string, phase: PhaseType): ReportJsonType {
    return skippedJson(name, phase, 'not asked');
}

export function failureJson(step: string, message: string): ReportJsonType {
    return { type: 'Failure', step, message };
}

// The report's End without its reason: a run that judged nothing words why in its own way, which a test takes apart
// with endReasonApart and holds on its own.
export function endJson(outcome: OutcomeType): ReportJsonType {
    return { type: 'End', outcome, seconds: 0 };
}

function isReportObject(value: StrictJsonValueType): value is ReportJsonType {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The objects of a report that read whole with no note, as JSON values; anything else throws, saying why.
function objectsOf(result: ReadResultType, saying: string): ReportJsonType[] {
    if(result.answer !== 'Read') {
        throw new Error(`the report ${saying} refused for ${result.refusal.reason}`);
    }
    if(result.notes.length > 0) {
        throw new Error(`the report ${saying} read with notes, and a steward's own report earns none`);
    }
    return result.objects.map(function(read) {
        const value = decodeJsonValue(read.text, `object ${String(read.number)}`);
        if(!isReportObject(value)) {
            throw new Error(`object ${String(read.number)} is no JSON object`);
        }
        return value;
    });
}

// The report a run framed on its standard output, read handed the run's exit.
export function reportJsonOf(ran: RanInterface): ReportJsonType[] {
    return objectsOf(
        readLog(utf8ToBytes(ran.standardOutput), { exit: ran.exit }),
        `on standard output\n${ran.standardOutput}`,
    );
}

// The report a run wrote to path under its project's root, as --report names it, read handed the run's exit.
export function reportJsonInFile(ran: RanInterface, path: string): ReportJsonType[] {
    return objectsOf(
        readFile(requireSuccessOutcome(File.readBytes(Path.join(ran.directory, ...path.split('/')))).bytes, {
            exit: ran.exit,
        }),
        `in ${path}`,
    );
}

// The objects with End's reason taken out, and the reason apart, empty when End holds none. The contract leaves the
// reason's words to the implementation (Report.md, End), so a test holds the objects whole and the reason to what it
// must say.
export function endReasonApart(objects: readonly ReportJsonType[]): {
    readonly objects: ReportJsonType[];
    readonly reason: string;
} {
    let reason = '';
    const kept = objects.map(function(object) {
        if(object.type !== 'End') {
            return object;
        }
        const { reason: endReason, ...rest } = object;
        reason = typeof endReason === 'string' ? endReason : '';
        return rest;
    });
    return { objects: kept, reason };
}

// Whether any line of standard output is a frame or an end line.
export function holdsFrames(output: string): boolean {
    return output
        .split('\n')
        .some((line) => line.startsWith('steward-report:') || line.startsWith('steward-report-end:'));
}

// Every file under directory, by its path relative to it with forward slashes, to its content.
export function filesUnder(directory: string): Record<string, string> {
    const files: Record<string, string> = {};
    for(const entry of requireSuccessOutcome(Directory.list(directory, { recursive: true })).entries) {
        if(entry.type !== 'Directory') {
            files[entry.name.split(Path.separator).join('/')] = requireSuccessOutcome(
                File.readText(Path.join(directory, entry.name)),
            ).text;
        }
    }
    return files;
}
