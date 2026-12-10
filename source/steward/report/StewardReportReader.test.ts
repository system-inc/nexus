// Holds the streaming reader to the whole one: a log handed over in pieces of any size, as a pipe hands it, reads
// to the same answer as the same bytes handed over at once, and each object reaches the caller as soon as its last
// piece arrives.

// Dependencies - Nexus
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { StewardReportLogReader } from '@nexus/source/steward/report/StewardReportLogReader';
import type { StewardReportObjectType } from '@nexus/source/steward/report/StewardReportObjects';
import type { ReadObjectInterface, ReadResultType } from '@nexus/source/steward/report/StewardReportReader';
import { readLog, readLogStream } from '@nexus/source/steward/report/StewardReportReader';
import { FrameLineBound } from '@nexus/source/steward/report/StewardReportWriter';
import { answerAsJson } from '@nexus/source/steward/tests/StewardTestJson';
import {
    greenVerifyReport,
    LogForm,
    readReport,
    writeReport,
} from '@nexus/source/steward/tests/StewardTestReportExamples';
import { MemorySynchronousByteWriter } from '@nexus/source/streams/synchronous-byte-writer/MemorySynchronousByteWriter';
import { Test } from '@nexus/source/testing/Test';

// What a streaming reader answered and heard, for a test to compare with the whole reader's answer.
interface ChunkedReadInterface {
    readonly result: ReadResultType;
    readonly heard: readonly ReadObjectInterface[];
    readonly heardBeforeFinish: number;
}

// A log as a runner sees it: ordinary output before, between and after the frames, and one object large enough to
// travel in several pieces.
function exampleLog(): Uint8Array {
    const objects: StewardReportObjectType[] = [
        { type: 'Begin', command: 'Verify', project: 'example' },
        { type: 'StepStarted', name: 'Tests', phase: 'Test' },
        {
            type: 'Failure',
            step: 'Tests',
            message: '😀'.repeat(4000),
            lines: Array.from({ length: 30 }, function(_, index) {
                return `${String(index)} ${'ü'.repeat(390)}`;
            }),
        },
        { type: 'StepEnded', name: 'Tests', phase: 'Test', outcome: 'Failed', seconds: 1 },
        { type: 'End', outcome: 'Failed', seconds: 2 },
    ];
    const memoryWriter = new MemorySynchronousByteWriter();
    memoryWriter.write(utf8ToBytes(`starting the steward\r\n${'y'.repeat(FrameLineBound * 2)}\n`));
    const writer = LogForm.newWriter(memoryWriter);
    for(const [index, object] of objects.entries()) {
        writer.write(object);
        memoryWriter.write(utf8ToBytes(`compiling package ${String(index)}, ünïcode and all\n`));
    }
    writer.close();
    memoryWriter.write(utf8ToBytes('the steward is done'));
    return memoryWriter.bytes();
}

// The same log with the second piece of object 3 lost, so the reader refuses it partway through.
function logMissingAPiece(): Uint8Array {
    const lines = bytesToUtf8(exampleLog()).split('\n');
    return utf8ToBytes(
        lines
            .filter(function(line) {
                return !line.startsWith('steward-report: 3 2/');
            })
            .join('\n'),
    );
}

