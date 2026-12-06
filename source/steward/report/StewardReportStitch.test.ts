// Holds the stitcher to every row of contract/Report.md's Stitching table, and to the table's order where more than one
// row holds at once: every row is checked across every part before the next row. Each test builds its explain report
// and its parts as JSON lines and asserts the whole verdict, with the part or step it names.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import type { StitchAnswerType } from '@nexus/source/steward/report/StewardReportStitch';
import { stewardReportStitch } from '@nexus/source/steward/report/StewardReportStitch';
import {
    BaseCommit,
    beginOf,
    CandidateCommit,
    declarationOf,
    EndPassed,
    handed,
    OtherCommit,
    partOf,
    partReport,
    passingUnasked,
    planFromBase,
    planWithBegin,
    reportBytes,
    VerifyPlanned,
    wholeVerify,
} from '@nexus/source/steward/tests/StewardTestStitchReports';
import { Test } from '@nexus/source/testing/Test';

const buildPart = partOf({ asked: ['Build'] });
const lintPart = partOf({ asked: ['Lint'] });
const testsPart = partOf({ asked: ['Tests'] });
const threeParts = [buildPart, lintPart, testsPart];
const beginFromBase = beginOf('Explain', { commit: BaseCommit, builtFrom: BaseCommit });

// The verdicts more than one case expects, each the whole answer.
const planUnread: StitchAnswerType = { verdict: 'Void', reason: 'PlanUnread' };
const planNotFromBase: StitchAnswerType = { verdict: 'Void', reason: 'PlanNotFromBase' };
const testsMissing: StitchAnswerType = { verdict: 'Void', reason: 'StepMissing', step: 'Tests' };

