// Holds a report's size to contract/Report.md's Bounds: how many objects of a type it holds, and, on a log, the bytes
// its frame lines and end line take in all, which a reader refuses past 4 MiB and a writer keeps within it, with room
// kept back for the largest End so the run's End always fits.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { encodeJson } from '@nexus/source/serialization/Json';
import { encodeObject } from '@nexus/source/steward/report/StewardReportEncode';
import type {
    EndInterface,
    FindingInterface,
    StewardReportObjectType,
} from '@nexus/source/steward/report/StewardReportObjects';
import { Refusal } from '@nexus/source/steward/report/StewardReportReasons';
import { MessageBound, ReportFramesBound } from '@nexus/source/steward/report/StewardReportShape';
import type { StewardReportWriter } from '@nexus/source/steward/report/StewardReportWriter';
import {
    frameLines,
    LargestEndFrameBytes,
    LargestEndLineBytes,
    LargestObjectNumber,
} from '@nexus/source/steward/report/StewardReportWriter';
import {
    BeginVerify,
    EndPassed,
    EndPrefix,
    expectFile,
    expectLog,
    fileOf,
    framedLines,
    framedLog,
    FramePrefix,
    frames,
    PieceBytesMost,
    read,
    refusedAtLine,
    refusedAtObject,
    TestsStarted,
} from '@nexus/source/steward/report/tests/StewardTestReportTexts';
import { FileForm, LogForm, readReport } from '@nexus/source/steward/tests/StewardTestReportExamples';
import { MemorySynchronousByteWriter } from '@nexus/source/streams/synchronous-byte-writer/MemorySynchronousByteWriter';
import { Test } from '@nexus/source/testing/Test';

const testsEnded = '{"type":"StepEnded","name":"Tests","phase":"Test","outcome":"Passed","seconds":1}';

const countOfTests = '{"type":"Count","step":"Tests","name":"t","value":1}';

// A Finding of the tests with the longest message one holds: what a large log is mostly built from.
const fullFinding = `{"type":"Finding","step":"Tests","rule":"Size","message":"${'m'.repeat(MessageBound)}"}`;

// The most characters of text an event holds: 16 fields of 400 characters each.
const eventTextMost = 6400;

// An event whose 16 fields hold length characters of text in all, so its JSON text grows a byte for each character.
function eventOfLength(length: number): string {
    const fields = Array.from({ length: 16 }, function(_, index) {
        const characters = Math.min(Math.max(length - index * 400, 0), 400);
        return `"f${String(index)}":"${'v'.repeat(characters)}"`;
    });
    return `{"type":"Event","name":"Sized","fields":{${fields.join(',')}}}`;
}

// The bytes a log's lines take, each with its newline. A log's frames are ASCII, so a line's characters are its bytes.
function sizeOf(lines: readonly string[]): number {
    return lines.reduce(function(total, line) {
        return total + line.length + 1;
    }, 0);
}

// The bytes the end line of a report of count objects takes, with its newline.
function endLineSize(count: number): number {
    return `${EndPrefix}${String(count)} ${'0'.repeat(64)}`.length + 1;
}

// A whole green report on a log whose frame lines and end line take exactly size bytes: Begin, the tests started,
// Findings of the longest message, an event whose text is tuned a character at a time, a few Counts so the size can
// land on any byte rather than every fourth, the tests ended and End.
function logOfSize(size: number): { readonly objects: readonly string[]; readonly lines: readonly string[] } {
    const head = [BeginVerify, TestsStarted];
    const headSize = sizeOf(framedLines(head));
    // Each full Finding's frames, by its place among them, summed once since the Findings come before anything tuned.
    const findingSizes: number[] = [];
    function findingSize(index: number): number {
        const known = findingSizes[index];
        if(known !== undefined) {
            return known;
        }
        const measured = sizeOf(frames(head.length + index + 1, fullFinding, PieceBytesMost));
        findingSizes[index] = measured;
        return measured;
    }
    for(let counts = 0; counts < 8; counts++) {
        const tailOf = function(length: number): string[] {
            return [
                eventOfLength(length),
                ...Array.from({ length: counts }, () => countOfTests),
                testsEnded,
                EndPassed,
            ];
        };
        const tailSize = function(findings: number, length: number): number {
            const tail = tailOf(length);
            const first = head.length + findings + 1;
            const tailFrames = tail.flatMap(function(text, index) {
                return frames(first + index, text, PieceBytesMost);
            });
            return sizeOf(tailFrames) + endLineSize(head.length + findings + tail.length);
        };
        // As many full Findings as leave the tail room at its shortest, so what is left is less than one Finding more,
        // which the event's text spans.
        let findings = 0;
        let filled = headSize;
        while(filled + findingSize(findings) + tailSize(findings + 1, 0) <= size) {
            filled += findingSize(findings);
            findings++;
        }
        // The shortest event that reaches the size, found by halving, since the tail only grows with the event's text.
        let low = 0;
        let high = eventTextMost;
        while(low < high) {
            const middle = Math.floor((low + high) / 2);
            if(filled + tailSize(findings, middle) < size) {
                low = middle + 1;
            }
            else {
                high = middle;
            }
        }
        if(filled + tailSize(findings, low) === size) {
            const objects = [...head, ...Array.from({ length: findings }, () => fullFinding), ...tailOf(low)];
            const lines = framedLog(objects);
            if(sizeOf(lines) !== size) {
                throw new Error(`the log built is ${String(sizeOf(lines))} bytes, where ${String(size)} was asked`);
            }
            return { objects, lines };
        }
    }
    throw new Error(`no log of ${String(size)} bytes was found`);
}

