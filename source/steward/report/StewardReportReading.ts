// One reader's walk through one report: each log line or file line in turn, each object checked as its last piece
// arrives, and the answer once the report has ended.

// Dependencies - Nexus
import { base64ToBytes, bytesToAscii, bytesToBase64, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { decodeObject } from '@nexus/source/steward/report/StewardReportDecode';
import type { OutcomeType } from '@nexus/source/steward/report/StewardReportObjects';
import type {
    NoteInterface,
    ReadObjectInterface,
    ReadOptions,
    ReadResultType,
} from '@nexus/source/steward/report/StewardReportReader';
import { Refusal } from '@nexus/source/steward/report/StewardReportReasons';
import type { ProblemInterface } from '@nexus/source/steward/report/StewardReportShape';
import { plainProblem, ReportFramesBound } from '@nexus/source/steward/report/StewardReportShape';
import { StewardReportState } from '@nexus/source/steward/report/StewardReportState';
import {
    EndLinePrefix,
    FrameLineBound,
    FramePrefix,
    PiecesBound,
} from '@nexus/source/steward/report/StewardReportWriter';
import { isLowercaseHex } from '@nexus/source/validation/StringForm';

// The exit codes contract/Commands.md names. Every other code reads as not good.
export const ExitOutcomes: ReadonlyMap<number, OutcomeType> = new Map<number, OutcomeType>([
    [0, 'Passed'],
    [1, 'Failed'],
    [2, 'Refused'],
    [75, 'NotNow'],
    [124, 'TimedOut'],
]);

// The prefixes of a frame and an end line that a steward outside this contract writes, each to this contract's own.
// A line starting with one is refused by name, FrameMalformed at its line, so such a log says which prefix it holds
// rather than reading as a log with no frames and no end line.
export const RefusedLinePrefixes: ReadonlyMap<string, string> = new Map<string, string>([
    ['steward-record:', FramePrefix],
    ['steward-record-end:', EndLinePrefix],
]);

interface PendingObjectInterface {
    readonly number: number;
    readonly pieces: number;
    nextPiece: number;
    readonly parts: Uint8Array[];
}

function lineProblem(reason: ProblemInterface['reason'], line: number): ProblemInterface {
    return { reason, line, objectNumber: 0 };
}

function startsWith(line: Uint8Array, prefix: string): boolean {
    if(line.length < prefix.length) {
        return false;
    }
    for(let index = 0; index < prefix.length; index++) {
        if(line[index] !== prefix.charCodeAt(index)) {
            return false;
        }
    }
    return true;
}

// The largest number every implementation holds a frame's numbers to: a 64-bit signed integer's, at which Go's reader
// holds anything larger.
const largestHeldDigits = '9223372036854775807';

// Compares two decimals of digits alone with no leading zero, exactly, at any length: below zero when first is less.
function compareDecimals(first: string, second: string): number {
    if(first.length !== second.length) {
        return first.length - second.length;
    }
    return first < second ? -1 : first > second ? 1 : 0;
}

// Reads a decimal of 1 or more with no leading zero. A number past what a float holds exactly is held at the largest
// it does, which is past any object, piece or count a reader expects and so never matches one.
function parsePositive(digits: string): number | undefined {
    if(!/^[1-9][0-9]*$/u.test(digits)) {
        return undefined;
    }
    if(compareDecimals(digits, String(Number.MAX_SAFE_INTEGER)) > 0) {
        return Number.MAX_SAFE_INTEGER;
    }
    return Number(digits);
}

// Parses `steward-report-end: <objects> <sha256>`, the count in decimal with no leading zero and the sha256 in
// lowercase hex.
function parseEndLine(line: string): { readonly count: number; readonly digest: string } | undefined {
    const prefix = `${EndLinePrefix} `;
    if(!line.startsWith(prefix)) {
        return undefined;
    }
    const rest = line.slice(prefix.length);
    const space = rest.indexOf(' ');
    if(space < 0) {
        return undefined;
    }
    const countText = rest.slice(0, space);
    const digest = rest.slice(space + 1);
    if(!isLowercaseHex(digest, 64)) {
        return undefined;
    }
    if(countText === '0') {
        return { count: 0, digest };
    }
    const count = parsePositive(countText);
    if(count === undefined) {
        return undefined;
    }
    return { count, digest };
}

// Digits held at largestHeldDigits, so two numbers compare as every implementation compares them.
function heldDigits(digits: string): string {
    return compareDecimals(digits, largestHeldDigits) > 0 ? largestHeldDigits : digits;
}

// Reads a decimal of 1 or more with no leading zero, up to separator, as a number and as its digits.
function cutPositive(
    text: string,
    separator: string,
): { readonly number: number; readonly digits: string; readonly rest: string } | undefined {
    const index = text.indexOf(separator);
    if(index < 0) {
        return undefined;
    }
    const digits = text.slice(0, index);
    const number = parsePositive(digits);
    if(number === undefined) {
        return undefined;
    }
    return { number, digits: heldDigits(digits), rest: text.slice(index + 1) };
}

// Standard base64 decoded, or undefined when the text isn't base64 a strict decoder takes. Its padding bits are zero
// exactly when the bytes encode back to the same text, and that check also refuses padding in the middle and a length
// that isn't a whole number of groups.
function decodeCanonicalBase64(text: string): Uint8Array | undefined {
    let decoded: Uint8Array;
    try {
        decoded = base64ToBytes(text);
    }
    catch {
        return undefined;
    }
    return bytesToBase64(decoded) === text ? decoded : undefined;
}

// Parses `steward-report: <object> <piece>/<pieces> <base64>`, with the base64 standard, padded, never empty and
// decoded strictly, and the piece at most the pieces. The line was read byte for byte as Latin-1, so any byte past
// ASCII is a character no part of the grammar takes.
function parseFrame(
    line: string,
):
    | { readonly objectNumber: number; readonly piece: number; readonly pieces: number; readonly decoded: Uint8Array }
    | undefined {
    const prefix = `${FramePrefix} `;
    if(!line.startsWith(prefix)) {
        return undefined;
    }
    const objectNumber = cutPositive(line.slice(prefix.length), ' ');
    if(objectNumber === undefined) {
        return undefined;
    }
    const piece = cutPositive(objectNumber.rest, '/');
    if(piece === undefined) {
        return undefined;
    }
    const pieces = cutPositive(piece.rest, ' ');
    if(pieces === undefined) {
        return undefined;
    }
    const encoded = pieces.rest;
    // The piece is held to at most the pieces by their digits, since numbers past 2^53 differ there though a float can't
    // tell them apart.
    if(compareDecimals(piece.digits, pieces.digits) > 0 || encoded === '' || !/^[A-Za-z0-9+/=]+$/u.test(encoded)) {
        return undefined;
    }
    const decoded = decodeCanonicalBase64(encoded);
    if(decoded === undefined) {
        return undefined;
    }
    return {
        objectNumber: objectNumber.number,
        piece: piece.number,
        pieces: pieces.number,
        decoded,
    };
}

// One reader's walk through one report.
export class StewardReportReading {
    readonly options: ReadOptions;
    readonly state: StewardReportState;
    readonly objects: ReadObjectInterface[] = [];
    // The frames' order: the next object expected, and the object whose pieces are arriving, if any.
    expectedObject = 1;
    pending: PendingObjectInterface | undefined = undefined;
    endLineSeen = false;
    // The bytes of every frame line and end line so far, each with its newline, held within ReportFramesBound.
    framedBytes = 0;

    constructor(options: ReadOptions) {
        this.options = options;
        this.state = new StewardReportState(options.declaration);
    }

    // Reads one line of a log: its length, the report's frames so far, its grammar, its order, then its pieces, then
    // the object it completes.
    logLine(lineNumber: number, line: Uint8Array, tooLong: boolean): ProblemInterface | undefined {
        const isFrame = startsWith(line, FramePrefix);
        const isEndLine = startsWith(line, EndLinePrefix);
        const refusedPrefix = [...RefusedLinePrefixes.keys()].find((prefix) => startsWith(line, prefix));
        if(!isFrame && !isEndLine && refusedPrefix === undefined) {
            return undefined;
        }
        if(tooLong || line.length > FrameLineBound) {
            return lineProblem('LineTooLong', lineNumber);
        }
        if(isFrame || isEndLine) {
            // Counted with its newline, as a last line without one is read as if it had one.
            this.framedBytes += line.length + 1;
            if(this.framedBytes > ReportFramesBound) {
                return lineProblem('ReportTooLarge', lineNumber);
            }
        }
        if(refusedPrefix !== undefined) {
            return {
                ...lineProblem('FrameMalformed', lineNumber),
                named: `${JSON.stringify(refusedPrefix)} is a prefix refused by name; this contract's is ${JSON.stringify(
                    RefusedLinePrefixes.get(refusedPrefix) ?? FramePrefix,
                )}`,
            };
        }
        const text = bytesToAscii(line);
        if(isEndLine) {
            return this.endLine(lineNumber, text);
        }
        return this.frame(lineNumber, text);
    }

    endLine(lineNumber: number, line: string): ProblemInterface | undefined {
        const parsed = parseEndLine(line);
        if(parsed === undefined) {
            return lineProblem('FrameMalformed', lineNumber);
        }
        if(this.pending !== undefined) {
            return lineProblem('PieceMissing', lineNumber);
        }
        if(this.endLineSeen) {
            return lineProblem('EndLineRepeated', lineNumber);
        }
        if(parsed.count !== this.state.objectCount) {
            return lineProblem('CountDisagrees', lineNumber);
        }
        if(parsed.digest !== this.state.reportHash.copy().digest('hex')) {
            return lineProblem('HashDisagrees', lineNumber);
        }
        if(this.state.objectCount === 0) {
            // A report with no objects is refused as one whose first object isn't Begin, naming no object.
            return plainProblem('FirstNotBegin');
        }
        this.endLineSeen = true;
        return undefined;
    }

    frame(lineNumber: number, line: string): ProblemInterface | undefined {
        const parsed = parseFrame(line);
        if(parsed === undefined) {
            return lineProblem('FrameMalformed', lineNumber);
        }
        if(
            this.pending !== undefined &&
            parsed.objectNumber === this.pending.number &&
            parsed.pieces !== this.pending.pieces
        ) {
            // Every frame of an object says the same number of pieces; one that changes it breaks the grammar.
            return lineProblem('FrameMalformed', lineNumber);
        }
        let current: PendingObjectInterface;
        if(this.pending !== undefined) {
            if(parsed.objectNumber !== this.pending.number) {
                return lineProblem('PieceMissing', lineNumber);
            }
            if(parsed.piece !== this.pending.nextPiece) {
                return lineProblem('PieceOutOfOrder', lineNumber);
            }
            this.pending.nextPiece++;
            this.pending.parts.push(parsed.decoded);
            current = this.pending;
        }
        else {
            // Once the end line has arrived, any later frame is a second end of the report, whatever it numbers.
            if(this.endLineSeen) {
                return lineProblem('EndLineRepeated', lineNumber);
            }
            if(parsed.objectNumber !== this.expectedObject || parsed.piece !== 1) {
                return lineProblem('PieceOutOfOrder', lineNumber);
            }
            if(parsed.pieces > PiecesBound) {
                return lineProblem('ObjectTooLarge', lineNumber);
            }
            current = { number: parsed.objectNumber, pieces: parsed.pieces, nextPiece: 2, parts: [parsed.decoded] };
            this.pending = current;
        }
        if(current.nextPiece > current.pieces) {
            this.pending = undefined;
            this.expectedObject++;
            // An object is checked as soon as its last piece arrives, before any later line.
            return this.object(concatenateBytes(current.parts));
        }
        return undefined;
    }

    // Reads one object's text: its shape, then its place, then hands it early to the caller.
    object(bytes: Uint8Array): ProblemInterface | undefined {
        const admitted = this.state.admit(bytes);
        if(admitted.problem !== undefined) {
            admitted.problem.objectNumber = this.state.objectCount + 1;
            return admitted.problem;
        }
        this.state.accept(admitted.admitted, bytes);
        const read: ReadObjectInterface = {
            number: this.state.objectCount,
            object: decodeObject(admitted.admitted.objectType, admitted.admitted.object, admitted.admitted.text),
            text: admitted.admitted.text,
        };
        this.objects.push(read);
        this.options.onObject?.(read);
        return undefined;
    }

    refused(problem: ProblemInterface): ReadResultType {
        return {
            answer: 'Refused',
            outcome: 'Failed',
            objects: this.objects,
            refusal: new Refusal(
                problem.reason,
                problem.line,
                problem.objectNumber,
                problem.path,
                this.objects.length,
                problem.named,
            ),
        };
    }

    // The answer for a report that read whole: the outcome the exit names, made only worse by each note in turn.
    read(): ReadResultType {
        const exitOutcome = this.options.exit === undefined ? undefined : ExitOutcomes.get(this.options.exit);
        let outcome: OutcomeType = 'Failed';
        if(exitOutcome !== undefined) {
            outcome = exitOutcome;
        }
        else if(this.options.exit === undefined && this.state.endOutcome !== undefined) {
            outcome = this.state.endOutcome;
        }
        const notes: NoteInterface[] = [];
        const worsen = function(): void {
            if(outcome === 'Passed') {
                outcome = 'Failed';
            }
        };

        if(this.state.endOutcome === undefined) {
            notes.push({ kind: 'EndMissing' });
            worsen();
        }
        for(const name of this.state.stepOrder) {
            if(this.state.started.has(name) && !this.state.hasEnded(name)) {
                notes.push({ kind: 'StepNeverEnded', step: name });
                worsen();
            }
        }
        let anyStepFailed = false;
        for(const name of this.state.stepOrder) {
            if(this.state.endedOutcomes.get(name) === 'Failed') {
                anyStepFailed = true;
                if(!this.state.failureSteps.has(name)) {
                    notes.push({ kind: 'FailureNotSaid', step: name });
                }
            }
        }
        if(this.options.exit !== undefined && exitOutcome === undefined) {
            notes.push({ kind: 'ExitUnknown' });
            worsen();
        }
        if(
            outcome === 'Passed' &&
            (anyStepFailed || (this.state.endOutcome !== undefined && this.state.endOutcome !== 'Passed'))
        ) {
            notes.push({ kind: 'ReportSaysFailed' });
            worsen();
        }
        if(exitOutcome !== undefined && this.state.endOutcome !== undefined && this.state.endOutcome !== exitOutcome) {
            notes.push({ kind: 'EndDisagreesWithExit' });
        }
        return { answer: 'Read', outcome, notes, objects: this.objects };
    }
}
