// Holds one reader's walk through a report to contract/Report.md's Reading: each frame line's grammar and order, the
// end line's count and sha256, and, for a report that reads, the outcome the exit names made only worse by each note.

// Dependencies - Nexus
import {
    BeginVerify,
    BuildPassed,
    BuildStarted,
    EndFailed,
    endLine,
    EndPassed,
    EndPrefix,
    expectFile,
    expectLog,
    expectLogRefusedByName,
    fileOf,
    framedLog,
    FramePrefix,
    frames,
    GreenVerify,
    lineAt,
    PieceBytesMost,
    read,
    RedVerify,
    refusedAtLine,
    refusedWhole,
    replacedAt,
    replacedFirst,
    TestsFailed,
    TestsStarted,
} from '@nexus/source/steward/report/tests/StewardTestReportTexts';
import { Test } from '@nexus/source/testing/Test';

const green = framedLog(GreenVerify);

const thirdFrame = lineAt(green, 2);

Test.group('a report that reads', function() {
    Test.case('a whole green verify report on a log reads Passed under exit 0', function() {
        expectLog(green, { exit: 0 }, read('Passed', GreenVerify));
    });

    Test.case('a red verify report whose failed step says why reads Failed under exit 1', function() {
        expectLog(framedLog(RedVerify), { exit: 1 }, read('Failed', RedVerify));
    });

    Test.case("handed no exit, the outcome starts as End's", function() {
        expectFile(fileOf(GreenVerify), {}, read('Passed', GreenVerify));
    });
});

// Each note in the order Report.md applies them, and a note only ever makes the outcome worse.
Test.group('the notes on a report that reads', function() {
    Test.case('a file whose steward died before End reads as failed, whatever the exit', function() {
        const noEnd = GreenVerify.slice(0, -1);
        expectFile(fileOf(noEnd), { exit: 0 }, read('Failed', noEnd, { note: 'EndMissing' }));
    });

    Test.case('a step started and never ended reads as failed, though the exit was 0', function() {
        const neverEnded = [BeginVerify, BuildStarted, BuildPassed, TestsStarted, EndPassed];
        expectLog(
            framedLog(neverEnded),
            { exit: 0 },
            read('Failed', neverEnded, { note: 'StepNeverEnded', step: 'Tests' }),
        );
    });

    Test.case('a failed step with no Failure naming it is noted', function() {
        const unsaid = [BeginVerify, TestsStarted, TestsFailed, EndFailed];
        expectLog(framedLog(unsaid), { exit: 1 }, read('Failed', unsaid, { note: 'FailureNotSaid', step: 'Tests' }));
    });

    Test.case('exit 0 with a step ended Failed: the report makes it worse', function() {
        const saysFailed = replacedAt(RedVerify, 6, EndPassed);
        expectLog(framedLog(saysFailed), { exit: 0 }, read('Failed', saysFailed, { note: 'ReportSaysFailed' }));
    });

    Test.case('handed no exit, a failed step under an End that says Passed still reads failed', function() {
        const saysFailed = replacedAt(RedVerify, 6, EndPassed);
        expectFile(fileOf(saysFailed), {}, read('Failed', saysFailed, { note: 'ReportSaysFailed' }));
    });

    Test.case('exit 1 with a report that passed: the exit wins', function() {
        expectLog(green, { exit: 1 }, read('Failed', GreenVerify, { note: 'EndDisagreesWithExit' }));
    });

    Test.case('exit 75 with a green report reads NotNow, never a pass', function() {
        expectLog(green, { exit: 75 }, read('NotNow', GreenVerify, { note: 'EndDisagreesWithExit' }));
    });

    Test.case('an exit code outside the table reads as failed', function() {
        expectLog(framedLog(RedVerify), { exit: 3 }, read('Failed', RedVerify, { note: 'ExitUnknown' }));
    });

    Test.case("a note that fails a report leaves an exit's NotNow as it is", function() {
        const notNowNeverEnded = [
            BeginVerify,
            TestsStarted,
            '{"type":"End","outcome":"NotNow","seconds":0.1,"reason":"not now, said Tests: the machine isn\'t quiet"}',
        ];
        expectLog(
            framedLog(notNowNeverEnded),
            { exit: 75 },
            read('NotNow', notNowNeverEnded, { note: 'StepNeverEnded', step: 'Tests' }),
        );
    });
});

