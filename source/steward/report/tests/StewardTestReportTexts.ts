// What the report's reading tests share: objects as the JSON text a steward prints them, a log built from them
// frame by frame, a file built from them line by line, and the answer a reader must give, stated by hand so a
// reader's mistake can't confirm itself.

// Dependencies - Nexus
import { bytesToBase64, bytesToHex, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { sha256 } from '@nexus/source/security/cryptography/Hash';
import type { OutcomeType } from '@nexus/source/steward/report/StewardReportObjects';
import type { ReadOptions, ReadResultType } from '@nexus/source/steward/report/StewardReportReader';
import { readFile, readLog } from '@nexus/source/steward/report/StewardReportReader';
import type { NoteKindType, ReasonType } from '@nexus/source/steward/report/StewardReportReasons';
import type { EventDeclarationInterface } from '@nexus/source/steward/report/StewardReportState';

// The objects most tests are built from.
export const BeginVerify =
    '{"type":"Begin","format":"StewardReport","version":1,"command":"Verify","project":"example","commit":"0123456789abcdef0123456789abcdef01234567"}';
export const MachineText =
    '{"type":"Machine","model":"Mac16,9","chip":"Apple M4 Max","cores":16,"memoryBytes":68719476736,"os":"macOS","osVersion":"27.2","load":2.4,"toolchains":{"go":"1.27.4"}}';
export const BuildStarted = '{"type":"StepStarted","name":"Build","phase":"Build"}';
export const BuildPassed = '{"type":"StepEnded","name":"Build","phase":"Build","outcome":"Passed","seconds":41.2}';
export const TestsStarted = '{"type":"StepStarted","name":"Tests","phase":"Test"}';
export const TestsPassed =
    '{"type":"StepEnded","name":"Tests","phase":"Test","outcome":"Passed","seconds":778.3,"parts":[{"name":"plain","seconds":512},{"name":"race","seconds":266.3,"beside":true}]}';
export const TestsFailed = '{"type":"StepEnded","name":"Tests","phase":"Test","outcome":"Failed","seconds":96.4}';
export const TestsFailure =
    '{"type":"Failure","step":"Tests","where":"reader","test":"TestFrames","file":"reader/frames_test.go","line":88,"message":"a frame out of order was read","lines":["frames_test.go:88: got Read, want Refused"],"rerun":"go test ./reader -run \'^TestFrames$\'"}';
export const UnitPassed =
    '{"type":"UnitEnded","step":"Tests","name":"reader","outcome":"Passed","seconds":12.5,"shard":{"index":2,"of":3},"why":"its imports changed","slowest":{"name":"TestFrames","seconds":4.1}}';
export const CountReplayed = '{"type":"Count","step":"Tests","name":"packages replayed","value":441}';
export const EndPassed = '{"type":"End","outcome":"Passed","seconds":830.1}';
export const EndFailed = '{"type":"End","outcome":"Failed","seconds":148.0}';
export const VerifyLanding =
    '{"type":"Landing","tree":"89abcdef0123456789abcdef0123456789abcdef","message":"Integrate the reader\'s frames\\n\\nTask: #example"}';
export const MeasureNotQuiet = '{"type":"Metric","name":"cold root","unit":"s","better":"Lower","measured":"NotQuiet"}';
export const MeasureMeasured =
    '{"type":"Metric","name":"warm root","value":0.42,"unit":"s","better":"Lower","measured":"Measured"}';
export const BaselineSmall = '{"type":"Baseline","value":{"schema":3,"checks":{"warm root":0.42}}}';
export const BlockBuiltEvent =
    '{"type":"Event","name":"BlockBuilt","fields":{"block":"stage3","units":120,"replayed":118,"vouched":true}}';
export const MeasureStarted = '{"type":"StepStarted","name":"Measure","phase":"Measure"}';
export const MeasurePassed =
    '{"type":"StepEnded","name":"Measure","phase":"Measure","outcome":"Passed","seconds":202.6}';
export const BeginMeasure =
    '{"type":"Begin","format":"StewardReport","version":1,"command":"Measure","project":"example"}';
export const BeginExplain =
    '{"type":"Begin","format":"StewardReport","version":1,"command":"Explain","project":"example"}';
export const ExplainDeclared =
    '{"type":"Declaration","commands":{"Verify":{"steps":[{"name":"Build","phase":"Build"},{"name":"Tests","phase":"Test"}]}},"toolchains":{"go":"1.27.4"},"inputs":["STEWARD_EVENT","STEWARD_CACHE"],"metrics":[{"name":"warm root","unit":"s","better":"Lower"}],"events":{"BlockBuilt":{"block":"String","units":"Number","replayed":"Number","vouched":"Boolean"}}}';
export const EndExplainPassed = '{"type":"End","outcome":"Passed","seconds":0.2}';

// The commit a run of named steps is judged against, and the one its steward was built from.
export const BaseCommit = '89abcdef0123456789abcdef0123456789abcdef';

// A whole green verify report: what most refusals are cut from.
export const GreenVerify: readonly string[] = [
    BeginVerify,
    MachineText,
    BuildStarted,
    BuildPassed,
    TestsStarted,
    TestsPassed,
    EndPassed,
];

// A verify report whose tests failed and said why.
export const RedVerify: readonly string[] = [
    BeginVerify,
    BuildStarted,
    BuildPassed,
    TestsStarted,
    TestsFailure,
    TestsFailed,
    EndFailed,
];

// The one event the event tests print, declared as a runner hands it to a reader.
export const BlockBuiltDeclaration: EventDeclarationInterface = {
    events: [
        {
            name: 'BlockBuilt',
            fields: [
                { name: 'block', type: 'String' },
                { name: 'units', type: 'Number' },
                { name: 'replayed', type: 'Number' },
                { name: 'vouched', type: 'Boolean' },
            ],
        },
    ],
};

// A failure of the tests whose message is length characters long.
export function failureWithMessage(length: number): string {
    return `{"type":"Failure","step":"Tests","message":"${'m'.repeat(length)}"}`;
}

// Text with the first occurrence of search replaced, or unchanged when there is none. Unlike String.replace, a `$`
// in the replacement means itself.
export function replacedFirst(text: string, search: string, replacement: string): string {
    const index = text.indexOf(search);
    if(index === -1) {
        return text;
    }
    return text.slice(0, index) + replacement + text.slice(index + search.length);
}

// The line at index, which a test names knowing it is there.
export function lineAt(lines: readonly string[], index: number): string {
    const line = lines[index];
    if(line === undefined) {
        throw new Error(`a test names line ${String(index)} of ${String(lines.length)}`);
    }
    return line;
}

// Objects with the object at index (from 0) replaced by text.
export function replacedAt(objects: readonly string[], index: number, text: string): string[] {
    return objects.map(function(object, objectIndex) {
        return objectIndex === index ? text : object;
    });
}

// Objects with texts inserted before index (from 0).
export function inserted(objects: readonly string[], index: number, ...texts: string[]): string[] {
    return [...objects.slice(0, index), ...texts, ...objects.slice(index)];
}

export const FramePrefix = 'steward-report: ';

export const EndPrefix = 'steward-report-end: ';

// How many of an object's bytes one frame carries when a test doesn't choose: base64 of it, with the prefix and
// three numbers, stays under the 16,384-byte line.
export const PieceBytesMost = 12000;

function frameLine(object: number, piece: number, pieces: number, data: Uint8Array): string {
    return `${FramePrefix}${String(object)} ${String(piece)}/${String(pieces)} ${bytesToBase64(data)}`;
}

// One object's bytes cut into pieces of at most pieceBytes bytes, each printed as a frame line. Bytes rather than
// text, so a test can frame an object that isn't valid UTF-8.
export function frameBytes(object: number, data: Uint8Array, pieceBytes: number): string[] {
    const pieces = Math.floor((data.length + pieceBytes - 1) / pieceBytes);
    const lines: string[] = [];
    for(let piece = 0; piece < pieces; piece++) {
        const start = piece * pieceBytes;
        const end = Math.min(start + pieceBytes, data.length);
        lines.push(frameLine(object, piece + 1, pieces, data.subarray(start, end)));
    }
    return lines;
}

// One object's text cut into pieces of at most pieceBytes bytes, each printed as a frame line.
export function frames(object: number, text: string, pieceBytes: number): string[] {
    return frameBytes(object, utf8ToBytes(text), pieceBytes);
}

// One object's text cut into exactly pieces pieces, as near equal as bytes allow, each printed as a frame line.
export function framesInPieces(object: number, text: string, pieces: number): string[] {
    const data = utf8ToBytes(text);
    const lines: string[] = [];
    for(let piece = 0; piece < pieces; piece++) {
        const start = Math.floor((piece * data.length) / pieces);
        const end = Math.floor(((piece + 1) * data.length) / pieces);
        lines.push(frameLine(object, piece + 1, pieces, data.subarray(start, end)));
    }
    return lines;
}

// Every object's text, each followed by a newline: a file's whole text, and what the end line's sha256 is of.
export function wholeReport(objects: readonly string[]): string {
    return objects
        .map(function(text) {
            return `${text}\n`;
        })
        .join('');
}

// The end line closing objects, with their count and the sha256 of the whole report.
export function endLine(objects: readonly string[]): string {
    const sum = bytesToHex(sha256(utf8ToBytes(wholeReport(objects))));
    return `${EndPrefix}${String(objects.length)} ${sum}`;
}

// Every object printed in frames of the default size, without the end line.
export function framedLines(objects: readonly string[]): string[] {
    return objects.flatMap(function(text, index) {
        return frames(index + 1, text, PieceBytesMost);
    });
}

// A whole log's lines for objects: every frame, then the end line.
export function framedLog(objects: readonly string[]): string[] {
    return [...framedLines(objects), endLine(objects)];
}

// A log's bytes, each line followed by a newline.
export function logOf(lines: readonly string[]): Uint8Array {
    return utf8ToBytes(`${lines.join('\n')}\n`);
}

// A file's bytes: each object's text followed by a newline.
export function fileOf(objects: readonly string[]): Uint8Array {
    return utf8ToBytes(wholeReport(objects));
}

// One note of a report that read, with the step it names when it names one.
export interface ExpectedNoteInterface {
    readonly note: NoteKindType;
    readonly step?: string;
}

// The answer a reader must give, stated by hand: Read with its outcome, notes and the objects' texts as they
// arrived, or Refused with the reason, where it was found, and how many objects were read before it.
export type ExpectedAnswerType =
    | {
          readonly answer: 'Read';
          readonly outcome: OutcomeType;
          readonly notes: readonly ExpectedNoteInterface[];
          readonly objects: readonly string[];
      }
    | {
          readonly answer: 'Refused';
          readonly reason: ReasonType;
          readonly line: number;
          readonly object: number;
          readonly field: string | undefined;
          readonly early: number;
      };

export function read(
    outcome: OutcomeType,
    objects: readonly string[],
    ...notes: ExpectedNoteInterface[]
): ExpectedAnswerType {
    return { answer: 'Read', outcome, notes, objects };
}

// A refusal about frames, found on a log's line.
export function refusedAtLine(reason: ReasonType, line: number, early: number): ExpectedAnswerType {
    return { answer: 'Refused', reason, line, object: 0, field: undefined, early };
}

// A refusal about an object and, where it names one, its field, with every object before it read.
export function refusedAtObject(reason: ReasonType, object: number, field?: string): ExpectedAnswerType {
    return { answer: 'Refused', reason, line: 0, object, field, early: object - 1 };
}

// A refusal found at no line or object, such as a log ending with no end line.
export function refusedWhole(reason: ReasonType, early: number): ExpectedAnswerType {
    return { answer: 'Refused', reason, line: 0, object: 0, field: undefined, early };
}

// Holds a reader's answer to the one stated.
export function expectAnswer(result: ReadResultType, expected: ExpectedAnswerType): void {
    if(expected.answer === 'Refused') {
        if(result.answer !== 'Refused') {
            throw new Error(`the report read, where it should be refused ${expected.reason}`);
        }
        Assert.equal(
            {
                reason: result.refusal.reason,
                line: result.refusal.line,
                object: result.refusal.object,
                field: result.refusal.field,
                early: result.refusal.early,
            },
            {
                reason: expected.reason,
                line: expected.line,
                object: expected.object,
                field: expected.field,
                early: expected.early,
            },
        );
        return;
    }
    if(result.answer !== 'Read') {
        throw new Error(`the report was refused: ${result.refusal.message}`);
    }
    Assert.equal(result.outcome, expected.outcome);
    Assert.equal(
        result.notes.map(function(note) {
            return note.step === undefined ? { note: note.kind } : { note: note.kind, step: note.step };
        }),
        expected.notes,
    );
    Assert.equal(
        result.objects.map(function(object) {
            return object.text;
        }),
        expected.objects,
    );
}

// Reads a log's lines with the options and holds the answer to the one stated.
export function expectLog(lines: readonly string[], options: ReadOptions, expected: ExpectedAnswerType): void {
    expectAnswer(readLog(logOf(lines), options), expected);
}

// Reads a log's lines under exit 0 and holds the answer to the refusal stated, its message naming name, since a
// reader that refuses a name by name says which name it refused.
export function expectLogRefusedByName(lines: readonly string[], expected: ExpectedAnswerType, name: string): void {
    const result = readLog(logOf(lines), { exit: 0 });
    expectAnswer(result, expected);
    if(result.answer === 'Refused') {
        Assert.contains(result.refusal.message, name, `the refusal doesn't name ${name}: ${result.refusal.message}`);
    }
}

// Reads a file's bytes with the options and holds the answer to the one stated.
export function expectFile(bytes: Uint8Array, options: ReadOptions, expected: ExpectedAnswerType): void {
    expectAnswer(readFile(bytes, options), expected);
}

// The green verify report on a log with its object at index (from 0) replaced by text, refused at that object.
export function expectObjectRefused(index: number, text: string, reason: ReasonType, field?: string): void {
    expectLog(framedLog(replacedAt(GreenVerify, index, text)), { exit: 0 }, refusedAtObject(reason, index + 1, field));
}

// A report of objects on a log that reads as outcome under exit, with no notes.
export function expectReads(objects: readonly string[], exit: number, outcome: OutcomeType): void {
    expectLog(framedLog(objects), { exit }, read(outcome, objects));
}