const atTheBound = logOfSize(ReportFramesBound);

const pastTheBound = logOfSize(ReportFramesBound + 1);

// The log at the bound without its end line, so a test can end it with a line of its own size.
const framesAtTheBound = atTheBound.lines.slice(0, -1);

const endLineAtTheBound = atTheBound.lines.at(-1) ?? '';

Test.group("a reader holds a log's frames to 4 MiB", function() {
    Test.case('a log whose frames and end line take exactly the bound reads', function() {
        expectLog(atTheBound.lines, { exit: 0 }, read('Passed', atTheBound.objects));
    });

    Test.case('a log a byte past the bound is refused at the end line that passed it, every object read', function() {
        expectLog(
            pastTheBound.lines,
            { exit: 0 },
            refusedAtLine('ReportTooLarge', pastTheBound.lines.length, pastTheBound.objects.length),
        );
    });

    Test.case("a frame line that passes the bound is refused for the report's size before its grammar", function() {
        const pastByOne = `${FramePrefix}${'x'.repeat(endLineAtTheBound.length + 1 - FramePrefix.length)}`;
        expectLog(
            [...framesAtTheBound, pastByOne],
            { exit: 0 },
            refusedAtLine('ReportTooLarge', framesAtTheBound.length + 1, atTheBound.objects.length),
        );
    });

    Test.case('a frame line that reaches the bound and no further is refused for its grammar alone', function() {
        const atTheEdge = `${FramePrefix}${'x'.repeat(endLineAtTheBound.length - FramePrefix.length)}`;
        expectLog(
            [...framesAtTheBound, atTheEdge],
            { exit: 0 },
            refusedAtLine('FrameMalformed', framesAtTheBound.length + 1, atTheBound.objects.length),
        );
    });

    Test.case("a line too long is refused for its length before the report's size", function() {
        const tooLong = `${FramePrefix}${'x'.repeat(16384)}`;
        expectLog(
            [...framesAtTheBound, tooLong],
            { exit: 0 },
            refusedAtLine('LineTooLong', framesAtTheBound.length + 1, atTheBound.objects.length),
        );
    });

    Test.case("the steward's other output takes nothing of the bound", function() {
        const said = 'o'.repeat(16000);
        expectLog(
            [said, ...framesAtTheBound.slice(0, 3), said, ...framesAtTheBound.slice(3), said, endLineAtTheBound],
            { exit: 0 },
            read('Passed', atTheBound.objects),
        );
    });

    Test.case('a report in a file has no bound of its own', function() {
        const objects = [
            BeginVerify,
            TestsStarted,
            ...Array.from({ length: 1000 }, () => fullFinding),
            ...Array.from({ length: 100 }, () => eventOfLength(eventTextMost)),
            testsEnded,
            EndPassed,
        ];
        const file = fileOf(objects);
        Assert.atLeast(file.length, ReportFramesBound, `the file is ${String(file.length)} bytes`);
        expectFile(file, { exit: 0 }, read('Passed', objects));
    });
});

/*
 * The reserve stated by hand. A frame line takes at least 27 bytes (`steward-report: 1 1/1 AA==` and its newline), so a
 * report within 4,194,304 bytes holds at most 155,344 objects. The largest End is outcome TimedOut, seconds written in
 * 24 characters, the most a number at least zero is written in, and a reason of 4,000 characters each escaped to 6
 * bytes (`\u0001`): 45 bytes up to the seconds, 24, then 11 up to the reason's text, 24,000 and 2 closing it, 24,082
 * bytes. Framed as object 155,344, a header is 29 bytes at its longest, so a piece carries (16,384 - 29) / 4 * 3 = 12,264
 * bytes, rounded down to whole groups: two pieces, of 12,264 and 11,818 bytes, written as 16,352 and 15,760 characters
 * of base64, each line with its 27-byte header and its newline: 16,380 and 15,788 bytes, 32,168 in all. The end line is
 * the 19-byte prefix, a space, the 6-digit count, a space, the 64-digit sha256 and its newline, 92 bytes.
 */