Test.group('a frame line', function() {
    Test.case("a frame whose numbers don't parse is malformed", function() {
        expectLog(
            replacedAt(green, 2, `${FramePrefix}three 1/1 e30=`),
            { exit: 0 },
            refusedAtLine('FrameMalformed', 3, 2),
        );
    });

    Test.case("a frame whose base64 doesn't decode is malformed", function() {
        expectLog(
            replacedAt(green, 2, `${FramePrefix}3 1/1 not*base64`),
            { exit: 0 },
            refusedAtLine('FrameMalformed', 3, 2),
        );
    });

    Test.case('pieces count from 1', function() {
        expectLog(
            replacedAt(green, 2, replacedFirst(thirdFrame, ' 1/1 ', ' 0/1 ')),
            { exit: 0 },
            refusedAtLine('FrameMalformed', 3, 2),
        );
    });

    Test.case('a piece past its pieces is malformed', function() {
        expectLog(
            replacedAt(green, 2, replacedFirst(thirdFrame, ' 1/1 ', ' 2/1 ')),
            { exit: 0 },
            refusedAtLine('FrameMalformed', 3, 2),
        );
    });

    Test.case("an object's frames that change their count of pieces are malformed", function() {
        const buildStartedPieces = frames(3, BuildStarted, 30);
        expectLog(
            [
                ...green.slice(0, 2),
                ...replacedAt(buildStartedPieces, 1, replacedFirst(lineAt(buildStartedPieces, 1), ' 2/2 ', ' 2/3 ')),
                ...green.slice(3),
            ],
            { exit: 0 },
            refusedAtLine('FrameMalformed', 4, 2),
        );
    });

    Test.case('objects 1, 2 and then 4 are a piece out of order', function() {
        expectLog([...green.slice(0, 2), ...green.slice(3)], { exit: 0 }, refusedAtLine('PieceOutOfOrder', 3, 2));
    });

    Test.case('a frame under the prefix steward-record: is malformed, refused by name', function() {
        expectLogRefusedByName(
            replacedAt(green, 0, replacedFirst(lineAt(green, 0), FramePrefix, 'steward-record: ')),
            refusedAtLine('FrameMalformed', 1, 0),
            '"steward-record:"',
        );
    });

    Test.case('an end line under the prefix steward-record-end: is malformed, refused by name', function() {
        expectLogRefusedByName(
            replacedAt(green, 7, replacedFirst(lineAt(green, 7), EndPrefix, 'steward-record-end: ')),
            refusedAtLine('FrameMalformed', 8, 7),
            '"steward-record-end:"',
        );
    });
});

Test.group('the end line', function() {
    Test.case('a second end line is refused', function() {
        expectLog([...green, endLine(GreenVerify)], { exit: 0 }, refusedAtLine('EndLineRepeated', 9, 7));
    });

    Test.case('a frame printed after the end line is refused', function() {
        expectLog(
            [...green, ...frames(8, EndPassed, PieceBytesMost)],
            { exit: 0 },
            refusedAtLine('EndLineRepeated', 9, 7),
        );
    });

    Test.case("an end line counting no objects is refused as a report whose first object isn't Begin", function() {
        expectLog([endLine([])], { exit: 0 }, refusedWhole('FirstNotBegin', 0));
    });

    // A Failure in object 5 is read early, and a notice it drove must be revised once the sha256 disagrees.
    Test.case('an early Failure whose report never reads is refused after it was read', function() {
        expectLog(
            replacedAt(framedLog(RedVerify), 7, endLine(GreenVerify)),
            { exit: 1 },
            refusedAtLine('HashDisagrees', 8, 7),
        );
    });

    Test.case("the end line's count is checked before its sha256", function() {
        expectLog(
            replacedAt(green, 7, replacedFirst(endLine(RedVerify), `${EndPrefix}7 `, `${EndPrefix}6 `)),
            { exit: 0 },
            refusedAtLine('CountDisagrees', 8, 7),
        );
    });
});
