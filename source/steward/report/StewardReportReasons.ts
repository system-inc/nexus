// Why a reader refused a report, one of Report.md's closed set, so every implementation names the same one for
// the same report. Listed in the order Report.md's reasons table lists them.
export type ReasonType =
    | 'LineTooLong'
    | 'ReportTooLarge'
    | 'FrameMalformed'
    | 'PieceMissing'
    | 'PieceOutOfOrder'
    | 'EndLineRepeated'
    | 'ObjectTooLarge'
    | 'EndLineMissing'
    | 'CountDisagrees'
    | 'HashDisagrees'
    | 'NotJson'
    | 'TypeUnknown'
    | 'VersionUnknown'
    | 'FieldMissing'
    | 'FieldWrongType'
    | 'ValueNotInSet'
    | 'FieldPastBound'
    | 'FieldUnknown'
    | 'FirstNotBegin'
    | 'ObjectMisplaced'
    | 'StepOverlaps'
    | 'StepNotStarted'
    | 'StepRepeated'
    | 'StepUnknown'
    | 'EventUndeclared';

// A note a reader adds to a report it read, saying what changed or explains the outcome, in the order a reader
// applies them.
export type NoteKindType =
    'EndMissing' | 'StepNeverEnded' | 'FailureNotSaid' | 'ExitUnknown' | 'ReportSaysFailed' | 'EndDisagreesWithExit';

// Says why there is no report: the reason, where it was found, and how many objects were read before it, which a
// runner may already have told people about. It is an Error, so a writer's refusal can travel as one.
export class Refusal extends Error {
    readonly reason: ReasonType;
    // The log's line, counting from 1, for a reason about frames; zero when none is named.
    readonly line: number;
    // The object's number, counting from 1, for a reason about an object; zero when none is named.
    readonly object: number;
    // The field the reason is about, keys and array indices joined by dots; absent when none is named. A key may be
    // the empty string, so absence is said by undefined alone.
    readonly field: string | undefined;
    // How many objects were read before the refusal.
    readonly early: number;
    // The name refused, in words, when the reason is a name this reader refuses by name (a frame's prefix, Begin's
    // format or a field of Begin's), so the message says which name rather than a reason alone; absent otherwise.
    readonly named: string | undefined;

    constructor(
        reason: ReasonType,
        line: number,
        object: number,
        field: string | undefined,
        early: number,
        named?: string,
    ) {
        let text = `report refused: ${reason}`;
        if(line > 0) {
            text += ` at line ${String(line)}`;
        }
        if(object > 0) {
            text += ` at object ${String(object)}`;
        }
        if(field !== undefined) {
            text += ` in field ${JSON.stringify(field)}`;
        }
        if(named !== undefined) {
            text += `: ${named}`;
        }
        super(text);
        this.name = 'Refusal';
        this.reason = reason;
        this.line = line;
        this.object = object;
        this.field = field;
        this.early = early;
        this.named = named;
    }
}
