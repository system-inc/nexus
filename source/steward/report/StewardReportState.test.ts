// Holds each object's place in a report to contract/Report.md's reasons table: Begin first and only there, the
// objects that may appear once or only in certain reports, steps that open and close in order, a step field naming a
// step already seen, and an event held to the declaration a reader was handed. An object's text is checked first, as
// one JSON object or NotJson, then its shape.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import {
    BaselineSmall,
    BeginExplain,
    BeginMeasure,
    BeginVerify,
    BlockBuiltDeclaration,
    BuildPassed,
    BuildStarted,
    CountReplayed,
    EndExplainPassed,
    EndFailed,
    EndPassed,
    expectFile,
    expectLog,
    expectObjectRefused,
    expectReads,
    ExplainDeclared,
    failureWithMessage,
    framedLog,
    GreenVerify,
    inserted,
    MachineText,
    MeasurePassed,
    MeasureStarted,
    read,
    RedVerify,
    refusedAtObject,
    replacedAt,
    TestsFailed,
    TestsFailure,
    TestsStarted,
    VerifyLanding,
    wholeReport,
} from '@nexus/source/steward/report/tests/StewardTestReportTexts';
import { Test } from '@nexus/source/testing/Test';

// BeginVerify naming event.
function beginWithEvent(event: string): string {
    return `${BeginVerify.slice(0, -1)},"event":"${event}"}`;
}

// An object's text must be one JSON object as the contract reads it, NotJson otherwise: text that doesn't parse, a
// value that isn't an object, a key given twice, and bytes that aren't UTF-8.
Test.group("an object's text", function() {
    Test.case("text that isn't JSON is NotJson", function() {
        expectObjectRefused(2, '{"type":"StepStarted","name":"Build",', 'NotJson');
    });

    Test.case('JSON that is an array, not an object, is NotJson', function() {
        expectObjectRefused(2, '["StepStarted"]', 'NotJson');
    });

    Test.case('an object naming a key twice is NotJson', function() {
        expectObjectRefused(2, '{"type":"StepStarted","name":"Build","phase":"Build","phase":"Test"}', 'NotJson');
    });

    Test.case("a line of a file whose bytes aren't UTF-8 is NotJson", function() {
        const before = utf8ToBytes(wholeReport(GreenVerify.slice(0, 2)));
        const notUtf8 = new Uint8Array([
            ...utf8ToBytes('{"type":"StepStarted","name":"Bu'),
            0xff,
            ...utf8ToBytes('ild","phase":"Build"}\n'),
        ]);
        expectFile(new Uint8Array([...before, ...notUtf8]), { exit: 0 }, refusedAtObject('NotJson', 3));
    });
});

Test.group('Begin', function() {
    Test.case('a report opening with Machine is refused', function() {
        expectObjectRefused(0, MachineText, 'FirstNotBegin');
    });

    Test.case('a forged Begin in the middle is refused', function() {
        expectObjectRefused(4, BeginVerify, 'FirstNotBegin');
    });
});

Test.group('objects where their type may not be', function() {
    Test.case('`Machine` after the first step', function() {
        expectObjectRefused(4, MachineText, 'ObjectMisplaced');
    });

    Test.case('a Declaration in a verify report', function() {
        expectObjectRefused(1, ExplainDeclared, 'ObjectMisplaced');
    });

    Test.case("an Explain report whose second object isn't its Declaration", function() {
        expectLog(framedLog([BeginExplain, EndExplainPassed]), { exit: 0 }, refusedAtObject('ObjectMisplaced', 2));
    });

    Test.case('a Count after End', function() {
        expectLog(framedLog([...GreenVerify, CountReplayed]), { exit: 0 }, refusedAtObject('ObjectMisplaced', 8));
    });

    Test.case('a Landing in a verify report whose tests failed', function() {
        expectLog(framedLog(inserted(RedVerify, 6, VerifyLanding)), { exit: 1 }, refusedAtObject('ObjectMisplaced', 7));
    });

    Test.case('a Landing in a measure report', function() {
        expectLog(
            framedLog([BeginMeasure, MeasureStarted, MeasurePassed, VerifyLanding, EndPassed]),
            { exit: 0 },
            refusedAtObject('ObjectMisplaced', 4),
        );
    });

    Test.case('after a Landing, nothing but End', function() {
        expectLog(
            framedLog(inserted(GreenVerify, 6, VerifyLanding, MeasureStarted)),
            { exit: 0 },
            refusedAtObject('ObjectMisplaced', 8),
        );
    });

    Test.case('a Landing may follow a Measure step that ended Skipped', function() {
        expectReads(
            [
                BeginVerify,
                BuildStarted,
                BuildPassed,
                '{"type":"StepEnded","name":"Speed","phase":"Measure","outcome":"Skipped","seconds":0.4,"reason":"the machine isn\'t quiet enough to measure"}',
                '{"type":"Landing","tree":"89abcdef0123456789abcdef0123456789abcdef","message":"Stamp the version","measureSkipped":[{"step":"Speed","reason":"the machine isn\'t quiet enough to measure"}]}',
                EndPassed,
            ],
            0,
            'Passed',
        );
    });

    // Only a Land lands, so a Landing in a report whose Begin names another event, a Proof or a Cut among them, is
    // misplaced, and a reader never takes a proof or a cut for a land's green. A Begin naming Land, or naming no event,
    // may hold one.
    Test.case('a Landing in a proof or a cut report is misplaced', function() {
        for(const event of ['Proof', 'Fill', 'Cut', 'Push', 'Ask']) {
            expectLog(
                framedLog(inserted(replacedAt(GreenVerify, 0, beginWithEvent(event)), 6, VerifyLanding)),
                { exit: 0 },
                refusedAtObject('ObjectMisplaced', 7),
            );
        }
    });

    Test.case('a Landing in a land report reads', function() {
        const landed = inserted(replacedAt(GreenVerify, 0, beginWithEvent('Land')), 6, VerifyLanding);
        expectReads(landed, 0, 'Passed');
    });

    Test.case('a Landing after a step that ended Skipped in another phase is misplaced', function() {
        expectLog(
            framedLog([
                BeginVerify,
                BuildStarted,
                BuildPassed,
                '{"type":"StepEnded","name":"Tests","phase":"Test","outcome":"Skipped","seconds":0,"reason":"this run\'s stage is build"}',
                VerifyLanding,
                EndPassed,
            ]),
            { exit: 0 },
            refusedAtObject('ObjectMisplaced', 5),
        );
    });

    Test.case('two Baselines', function() {
        expectLog(
            framedLog([BeginMeasure, MeasureStarted, BaselineSmall, BaselineSmall, MeasurePassed, EndPassed]),
            { exit: 0 },
            refusedAtObject('ObjectMisplaced', 4),
        );
    });

    Test.case(
        "an object's shape is checked before its place: a message past its bound, naming a step never started",
        function() {
            expectLog(
                framedLog(replacedAt(GreenVerify, 3, failureWithMessage(4001))),
                { exit: 0 },
                refusedAtObject('FieldPastBound', 4, 'message'),
            );
        },
    );
});

