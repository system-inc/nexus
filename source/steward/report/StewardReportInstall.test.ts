// Holds the install reader to every row of contract/Report.md's Taking an install table, in its order: ReportUnread, then
// InstallFromCandidate, then None, then Taken. Each test builds its explain report as JSON lines and asserts the whole
// answer.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import type { InstallAnswerType } from '@nexus/source/steward/report/StewardReportInstall';
import { takeInstall } from '@nexus/source/steward/report/StewardReportInstall';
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

// An install: the files it was derived from and the modules its closure holds, each sorted with none repeated.
const install = `{"paths":[".gitmodules","go.mod","go.sum","pnpm-lock.yaml"],"modules":[{"system":"Git","name":"libraries/structure","version":"${BaseCommit}"},{"system":"Go","name":"golang.org/x/mod","version":"v0.22.0"},{"system":"Npm","name":"typescript","version":"5.7.2"}]}`;
const declarationWithInstall = declarationOf(VerifyPlanned, `,"install":${install}`);
const declarationWithoutInstall = declarationOf(VerifyPlanned);

const reportUnread: InstallAnswerType = { answer: 'Refused', reason: 'ReportUnread' };
const installFromCandidate: InstallAnswerType = { answer: 'Refused', reason: 'InstallFromCandidate' };

Test.group('takeInstall', function() {
    Test.case('takes the install of an explain built from the base, as written', function() {
        Assert.equal(takeInstall(reportBytes([beginFromBase, declarationWithInstall, EndPassed]), BaseCommit), {
            answer: 'Taken',
            install: {
                paths: ['.gitmodules', 'go.mod', 'go.sum', 'pnpm-lock.yaml'],
                modules: [
                    { system: 'Git', name: 'libraries/structure', version: BaseCommit },
                    { system: 'Go', name: 'golang.org/x/mod', version: 'v0.22.0' },
                    { system: 'Npm', name: 'typescript', version: '5.7.2' },
                ],
            },
        });
    });

    Test.case('answers None for an explain built from the base that holds no install', function() {
        Assert.equal(takeInstall(reportBytes([beginFromBase, declarationWithoutInstall, EndPassed]), BaseCommit), {
            answer: 'None',
        });
    });

    Test.group('ReportUnread', function() {
        Test.case('a report that reads as none, its declaration cut off mid-object', function() {
            const cut = utf8ToBytes(`${beginFromBase}\n${declarationWithInstall.slice(0, 120)}\n`);
            Assert.equal(takeInstall(cut, BaseCommit), reportUnread);
        });

        Test.case('a report that reads but is not an Explain', function() {
            const verify = beginOf('Verify', { commit: BaseCommit, builtFrom: BaseCommit });
            Assert.equal(takeInstall(reportBytes([verify, EndPassed]), BaseCommit), reportUnread);
        });

        Test.case('an explain built from the base that ended Refused', function() {
            const refused =
                '{"type":"End","outcome":"Refused","seconds":0.1,"reason":"STEWARD_BUILT_FROM is not Base"}';
            Assert.equal(
                takeInstall(reportBytes([beginFromBase, declarationWithInstall, refused]), BaseCommit),
                reportUnread,
            );
        });

        Test.case('an explain cut off after its Begin reads Failed and cannot say the box needs nothing', function() {
            Assert.equal(takeInstall(reportBytes([beginFromBase]), BaseCommit), reportUnread);
        });
    });

    Test.group('InstallFromCandidate', function() {
        Test.case("an install from the candidate's steward", function() {
            Assert.equal(
                takeInstall(reportBytes([beginFromCandidate, declarationWithInstall, EndPassed]), BaseCommit),
                installFromCandidate,
            );
        });

        Test.case('an explain whose Begin names no builtFrom', function() {
            const noBuild = beginOf('Explain', { commit: BaseCommit });
            Assert.equal(
                takeInstall(reportBytes([noBuild, declarationWithInstall, EndPassed]), BaseCommit),
                installFromCandidate,
            );
        });

        Test.case('an explain built from a base other than the one the job is placed for', function() {
            Assert.equal(
                takeInstall(reportBytes([beginFromBase, declarationWithInstall, EndPassed]), OtherCommit),
                installFromCandidate,
            );
        });

        Test.case('a candidate-built explain holding no install is refused, not None', function() {
            Assert.equal(
                takeInstall(reportBytes([beginFromCandidate, declarationWithoutInstall, EndPassed]), BaseCommit),
                installFromCandidate,
            );
        });
    });
});