Test.group('stitch', function() {
    Test.group('Passed', function() {
        Test.case('three parts each passing one planned step pass', function() {
            Assert.equal(stewardReportStitch(planFromBase(), threeParts), { verdict: 'Passed' });
        });

        Test.case('a step replayed from a kept verdict counts as passed', function() {
            Assert.equal(
                stewardReportStitch(planFromBase(), [
                    partOf({ asked: ['Build', 'Lint'] }),
                    partOf({ asked: ['Tests'], endings: { Tests: 'Replayed' } }),
                ]),
                { verdict: 'Passed' },
            );
        });

        Test.case('parts pass whatever order a runner hands them in', function() {
            Assert.equal(stewardReportStitch(planFromBase(), [testsPart, buildPart, lintPart]), { verdict: 'Passed' });
        });
    });

    Test.group('PlanUnread', function() {
        Test.case('an explain report that reads as none is no plan', function() {
            Assert.equal(stewardReportStitch(utf8ToBytes(`${beginFromBase}\nnot json\n`), threeParts), planUnread);
        });

        Test.case('a report of another command is no plan', function() {
            Assert.equal(stewardReportStitch(wholeVerify().report, threeParts), planUnread);
        });

        Test.case('an explain whose declaration holds no Verify is no plan', function() {
            const plan = reportBytes([
                beginFromBase,
                declarationOf('"Measure":{"steps":[{"name":"Measure","phase":"Measure"}]}'),
                EndPassed,
            ]);
            Assert.equal(stewardReportStitch(plan, threeParts), planUnread);
        });

        Test.case('an explain that ended Refused is no plan', function() {
            const plan = reportBytes([
                beginFromBase,
                declarationOf(VerifyPlanned),
                '{"type":"End","outcome":"Refused","seconds":0.1,"reason":"STEWARD_BUILT_FROM is not Base"}',
            ]);
            Assert.equal(stewardReportStitch(plan, threeParts), planUnread);
        });

        Test.case('an explain cut off after its Begin reads Failed and is no plan', function() {
            Assert.equal(stewardReportStitch(reportBytes([beginFromBase]), threeParts), planUnread);
        });

        Test.case('a plan that does not read is named before the parts are counted', function() {
            Assert.equal(stewardReportStitch(utf8ToBytes(''), []), planUnread);
        });
    });

    Test.group('NoParts', function() {
        Test.case('a runner handed no parts has nothing to stitch', function() {
            Assert.equal(stewardReportStitch(planFromBase(), []), { verdict: 'Void', reason: 'NoParts' });
        });
    });

    Test.group('PartUnread', function() {
        Test.case('a part whose report reads as none is named', function() {
            const lintObjects = partReport({ asked: ['Lint'] }).objects;
            const cut = utf8ToBytes(`${lintObjects.slice(0, 2).join('\n')}\n\n`);
            Assert.equal(stewardReportStitch(planFromBase(), [buildPart, { report: cut, exit: 0 }, testsPart]), {
                verdict: 'Void',
                reason: 'PartUnread',
                part: 2,
            });
        });

        Test.case('an unread later part is named before a whole run in an earlier one', function() {
            Assert.equal(
                stewardReportStitch(planFromBase(), [wholeVerify(), lintPart, { report: utf8ToBytes(''), exit: 0 }]),
                {
                    verdict: 'Void',
                    reason: 'PartUnread',
                    part: 3,
                },
            );
        });
    });

    Test.group('PartWhole', function() {
        Test.case('a part whose Begin names no steps is a whole run', function() {
            Assert.equal(stewardReportStitch(planFromBase(), [buildPart, wholeVerify()]), {
                verdict: 'Void',
                reason: 'PartWhole',
                part: 2,
            });
        });

        Test.case('a part of another command is no part of a verify', function() {
            Assert.equal(
                stewardReportStitch(planFromBase(), [
                    buildPart,
                    partOf({ asked: ['Lint'], command: 'Measure' }),
                    testsPart,
                ]),
                {
                    verdict: 'Void',
                    reason: 'PartWhole',
                    part: 2,
                },
            );
        });

        Test.case('a whole run in a later part is named before an earlier part that disagrees', function() {
            const noCommit = partOf({ asked: ['Build'], begin: { commit: undefined } });
            Assert.equal(stewardReportStitch(planFromBase(), [noCommit, wholeVerify()]), {
                verdict: 'Void',
                reason: 'PartWhole',
                part: 2,
            });
        });
    });

    Test.group('PartsDisagree', function() {
        Test.case('a part judging another commit', function() {
            Assert.equal(
                stewardReportStitch(planFromBase(), [
                    buildPart,
                    lintPart,
                    partOf({ asked: ['Tests'], begin: { commit: OtherCommit } }),
                ]),
                { verdict: 'Void', reason: 'PartsDisagree', part: 3 },
            );
        });

        Test.case('a part judged against another base', function() {
            Assert.equal(
                stewardReportStitch(planFromBase(), [
                    buildPart,
                    partOf({ asked: ['Lint'], begin: { base: OtherCommit } }),
                    testsPart,
                ]),
                { verdict: 'Void', reason: 'PartsDisagree', part: 2 },
            );
        });

        Test.case('a part of another steward build', function() {
            Assert.equal(
                stewardReportStitch(planFromBase(), [
                    buildPart,
                    partOf({ asked: ['Lint'], begin: { builtFrom: CandidateCommit } }),
                    testsPart,
                ]),
                { verdict: 'Void', reason: 'PartsDisagree', part: 2 },
            );
        });

        Test.case('a part of another project', function() {
            Assert.equal(
                stewardReportStitch(planFromBase(), [
                    buildPart,
                    partOf({ asked: ['Lint'], begin: { project: 'other' } }),
                    testsPart,
                ]),
                { verdict: 'Void', reason: 'PartsDisagree', part: 2 },
            );
        });

        Test.case('a first part not naming its build', function() {
            Assert.equal(
                stewardReportStitch(planFromBase(), [
                    partOf({ asked: ['Build'], begin: { builtFrom: undefined } }),
                    lintPart,
                    testsPart,
                ]),
                { verdict: 'Void', reason: 'PartsDisagree', part: 1 },
            );
        });

        Test.case('a part not naming its commit', function() {
            Assert.equal(
                stewardReportStitch(planFromBase(), [
                    buildPart,
                    partOf({ asked: ['Lint'], begin: { commit: undefined } }),
                    testsPart,
                ]),
                { verdict: 'Void', reason: 'PartsDisagree', part: 2 },
            );
        });
    });

    Test.group('PlanNotFromBase', function() {
        Test.case("a plan from the candidate's steward", function() {
            const plan = planWithBegin(
                beginOf('Explain', { commit: CandidateCommit, base: BaseCommit, builtFrom: CandidateCommit }),
            );
            Assert.equal(stewardReportStitch(plan, threeParts), planNotFromBase);
        });

        Test.case('a plan not naming its build', function() {
            Assert.equal(
                stewardReportStitch(planWithBegin(beginOf('Explain', { commit: BaseCommit })), threeParts),
                planNotFromBase,
            );
        });

        Test.case('a plan of another project', function() {
            const plan = planWithBegin(
                beginOf('Explain', { project: 'other', commit: BaseCommit, builtFrom: BaseCommit }),
            );
            Assert.equal(stewardReportStitch(plan, threeParts), planNotFromBase);
        });

        Test.case("parts that name no base agree, but no plan can be the base steward's", function() {
            const parts = ['Build', 'Lint', 'Tests'].map(function(step) {
                return partOf({ asked: [step], begin: { base: undefined } });
            });
            Assert.equal(stewardReportStitch(planFromBase(), parts), planNotFromBase);
        });

        Test.case('a plan from another steward is named before a step not planned', function() {
            const plan = planWithBegin(beginOf('Explain', { commit: CandidateCommit, builtFrom: CandidateCommit }));
            const smoke = partOf({ asked: ['Smoke'], extraSteps: [['Smoke', 'Test']] });
            Assert.equal(stewardReportStitch(plan, [smoke]), planNotFromBase);
        });
    });

    Test.group('StepNotPlanned', function() {
        Test.case('a part asked a step the plan does not hold', function() {
            const smoke = partOf({ asked: ['Lint', 'Smoke'], extraSteps: [['Smoke', 'Test']] });
            Assert.equal(stewardReportStitch(planFromBase(), [buildPart, smoke, testsPart]), {
                verdict: 'Void',
                reason: 'StepNotPlanned',
                step: 'Smoke',
            });
        });

        Test.case('an empty Verify is still a plan, so every step asked is not planned', function() {
            const plan = reportBytes([beginFromBase, declarationOf('"Verify":{"steps":[]}'), EndPassed]);
            Assert.equal(stewardReportStitch(plan, threeParts), {
                verdict: 'Void',
                reason: 'StepNotPlanned',
                step: 'Build',
            });
        });

        Test.case('a step not planned is named before a step doubled earlier in the parts', function() {
            const smoke = partOf({ asked: ['Build', 'Smoke'], extraSteps: [['Smoke', 'Test']] });
            Assert.equal(stewardReportStitch(planFromBase(), [buildPart, smoke]), {
                verdict: 'Void',
                reason: 'StepNotPlanned',
                step: 'Smoke',
            });
        });
    });

    Test.group('StepDoubled', function() {
        Test.case('two parts both asked a step and passed it: never first wins', function() {
            Assert.equal(
                stewardReportStitch(planFromBase(), [
                    partOf({ asked: ['Build', 'Lint'] }),
                    partOf({ asked: ['Lint', 'Tests'] }),
                ]),
                {
                    verdict: 'Void',
                    reason: 'StepDoubled',
                    step: 'Lint',
                },
            );
        });

        Test.case('a doubled step is named before a failed part', function() {
            const failing = partOf({ asked: ['Build', 'Lint', 'Tests'], endings: { Tests: 'Failed' } });
            Assert.equal(stewardReportStitch(planFromBase(), [buildPart, failing]), {
                verdict: 'Void',
                reason: 'StepDoubled',
                step: 'Build',
            });
        });
    });

    Test.group('PartFailed', function() {
        Test.case('a part that failed a step is named before any step is missed', function() {
            const failing = partOf({ asked: ['Lint', 'Tests'], endings: { Lint: 'Failed' } });
            Assert.equal(stewardReportStitch(planFromBase(), [buildPart, failing]), {
                verdict: 'Failed',
                reason: 'PartFailed',
                part: 2,
            });
        });

        Test.case('a part whose report says Passed under exit 1 is not Passed', function() {
            const lint = partReport({ asked: ['Lint'] });
            Assert.equal(
                stewardReportStitch(planFromBase(), [buildPart, handed({ objects: lint.objects, exit: 1 }), testsPart]),
                {
                    verdict: 'Failed',
                    reason: 'PartFailed',
                    part: 2,
                },
            );
        });
    });

    Test.group('StepMissing', function() {
        Test.case('a planned step no part asked', function() {
            Assert.equal(stewardReportStitch(planFromBase(), [buildPart, lintPart]), testsMissing);
        });

        Test.case('a step every part skipped as not asked', function() {
            Assert.equal(stewardReportStitch(planFromBase(), [partOf({ asked: ['Build', 'Lint'] })]), testsMissing);
        });

        Test.case('a step a part asked but recorded Skipped for another reason', function() {
            const skipped = partOf({ asked: ['Tests'], endings: { Tests: { skipped: 'nothing to test' } } });
            Assert.equal(stewardReportStitch(planFromBase(), [buildPart, lintPart, skipped]), testsMissing);
        });

        Test.case('a step a part ended Passed without being asked is never its pass', function() {
            const unasked = passingUnasked(partReport({ asked: ['Build', 'Lint'] }), 'Tests', 'Test');
            Assert.equal(stewardReportStitch(planFromBase(), [unasked]), testsMissing);
        });
    });
});