Test.group('steps', function() {
    Test.case('`Tests` started while Build is open', function() {
        expectObjectRefused(3, TestsStarted, 'StepOverlaps');
    });

    Test.case('`Build` ended Passed while only Lint was open', function() {
        expectLog(
            framedLog(replacedAt(GreenVerify, 2, '{"type":"StepStarted","name":"Lint","phase":"Check"}')),
            { exit: 0 },
            refusedAtObject('StepNotStarted', 4, 'name'),
        );
    });

    Test.case('`Build` started a second time', function() {
        expectLog(
            framedLog(inserted(GreenVerify, 4, BuildStarted)),
            { exit: 0 },
            refusedAtObject('StepRepeated', 5, 'name'),
        );
    });

    Test.case('`Build` ended Passed, then Skipped', function() {
        expectLog(
            framedLog(
                inserted(
                    GreenVerify,
                    4,
                    '{"type":"StepEnded","name":"Build","phase":"Build","outcome":"Skipped","seconds":0}',
                ),
            ),
            { exit: 0 },
            refusedAtObject('StepRepeated', 5, 'name'),
        );
    });

    Test.case('a step started, then found replayable, ends Replayed and is closed', function() {
        expectReads(
            [
                BeginVerify,
                TestsStarted,
                '{"type":"StepEnded","name":"Tests","phase":"Test","outcome":"Replayed","seconds":0.4}',
                EndPassed,
            ],
            0,
            'Passed',
        );
    });

    Test.case('fail fast: the step after the failed one is recorded Skipped, standing alone', function() {
        const skipped = [
            BeginVerify,
            TestsStarted,
            TestsFailure,
            TestsFailed,
            '{"type":"StepEnded","name":"Measure","phase":"Measure","outcome":"Skipped","seconds":0}',
            EndFailed,
        ];
        expectLog(framedLog(skipped), { exit: 1 }, read('Failed', skipped));
    });

    Test.case('a Count naming a step not yet started', function() {
        expectObjectRefused(
            3,
            '{"type":"Count","step":"Tests","name":"packages run","value":10}',
            'StepUnknown',
            'step',
        );
    });
});

// An event the declaration the reader is handed doesn't name.
const blockLost = '{"type":"Event","name":"BlockLost","fields":{"block":"stage3"}}';

Test.group('events and the declaration a reader is handed', function() {
    Test.case("an event the declaration doesn't name", function() {
        expectLog(
            framedLog(inserted(GreenVerify, 6, blockLost)),
            { exit: 0, declaration: BlockBuiltDeclaration },
            refusedAtObject('EventUndeclared', 7, 'name'),
        );
    });

    Test.case('a field of another type than the declaration says', function() {
        expectLog(
            framedLog(
                inserted(
                    GreenVerify,
                    6,
                    '{"type":"Event","name":"BlockBuilt","fields":{"block":"stage3","units":"120"}}',
                ),
            ),
            { exit: 0, declaration: BlockBuiltDeclaration },
            refusedAtObject('EventUndeclared', 7, 'fields.units'),
        );
    });

    Test.case('an event without a field the declaration lists', function() {
        expectLog(
            framedLog(
                inserted(
                    GreenVerify,
                    6,
                    '{"type":"Event","name":"BlockBuilt","fields":{"block":"stage3","units":120,"replayed":118}}',
                ),
            ),
            { exit: 0, declaration: BlockBuiltDeclaration },
            refusedAtObject('EventUndeclared', 7, 'fields.vouched'),
        );
    });

    Test.case('handed no declaration, an event is held only to its bounds', function() {
        expectReads(inserted(GreenVerify, 6, blockLost), 0, 'Passed');
    });
});