Test.group('the room a writer keeps back for End', function() {
    Test.case('is the largest End framed at the largest object number, and the longest end line', function() {
        Assert.equal(LargestObjectNumber, 155344);
        Assert.equal(LargestEndFrameBytes, 32168);
        Assert.equal(LargestEndLineBytes, 92);
    });

    Test.table(
        'holds every End a writer writes',
        [
            { name: 'a reason of control characters', reason: '\u0001'.repeat(MessageBound), seconds: 1 },
            { name: 'a reason past its bound, cut', reason: '\u001f'.repeat(MessageBound * 2), seconds: 1 },
            { name: 'a reason of quotes', reason: '"'.repeat(MessageBound), seconds: 1 },
            { name: 'a reason of emoji', reason: '😀'.repeat(MessageBound), seconds: 1 },
            { name: 'a reason of lone surrogates', reason: '\ud800'.repeat(MessageBound), seconds: 1 },
            { name: 'the largest seconds', reason: '\u0001'.repeat(MessageBound), seconds: Number.MAX_VALUE },
            { name: 'the smallest seconds', reason: '\u0001'.repeat(MessageBound), seconds: Number.MIN_VALUE },
            {
                name: 'seconds of 17 digits after five zeros',
                reason: '\u0001'.repeat(MessageBound),
                seconds: 0.0000013114769896099458,
            },
            {
                name: 'seconds of 21 digits',
                reason: '\u0001'.repeat(MessageBound),
                seconds: 123456789012345680000,
            },
        ],
        function(_, row) {
            const end: EndInterface = { type: 'End', outcome: 'TimedOut', seconds: row.seconds, reason: row.reason };
            const encoded = encodeObject(end, []);
            if(encoded.text === undefined) {
                throw new Error(`the End did not encode: ${encoded.problem.reason}`);
            }
            Assert.atMost(encodeJson(row.seconds).length, 24, `seconds are written ${encodeJson(row.seconds)}`);
            const framed = frameLines(LargestObjectNumber, utf8ToBytes(encoded.text));
            Assert.atMost(framed?.length ?? Infinity, LargestEndFrameBytes);
        },
    );
});

const beginObject: StewardReportObjectType = { type: 'Begin', command: 'Verify', project: 'example' };

const testsStartedObject: StewardReportObjectType = { type: 'StepStarted', name: 'Tests', phase: 'Test' };

const testsFailedObject: StewardReportObjectType = {
    type: 'StepEnded',
    name: 'Tests',
    phase: 'Test',
    outcome: 'Failed',
    seconds: 1,
};

const failureObject: StewardReportObjectType = { type: 'Failure', step: 'Tests', message: 'a test failed' };

// The largest End a writer writes.
const largestEnd: EndInterface = {
    type: 'End',
    outcome: 'TimedOut',
    seconds: 0.0000013114769896099458,
    reason: '\u0001'.repeat(MessageBound),
};

// A Finding of the ended tests whose message is length characters, with lines of the longest a Finding holds when
// withLines.
function findingObject(length: number, withLines: boolean): FindingInterface {
    return {
        type: 'Finding',
        step: 'Tests',
        rule: 'Size',
        message: 'm'.repeat(length),
        ...(withLines ? { lines: Array.from({ length: 30 }, () => 'l'.repeat(400)) } : {}),
    };
}

// Writes Findings of each size in turn, largest first, each until the writer refuses one, so the room left past what
// is kept back for End is less than the smallest Finding's frames. Answers the first refusal and the writes the memory
// writer held just before it.
function fillToTheBound(
    writer: StewardReportWriter,
    memoryWriter: MemorySynchronousByteWriter,
): { readonly refusal: unknown; readonly writesBefore: number } {
    let first: { readonly refusal: unknown; readonly writesBefore: number } | undefined;
    const sizes: readonly FindingInterface[] = [
        findingObject(MessageBound, true),
        ...[MessageBound, 1000, 300, 100, 30, 10, 3, 1].map((length) => findingObject(length, false)),
    ];
    for(const finding of sizes) {
        for(;;) {
            const writesBefore = memoryWriter.writes.length;
            try {
                writer.write(finding);
            }
            catch(refusal) {
                first ??= { refusal, writesBefore };
                Assert.count(memoryWriter.writes, writesBefore);
                break;
            }
        }
    }
    if(first === undefined) {
        throw new Error('the writer refused no Finding');
    }
    return first;
}