// A random number source that gives the same numbers for the same seed on every machine, so a failing chunking can
// be run again.
function seededRandom(seed: number): () => number {
    let state = seed >>> 0;
    return function(): number {
        state = (state + 0x6d2b79f5) >>> 0;
        let mixed = state;
        mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

// The bytes cut into consecutive chunks whose sizes size gives, each at least one byte.
function chunksOf(bytes: Uint8Array, size: () => number): Uint8Array[] {
    const chunks: Uint8Array[] = [];
    let start = 0;
    while(start < bytes.length) {
        const end = Math.min(bytes.length, start + Math.max(1, size()));
        chunks.push(bytes.slice(start, end));
        start = end;
    }
    return chunks;
}

// Feeds chunks to a streaming reader, keeping every object it hears and how many it had heard before finish.
function readInChunks(chunks: readonly Uint8Array[]): ChunkedReadInterface {
    const heard: ReadObjectInterface[] = [];
    const reader = new StewardReportLogReader({
        exit: 1,
        onObject: function(read) {
            heard.push(read);
        },
    });
    for(const chunk of chunks) {
        reader.push(chunk);
    }
    const heardBeforeFinish = heard.length;
    return { result: reader.finish(), heard, heardBeforeFinish };
}

function expectSameAnswer(actual: ReadResultType, expected: ReadResultType): void {
    Assert.equal(answerAsJson(actual), answerAsJson(expected));
    Assert.equal(actual.objects, expected.objects);
}

// The logs each streaming test reads: one that reads, and one refused partway through, with the answer each gives.
interface LogRowInterface {
    readonly name: string;
    readonly bytes: () => Uint8Array;
    readonly answer: 'Read' | 'Refused';
}

// A log read in random chunks: which log, and the seed its chunk sizes are drawn from.
interface ChunkedLogRowInterface extends LogRowInterface {
    readonly seed: number;
}

// Feeds a log's chunks to a streaming reader, and holds its answer to the one the whole log gives, every object heard
// before finish, in order, the same objects the answer holds.
function expectStreamedAsWhole(log: LogRowInterface, chunks: readonly Uint8Array[]): void {
    const streamed = readInChunks(chunks);
    const whole = readLog(log.bytes(), { exit: 1 });
    expectSameAnswer(streamed.result, whole);
    Assert.equal(streamed.heardBeforeFinish, whole.objects.length);
    Assert.equal(streamed.heard, streamed.result.objects);
}

// However the bytes arrive, the answer is the one the whole log gives, and every object read was heard before
// finish, in order, the same objects the answer holds.
Test.group('the streaming reader gives the whole answer', function() {
    Test.table(
        'reads each log whole as it answers',
        [
            { name: 'a log that reads', bytes: exampleLog, answer: 'Read' },
            { name: 'a log missing a piece', bytes: logMissingAPiece, answer: 'Refused' },
        ],
        function(_, log: LogRowInterface) {
            const whole = readLog(log.bytes(), { exit: 1 });
            Assert.equal(whole.answer, log.answer);
            Assert.atLeast(whole.objects.length, 2, `read ${String(whole.objects.length)} objects`);
        },
    );

    Test.table(
        'answers the same one byte at a time',
        [
            { name: 'a log that reads', bytes: exampleLog, answer: 'Read' },
            { name: 'a log missing a piece', bytes: logMissingAPiece, answer: 'Refused' },
        ],
        function(_, log: LogRowInterface) {
            expectStreamedAsWhole(
                log,
                chunksOf(log.bytes(), function() {
                    return 1;
                }),
            );
        },
    );

    // Sizes from one byte to past a frame line, so a chunk may end inside a frame, a character, or a newline.
    Test.table(
        'answers the same in random chunks',
        [
            { name: 'a log that reads, seed 1', bytes: exampleLog, answer: 'Read', seed: 1 },
            { name: 'a log that reads, seed 2', bytes: exampleLog, answer: 'Read', seed: 2 },
            { name: 'a log that reads, seed 3', bytes: exampleLog, answer: 'Read', seed: 3 },
            { name: 'a log that reads, seed 42', bytes: exampleLog, answer: 'Read', seed: 42 },
            { name: 'a log that reads, seed 2026', bytes: exampleLog, answer: 'Read', seed: 2026 },
            { name: 'a log missing a piece, seed 1', bytes: logMissingAPiece, answer: 'Refused', seed: 1 },
            { name: 'a log missing a piece, seed 2', bytes: logMissingAPiece, answer: 'Refused', seed: 2 },
            { name: 'a log missing a piece, seed 3', bytes: logMissingAPiece, answer: 'Refused', seed: 3 },
            { name: 'a log missing a piece, seed 42', bytes: logMissingAPiece, answer: 'Refused', seed: 42 },
            { name: 'a log missing a piece, seed 2026', bytes: logMissingAPiece, answer: 'Refused', seed: 2026 },
        ],
        function(_, log: ChunkedLogRowInterface) {
            const random = seededRandom(log.seed);
            const chunks = chunksOf(log.bytes(), function() {
                return 1 + Math.floor(random() * FrameLineBound * 1.5);
            });
            Assert.true(chunks.length > 1, `the log came in ${String(chunks.length)} chunk`);
            expectStreamedAsWhole(log, chunks);
        },
    );

    Test.table(
        'answers the same from a stream',
        [
            { name: 'a log that reads', bytes: exampleLog, answer: 'Read' },
            { name: 'a log missing a piece', bytes: logMissingAPiece, answer: 'Refused' },
        ],
        async function(_, log: LogRowInterface) {
            const random = seededRandom(7);
            const chunks = chunksOf(log.bytes(), function() {
                return 1 + Math.floor(random() * 4096);
            });
            const source = (async function*(): AsyncGenerator<Uint8Array> {
                for(const chunk of chunks) {
                    yield chunk;
                }
            })();
            expectSameAnswer(await readLogStream(source, { exit: 1 }), readLog(log.bytes(), { exit: 1 }));
        },
    );

    Test.case('the refusal names the line of the piece after the lost one', function() {
        const refused = readLog(logMissingAPiece(), { exit: 1 });
        if(refused.answer !== 'Refused') {
            throw new Error('a log missing a piece read');
        }
        const lines = bytesToUtf8(logMissingAPiece()).split('\n');
        Assert.equal(refused.refusal.reason, 'PieceOutOfOrder');
        Assert.equal(
            refused.refusal.line,
            lines.findIndex(function(line) {
                return line.startsWith('steward-report: 3 3/');
            }) + 1,
        );
        Assert.equal(refused.refusal.early, 2);
    });
});

// The reader hands each object to the caller as soon as it is read, while the steward is still writing: the
// Failure reaches the caller before anything after it is written.
Test.case('the reader hands objects over early', function() {
    const heard: number[] = [];
    const reader = new StewardReportLogReader({
        exit: 1,
        onObject: function(read) {
            heard.push(read.number);
        },
    });
    const writer = LogForm.newWriter({
        write: function(bytes) {
            reader.push(bytes);
        },
    });
    writer.write({ type: 'Begin', command: 'Verify', project: 'example' });
    writer.write({ type: 'StepStarted', name: 'Tests', phase: 'Test' });
    writer.write({ type: 'Failure', step: 'Tests', message: 'a test failed' });
    Assert.equal(heard, [1, 2, 3]);
    writer.write({ type: 'StepEnded', name: 'Tests', phase: 'Test', outcome: 'Failed', seconds: 2 });
    writer.write({ type: 'End', outcome: 'Failed', seconds: 3 });
    writer.close();
    const result = reader.finish();
    Assert.equal(result.answer, 'Read');
    Assert.equal(result.outcome, 'Failed');
    Assert.count(result.objects, 5);
    Assert.equal(heard, [1, 2, 3, 4, 5]);
});

// Only frames are held to the line bound: a person's output of any length is passed over, and a frame past the
// bound is refused at its line.
Test.case('the reader passes over long ordinary lines', function() {
    const report = writeReport(LogForm, [
        { type: 'Begin', command: 'Verify', project: 'example' },
        { type: 'End', outcome: 'Passed', seconds: 1 },
    ]);
    const log = new Uint8Array([...utf8ToBytes(`${'x'.repeat(200000)}\n`), ...report]);
    Assert.count(readReport(LogForm, log, { exit: 0 }).objects, 2);

    const tooLong = new Uint8Array([
        ...report,
        ...utf8ToBytes(`steward-report: 3 1/1 ${'A'.repeat(FrameLineBound)}\n`),
    ]);
    const refused = readLog(tooLong, {});
    if(refused.answer !== 'Refused') {
        throw new Error('a frame past its bound read');
    }
    Assert.equal(refused.refusal.reason, 'LineTooLong');
    Assert.equal(refused.refusal.line, 4);
});

// A report the writer wrote reads the same whether its log ends with a newline or not, since a last line without
// one is read as if it had one.
Test.case('a log read without its last newline', function() {
    const bytes = writeReport(LogForm, greenVerifyReport());
    const trimmed = bytes.subarray(0, bytes.length - 1);
    expectSameAnswer(readLog(trimmed, { exit: 0 }), readLog(bytes, { exit: 0 }));
});
