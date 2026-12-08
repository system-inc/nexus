// Holds a frame's numbers to how every implementation compares them: exactly, by their digits, up to the largest a
// 64-bit signed integer holds and saturating there, so numbers past what a float holds exactly still name the same
// reason in every language.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { readLog } from '@nexus/source/steward/report/StewardReportReader';
import { Test } from '@nexus/source/testing/Test';

// The reason a log of one line is refused for, or Read when it isn't.
function reasonOf(line: string): string {
    const result = readLog(utf8ToBytes(`${line}\n`), {});
    return result.answer === 'Refused' ? result.refusal.reason : result.answer;
}

Test.group("a frame's numbers", function() {
    // 16-digit numbers are exact in a 64-bit integer, so a piece past its pieces breaks the grammar even where a float
    // would round the two to one value.
    Test.case('compare exactly past what a float holds', function() {
        Assert.equal(reasonOf('steward-report: 1 2000000000000000/1000000000000000 eyJ9'), 'FrameMalformed');
        Assert.equal(reasonOf('steward-report: 1 9007199254740993/9007199254740992 eyJ9'), 'FrameMalformed');
    });

    // Past the largest 64-bit integer both numbers are held at it, so neither is past the other and the frame is out of
    // order instead, as a reader that saturates there says.
    Test.case('saturate at the largest 64-bit integer', function() {
        Assert.equal(reasonOf('steward-report: 1 99999999999999999999/99999999999999999998 eyJ9'), 'PieceOutOfOrder');
    });
});