Test.group("a writer keeps a log's frames within 4 MiB", function() {
    Test.case(
        'it refuses an object that would pass the bound, writes nothing of it, and the largest End fits',
        function() {
            const memoryWriter = new MemorySynchronousByteWriter();
            const writer = LogForm.newWriter(memoryWriter);
            for(const object of [beginObject, testsStartedObject, testsFailedObject, failureObject]) {
                writer.write(object);
            }
            const filled = fillToTheBound(writer, memoryWriter);
            Assert.instanceOf(filled.refusal, Refusal, `the writer answered ${String(filled.refusal)}`);
            Assert.equal(filled.refusal.reason, 'ReportTooLarge');
            Assert.equal(filled.refusal.line, 0);
            Assert.missing(filled.refusal.field);
            Assert.equal(filled.refusal.object, filled.writesBefore + 1);
            Assert.equal(filled.refusal.early, filled.writesBefore);

            writer.write(largestEnd);
            writer.close();
            const written = memoryWriter.bytes();
            Assert.atMost(written.length, ReportFramesBound);
            // The Findings filled the log to within the smallest one's frames of the room kept back, so the End took
            // nearly all that room and a smaller reserve would have refused it.
            Assert.atLeast(written.length, ReportFramesBound - 256, `the log is ${String(written.length)} bytes`);
            const result = readReport(LogForm, written, { exit: 124 });
            Assert.equal(result.outcome, 'TimedOut');
            Assert.count(result.objects, memoryWriter.writes.length - 1);
            Assert.equal(result.objects.at(-1)?.object, largestEnd);
        },
    );

    Test.case('a report in a file is never refused for its size', function() {
        const memoryWriter = new MemorySynchronousByteWriter();
        const writer = FileForm.newWriter(memoryWriter);
        for(const object of [beginObject, testsStartedObject, testsFailedObject, failureObject]) {
            writer.write(object);
        }
        for(let index = 0; index < 300; index++) {
            writer.write(findingObject(MessageBound, true));
        }
        writer.write(largestEnd);
        writer.close();
        const written = memoryWriter.bytes();
        Assert.atLeast(written.length, ReportFramesBound, `the file is ${String(written.length)} bytes`);
        Assert.count(readReport(FileForm, written, { exit: 124 }).objects, 305);
    });
});

const unitText =
    '{"type":"UnitEnded","step":"Tests","name":"reader","outcome":"Passed","seconds":1.5,"why":"its imports changed"}';

const findingText = '{"type":"Finding","step":"Tests","rule":"Size","message":"a finding"}';

const failureText = '{"type":"Failure","step":"Tests","message":"a test failed"}';

// One more object of a type than a report holds, past every object before it.
Test.table(
    "a reader refuses an object past its type's count",
    [
        { name: 'the 10,001st UnitEnded', text: unitText, bound: 10000 },
        { name: 'the 1,001st Finding', text: findingText, bound: 1000 },
        { name: 'the 101st Failure', text: failureText, bound: 100 },
    ],
    function(_, row) {
        const objects = [BeginVerify, TestsStarted, ...Array.from({ length: row.bound + 1 }, () => row.text)];
        expectLog(framedLog(objects), { exit: 1 }, refusedAtObject('FieldPastBound', objects.length));
    },
);

const unitObject: StewardReportObjectType = {
    type: 'UnitEnded',
    step: 'Tests',
    name: 'reader',
    outcome: 'Passed',
    seconds: 1.5,
    why: 'its imports changed',
};

// A writer refuses the object a reader would, naming no field, and the report goes on.
Test.table(
    "a writer refuses an object past its type's count",
    [
        { name: 'the 10,001st UnitEnded on a log', object: unitObject, bound: 10000, form: LogForm },
        { name: 'the 10,001st UnitEnded in a file', object: unitObject, bound: 10000, form: FileForm },
        { name: 'the 1,001st Finding on a log', object: findingObject(9, false), bound: 1000, form: LogForm },
        { name: 'the 1,001st Finding in a file', object: findingObject(9, false), bound: 1000, form: FileForm },
        { name: 'the 101st Failure on a log', object: failureObject, bound: 100, form: LogForm },
        { name: 'the 101st Failure in a file', object: failureObject, bound: 100, form: FileForm },
    ],
    function(_, row) {
        const memoryWriter = new MemorySynchronousByteWriter();
        const writer = row.form.newWriter(memoryWriter);
        writer.write(beginObject);
        writer.write(testsStartedObject);
        for(let index = 0; index < row.bound; index++) {
            writer.write(row.object);
        }
        const written = memoryWriter.writes.length;
        const refusal = Assert.throws(function() {
            writer.write(row.object);
        });
        Assert.instanceOf(refusal, Refusal, `the writer answered ${String(refusal)}`);
        Assert.equal(refusal.reason, 'FieldPastBound');
        Assert.missing(refusal.field);
        Assert.equal(refusal.object, row.bound + 3);
        Assert.equal(refusal.early, row.bound + 2);
        Assert.count(memoryWriter.writes, written);
    },
);
