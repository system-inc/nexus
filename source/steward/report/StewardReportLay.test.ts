// Holds the lay reader to every row of contract/Report.md's Taking a lay table, in its order: ReportUnread, then
// LayFromCandidate, then None, then Taken. Each test builds its explain report as JSON lines and asserts the whole
// answer.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import type { LayAnswerType } from '@nexus/source/steward/report/StewardReportLay';
import { takeLay } from '@nexus/source/steward/report/StewardReportLay';
import {
    BaseCommit,
    beginOf,
    CandidateCommit,
    declarationOf,
    EndPassed,
    OtherCommit,
    reportBytes,
    VerifyPlanned,
} from '@nexus/source/steward/tests/StewardTestStitchReports';
import { Test } from '@nexus/source/testing/Test';

const beginFromBase = beginOf('Explain', { commit: BaseCommit, builtFrom: BaseCommit });
const beginFromCandidate = beginOf('Explain', {
    commit: CandidateCommit,
    base: BaseCommit,
    builtFrom: CandidateCommit,
});

// A lay: the files it was derived from and the modules its closure holds, each sorted with none repeated.
const lay = `{"paths":[".gitmodules","go.mod","go.sum","pnpm-lock.yaml"],"modules":[{"system":"Git","name":"libraries/structure","version":"${BaseCommit}"},{"system":"Go","name":"golang.org/x/mod","version":"v0.22.0"},{"system":"Npm","name":"typescript","version":"5.7.2"}]}`;
const declarationWithLay = declarationOf(VerifyPlanned, `,"lay":${lay}`);
const declarationWithoutLay = declarationOf(VerifyPlanned);

const reportUnread: LayAnswerType = { answer: 'Refused', reason: 'ReportUnread' };
const layFromCandidate: LayAnswerType = { answer: 'Refused', reason: 'LayFromCandidate' };

Test.group('takeLay', function() {
    Test.case('takes the lay of an explain built from the base, as written', function() {
        Assert.equal(takeLay(reportBytes([beginFromBase, declarationWithLay, EndPassed]), BaseCommit), {
            answer: 'Taken',
            lay: {
                paths: ['.gitmodules', 'go.mod', 'go.sum', 'pnpm-lock.yaml'],
                modules: [
                    { system: 'Git', name: 'libraries/structure', version: BaseCommit },
                    { system: 'Go', name: 'golang.org/x/mod', version: 'v0.22.0' },
                    { system: 'Npm', name: 'typescript', version: '5.7.2' },
                ],
            },
        });
    });

    Test.case('answers None for an explain built from the base that holds no lay', function() {
        Assert.equal(takeLay(reportBytes([beginFromBase, declarationWithoutLay, EndPassed]), BaseCommit), {
            answer: 'None',
        });
    });

    Test.group('ReportUnread', function() {
        Test.case('a report that reads as none, its declaration cut off mid-object', function() {
            const cut = utf8ToBytes(`${beginFromBase}\n${declarationWithLay.slice(0, 120)}\n`);
            Assert.equal(takeLay(cut, BaseCommit), reportUnread);
        });

        Test.case('a report that reads but is not an Explain', function() {
            const verify = beginOf('Verify', { commit: BaseCommit, builtFrom: BaseCommit });
            Assert.equal(takeLay(reportBytes([verify, EndPassed]), BaseCommit), reportUnread);
        });

        Test.case('an explain built from the base that ended Refused', function() {
            const refused =
                '{"type":"End","outcome":"Refused","seconds":0.1,"reason":"STEWARD_BUILT_FROM is not Base"}';
            Assert.equal(takeLay(reportBytes([beginFromBase, declarationWithLay, refused]), BaseCommit), reportUnread);
        });

        Test.case('an explain cut off after its Begin reads Failed and cannot say the box needs nothing', function() {
            Assert.equal(takeLay(reportBytes([beginFromBase]), BaseCommit), reportUnread);
        });
    });

    Test.group('LayFromCandidate', function() {
        Test.case("a lay from the candidate's steward", function() {
            Assert.equal(
                takeLay(reportBytes([beginFromCandidate, declarationWithLay, EndPassed]), BaseCommit),
                layFromCandidate,
            );
        });

        Test.case('an explain whose Begin names no builtFrom', function() {
            const noBuild = beginOf('Explain', { commit: BaseCommit });
            Assert.equal(takeLay(reportBytes([noBuild, declarationWithLay, EndPassed]), BaseCommit), layFromCandidate);
        });

        Test.case('an explain built from a base other than the one the job is placed for', function() {
            Assert.equal(
                takeLay(reportBytes([beginFromBase, declarationWithLay, EndPassed]), OtherCommit),
                layFromCandidate,
            );
        });

        Test.case('a candidate-built explain holding no lay is refused, not None', function() {
            Assert.equal(
                takeLay(reportBytes([beginFromCandidate, declarationWithoutLay, EndPassed]), BaseCommit),
                layFromCandidate,
            );
        });
    });
});
