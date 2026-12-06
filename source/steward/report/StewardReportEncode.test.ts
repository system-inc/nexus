// Holds the writer's pieces to their rules on their own: a Failure's last lines kept, JSON written on one line with
// its fields in their table's order, and an object framed in pieces that each fit a line.

// Dependencies - Nexus
import { bytesToAscii } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { encodeObject } from '@nexus/source/steward/report/StewardReportEncode';
import { failureLines } from '@nexus/source/steward/report/StewardReportText';
import { FrameLineBound, frameLines, PiecesBound } from '@nexus/source/steward/report/StewardReportWriter';
import { checkCut } from '@nexus/source/steward/tests/StewardTestReportExamples';
import { Test } from '@nexus/source/testing/Test';

// A tool's output of count lines, `line 1` to `line <count>`.
function numbered(count: number): string[] {
    return Array.from({ length: count }, function(_, index) {
        return `line ${String(index + 1)}`;
    });
}

// A Failure keeps its tool's last 30 lines, since they say most; past 30 the first kept says how many came before
// and from how many, and every line is held to 400 characters.
Test.group('failureLines', function() {
    Test.case('30 lines are kept whole', function() {
        Assert.equal(failureLines(numbered(30)), numbered(30));
    });

    Test.case('past 30 the last 29 are kept after the marker line', function() {
        const kept = failureLines(numbered(31));
        Assert.count(kept, 30);
        Assert.equal(kept[0], '[the first 2 lines cut, from 31]');
        Assert.equal(kept.slice(1), numbered(31).slice(2));
        Assert.equal(failureLines(numbered(1000))[0], '[the first 971 lines cut, from 1000]');
    });

    Test.case('each line is held to its bound', function() {
        const kept = failureLines(['short', '€'.repeat(401)]);
        Assert.equal(kept[0], 'short');
        Assert.passes(checkCut('long line', kept[1], 400, 401));
    });
});

// Keys sort by code point, the order UTF-8's bytes give, which is not UTF-16's: U+FFFF comes before an emoji,
// though its UTF-16 unit is larger than the emoji's first.
Test.case('keys sort by code point', function() {
    const encoded = encodeObject(
        {
            type: 'Machine',
            toolchains: new Map([
                ['😀', '1'],
                ['\u{FFFF}', '2'],
                ['b', '3'],
            ]),
        },
        [],
    );
    Assert.equal(encoded.text, '{"type":"Machine","toolchains":{"b":"3","\u{FFFF}":"2","😀":"1"}}');
});

// Each object's fields come out in their table's order, type first, with Begin's format and version written for
// the caller; a value no report holds is named with the reader's reason and field.
Test.group('encodeObject', function() {
    Test.case('fields in their table order', function() {
        Assert.equal(
            encodeObject({ type: 'Begin', command: 'Verify', project: 'example' }, []).text,
            '{"type":"Begin","format":"StewardReport","version":1,"command":"Verify","project":"example"}',
        );
        Assert.equal(
            encodeObject({ type: 'Machine', operatingSystem: 'macOS', operatingSystemVersion: '27.2', cores: 16 }, [])
                .text,
            '{"type":"Machine","cores":16,"os":"macOS","osVersion":"27.2"}',
        );
    });

    Test.case('a count that is not whole', function() {
        Assert.equal(encodeObject({ type: 'Count', name: 'c', value: 1.5 }, []).problem, {
            reason: 'FieldWrongType',
            path: 'value',
            line: 0,
            objectNumber: 0,
        });
    });

    Test.case('an empty baseline', function() {
        Assert.equal(encodeObject({ type: 'Baseline', value: '' }, []).problem?.reason, 'FieldMissing');
    });

    Test.case('a baseline spread over lines is written on one', function() {
        Assert.equal(
            encodeObject({ type: 'Baseline', value: '{\n  "a": 1\n}' }, []).text,
            '{"type":"Baseline","value":{"a":1}}',
        );
    });
});

// The longest object that fits: 64 pieces each as long as a line allows. One byte more needs a 65th piece and is
// refused. For object 1 the longest header is `steward-report: 1 64/64 `, 24 bytes, leaving room for 16360
// characters of base64, which is 12270 bytes.
const pieceBytes = 12270;

Test.group('frameLines', function() {
    Test.case('64 full pieces fit, each line within the bound', function() {
        const framed = frameLines(1, new Uint8Array(pieceBytes * PiecesBound).fill(0x61));
        if(framed === undefined) {
            throw new Error('an object of 64 full pieces was refused');
        }
        const lines = bytesToAscii(framed).split('\n');
        Assert.equal(lines.pop(), '');
        Assert.count(lines, PiecesBound);
        for(const [index, line] of lines.entries()) {
            Assert.equal(line.startsWith(`steward-report: 1 ${String(index + 1)}/64 `), true);
            Assert.atMost(line.length, FrameLineBound, `line ${String(index + 1)} is ${String(line.length)}`);
        }
        // The last piece fills its line exactly.
        Assert.equal(lines[63]?.length, FrameLineBound);
    });

    Test.case('one byte more is refused', function() {
        Assert.missing(frameLines(1, new Uint8Array(pieceBytes * PiecesBound + 1)));
    });

    Test.case('a small object is one piece', function() {
        Assert.equal(
            bytesToAscii(frameLines(7, new Uint8Array([0x7b, 0x7d])) ?? new Uint8Array()),
            'steward-report: 7 1/1 e30=\n',
        );
    });

    Test.case('a long object number still keeps every line within the bound', function() {
        const framed = frameLines(1234567, new Uint8Array(700000));
        if(framed === undefined) {
            throw new Error('an object of 700000 bytes was refused');
        }
        for(const line of bytesToAscii(framed).split('\n')) {
            Assert.atMost(line.length, FrameLineBound, `a line is ${String(line.length)}`);
        }
    });
});
