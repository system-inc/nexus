// Holds the library's own FirstParent step to its contract: on a Land or a Proof with a base it passes a candidate
// whose first parent is the base, fails one made on anything else with a Failure naming both commits, and refuses one
// it can't read; on any other run it isn't there at all. It judges nothing of the project, so a run in which it alone passed
// is refused.

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import type { ProjectInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import type { ReadObjectInterface } from '@nexus/source/steward/report/StewardReportReader';
import {
    ExampleBase,
    ExampleCandidate,
    singleTestsProject,
    SingleTestsReport,
} from '@nexus/source/steward/tests/StewardTestCommandExamples';
import type { RanInterface } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { readRunLog, runCommand, stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import {
    beginJson,
    endedJson,
    endJson,
    endReasonApart,
    filesUnder,
    reportJsonOf,
    startedJson,
} from '@nexus/source/steward/tests/StewardTestReportJson';
import { layFiles, Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import {
    commitText,
    ExampleBaseA,
    ExampleBaseB,
    layCheckout,
    objectName,
    writeLoose,
} from '@nexus/source/version-control/tests/GitFixtures';

const scratch = new Scratch('steward-first-parent-');

Test.afterAll(function() {
    scratch.remove();
});

// What one run of verify left: its exit, its report in a word or two an object, its Failures' messages, and its
// standard error.
interface FirstParentRunInterface {
    readonly exit: number;
    readonly objects: string[];
    readonly failures: string[];
    readonly standardError: string;
}

// Says the steps' objects and the End in a word or two, keeping each Failure's message apart, so a test compares
// the run's course at a glance.
function describeRun(ran: RanInterface, objects: readonly ReadObjectInterface[]): FirstParentRunInterface {
    const described: FirstParentRunInterface = {
        exit: ran.exit,
        objects: [],
        failures: [],
        standardError: ran.standardError,
    };
    for(const read of objects) {
        if(read.object.type === 'StepStarted') {
            described.objects.push(`Started ${read.object.name}`);
        }
        else if(read.object.type === 'StepEnded') {
            described.objects.push(`Ended ${read.object.name} ${read.object.outcome}`);
        }
        else if(read.object.type === 'Failure') {
            described.objects.push(`Failure ${read.object.step}`);
            described.failures.push(read.object.message);
        }
        else if(read.object.type === 'End') {
            described.objects.push(`End ${read.object.outcome}`);
        }
    }
    return described;
}

// Runs verify of a project holding a Prepare step, a Preflight step and a Test step, written out of phase order, in
// the checkout at root with the variables given, and reads its report.
async function runWithFirstParent(
    root: string,
    variables: Readonly<Record<string, string>>,
): Promise<FirstParentRunInterface> {
    const project = verifyProject(
        stepOf('Tests', 'Test'),
        stepOf('Format', 'Preflight'),
        stepOf('Toolchain', 'Prepare'),
    );
    const ran = await runCommand(project, {
        arguments: ['verify'],
        directory: root,
        variables: new Map(Object.entries(variables)),
    });
    return describeRun(ran, readRunLog(ran).objects);
}

// The reports a run with FirstParent leaves, with the project's Prepare step before it, since steps run in phase
// order whoever wrote them, and the project's own Preflight after it.
const firstParentPassed = [
    'Started Toolchain',
    'Ended Toolchain Passed',
    'Started FirstParent',
    'Ended FirstParent Passed',
    'Started Format',
    'Ended Format Passed',
    'Started Tests',
    'Ended Tests Passed',
    'End Passed',
];
const firstParentFailed = [
    'Started Toolchain',
    'Ended Toolchain Passed',
    'Started FirstParent',
    'Failure FirstParent',
    'Ended FirstParent Failed',
    'Ended Format Skipped',
    'Ended Tests Skipped',
    'End Failed',
];
const firstParentRefused = [
    'Started Toolchain',
    'Ended Toolchain Passed',
    'Started FirstParent',
    'Ended FirstParent Skipped',
    'Ended Format Skipped',
    'Ended Tests Skipped',
    'End Refused',
];
const withoutFirstParent = [
    'Started Toolchain',
    'Ended Toolchain Passed',
    'Started Format',
    'Ended Format Passed',
    'Started Tests',
    'Ended Tests Passed',
    'End Passed',
];

// A candidate merged onto the base: its first parent is ExampleBaseA.
const merge = commitText('Merge', ExampleBaseA, ExampleBaseB);

Test.group('FirstParent passes on the merge', function() {
    // The candidate STEWARD_CANDIDATE names is read from the checkout's own history.
    Test.case('the candidate named', async function() {
        const root = scratch.directory();
        const candidate = writeLoose(layCheckout(root), 'Commit', merge);
        const ran = await runWithFirstParent(root, {
            STEWARD_EVENT: 'Land',
            STEWARD_BASE: ExampleBaseA,
            STEWARD_CANDIDATE: candidate,
        });
        Assert.equal(ran.objects, firstParentPassed);
    });

    // With no candidate named, the candidate is the checkout's `HEAD`.
    Test.case("the checkout's HEAD", async function() {
        const root = scratch.directory();
        writeLoose(layCheckout(root, objectName('Commit', merge)), 'Commit', merge);
        const ran = await runWithFirstParent(root, { STEWARD_EVENT: 'Land', STEWARD_BASE: ExampleBaseA });
        Assert.equal(ran.objects, firstParentPassed);
    });

    // STEWARD_HISTORY may name a bare repository, whose directory is its git directory.
    Test.case('in a bare history', async function() {
        const root = scratch.directory();
        const candidate = writeLoose(NodePath.join(root, 'history'), 'Commit', merge);
        const ran = await runWithFirstParent(root, {
            STEWARD_EVENT: 'Land',
            STEWARD_BASE: ExampleBaseA,
            STEWARD_CANDIDATE: candidate,
            STEWARD_HISTORY: 'history',
        });
        Assert.equal(ran.objects, firstParentPassed);
    });

    // STEWARD_HISTORY may name a checkout, whose .git is its git directory.
    Test.case('in a checkout as the history', async function() {
        const root = scratch.directory();
        const candidate = writeLoose(NodePath.join(root, 'history', '.git'), 'Commit', merge);
        const ran = await runWithFirstParent(root, {
            STEWARD_EVENT: 'Land',
            STEWARD_BASE: ExampleBaseA,
            STEWARD_CANDIDATE: candidate,
            STEWARD_HISTORY: 'history',
        });
        Assert.equal(ran.objects, firstParentPassed);
    });
});

// A candidate whose first parent isn't the base, even with the base as its second parent, and one with no parent at
// all, fail with one Failure naming the candidate and the base.
Test.table(
    'FirstParent fails a merge onto anything else',
    [
        {
            name: 'when the base is the second parent',
            commit: commitText('Merge', ExampleBaseB, ExampleBaseA),
            words: `has the first parent ${ExampleBaseB}`,
        },
        { name: 'when the candidate has no parent', commit: commitText('The first commit'), words: 'has no parent' },
    ],
    async function(_, row) {
        const root = scratch.directory();
        const candidate = writeLoose(layCheckout(root), 'Commit', row.commit);
        const ran = await runWithFirstParent(root, {
            STEWARD_EVENT: 'Land',
            STEWARD_BASE: ExampleBaseA,
            STEWARD_CANDIDATE: candidate,
        });
        Assert.equal(ran.objects, firstParentFailed);
        Assert.equal(ran.exit, 1);
        Assert.count(ran.failures, 1);
        // The length above holds one Failure, so the message is never the empty fallback.
        const message = ran.failures[0] ?? '';
        Assert.contains(message, row.words);
        Assert.contains(message, candidate);
        Assert.contains(message, ExampleBaseA);
    },
);

// A candidate it can't read is never passed: one the history doesn't hold, one in a checkout with no git directory,
// and none named with no `HEAD` to read.
Test.table(
    'FirstParent refuses what it can not read',
    [
        {
            name: 'a candidate not in the history',
            withGit: true,
            candidate: ExampleBaseB,
            words: 'no loose object and no pack holds it',
        },
        {
            name: 'a checkout with no git directory',
            withGit: false,
            candidate: ExampleBaseB,
            words: 'holds no git directory',
        },
        { name: 'no candidate and no HEAD', withGit: true, candidate: undefined, words: "HEAD can't be read" },
    ],
    async function(_, row) {
        const root = scratch.directory();
        if(row.withGit) {
            layCheckout(root);
        }
        const ran = await runWithFirstParent(root, {
            STEWARD_EVENT: 'Land',
            STEWARD_BASE: ExampleBaseA,
            ...(row.candidate !== undefined ? { STEWARD_CANDIDATE: row.candidate } : {}),
        });
        Assert.equal(ran.objects, firstParentRefused);
        Assert.equal(ran.exit, 2);
        Assert.contains(ran.standardError, row.words);
    },
);

// A Proof judges a merge against the real base as a Land does, so the step holds it the same way: it passes the merge
// onto the base and fails a merge onto anything else.
Test.table(
    'FirstParent holds a Proof as a Land',
    [
        { name: 'passes the merge', commit: merge, exit: 0, objects: firstParentPassed },
        {
            name: 'fails a merge onto anything else',
            commit: commitText('Merge', ExampleBaseB, ExampleBaseA),
            exit: 1,
            objects: firstParentFailed,
        },
    ],
    async function(_, row) {
        const root = scratch.directory();
        const candidate = writeLoose(layCheckout(root), 'Commit', row.commit);
        const ran = await runWithFirstParent(root, {
            STEWARD_EVENT: 'Proof',
            STEWARD_BASE: ExampleBaseA,
            STEWARD_CANDIDATE: candidate,
        });
        Assert.equal(ran.objects, row.objects);
        Assert.equal(ran.exit, row.exit);
    },
);

// One run off Land or Proof, or with no base: the variables a runner hands it.
interface OffLandRowInterface {
    readonly name: string;
    readonly variables: Readonly<Record<string, string>>;
}

// With no base, or on any other event, there is no merge to hold the candidate to, so the step isn't there even
// though the candidate couldn't be read.
Test.table<OffLandRowInterface>(
    'FirstParent runs only on Land or Proof with a base',
    [
        { name: 'not on a Land with no base', variables: { STEWARD_EVENT: 'Land', STEWARD_CANDIDATE: ExampleBaseB } },
        { name: 'not on a Proof with no base', variables: { STEWARD_EVENT: 'Proof', STEWARD_CANDIDATE: ExampleBaseB } },
        {
            name: 'not on a Push',
            variables: { STEWARD_EVENT: 'Push', STEWARD_BASE: ExampleBaseA, STEWARD_CANDIDATE: ExampleBaseB },
        },
        {
            name: 'not on a Fill',
            variables: { STEWARD_EVENT: 'Fill', STEWARD_BASE: ExampleBaseA, STEWARD_CANDIDATE: ExampleBaseB },
        },
        // A Cut judges the base itself and names no candidate, so there is no merge, and no `HEAD` to read.
        { name: 'not on a Cut', variables: { STEWARD_EVENT: 'Cut', STEWARD_BASE: ExampleBaseA } },
        { name: 'not on an Ask', variables: { STEWARD_BASE: ExampleBaseA, STEWARD_CANDIDATE: ExampleBaseB } },
    ],
    async function(_, row) {
        const ran = await runWithFirstParent(scratch.directory(), row.variables);
        Assert.equal(ran.exit, 0);
        Assert.equal(ran.objects, withoutFirstParent);
    },
);

// FirstParent judges where the candidate sits, never the project, so a run where it alone passed judged nothing and is
// refused: every step of the project's own skipped, or none held at all. Each row builds its project in the case, so no
// two cases share one.
Test.table(
    'FirstParent judges nothing of the project',
    [
        {
            name: 'with every step of its own skipped',
            project: function(): ProjectInterface {
                return verifyProject(
                    stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
                        throw context.skip('this machine runs no tests');
                    }),
                );
            },
            words: 'every step was skipped, so the run judged nothing',
        },
        {
            name: 'with no step of its own',
            project: function(): ProjectInterface {
                return verifyProject();
            },
            words: 'the command holds no step, so the run judged nothing',
        },
    ],
    async function(_, row) {
        const root = scratch.directory();
        const candidate = writeLoose(layCheckout(root), 'Commit', merge);
        const ran = await runCommand(row.project(), {
            arguments: ['verify'],
            directory: root,
            variables: new Map([
                ['STEWARD_EVENT', 'Land'],
                ['STEWARD_BASE', ExampleBaseA],
                ['STEWARD_CANDIDATE', candidate],
            ]),
        });
        const described = describeRun(ran, readRunLog(ran).objects);
        Assert.equal(described.exit, 2);
        Assert.equal(described.objects.slice(0, 2), ['Started FirstParent', 'Ended FirstParent Passed']);
        Assert.equal(described.objects.at(-1), 'End Refused');
        Assert.contains(described.standardError, row.words);
    },
);

Test.group('the base and the replay', function() {
    // On Land with STEWARD_BASE set, the steward's own FirstParent step runs first in Preflight, after any Prepare
    // step, and refuses a candidate it can't read from git's own files, never passing it: every later step is Skipped,
    // exit 2. End's reason is the implementation's own words, so the case holds it only to name that candidate.
    Test.case('refuses a land whose candidate cant be read', async function() {
        const directory = scratch.directory();
        layFiles(directory, { 'README.md': 'a checkout with no history\n' });
        const ran = await runCommand(
            verifyProject(stepOf('Tests', 'Test'), stepOf('Format', 'Preflight'), stepOf('Toolchain', 'Prepare')),
            {
                arguments: ['verify'],
                directory,
                variables: new Map([
                    ['STEWARD_EVENT', 'Land'],
                    ['STEWARD_BASE', ExampleBase],
                    ['STEWARD_CANDIDATE', ExampleCandidate],
                ]),
            },
        );
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [
            beginJson('Verify', {
                commit: ExampleCandidate,
                base: ExampleBase,
                builtFrom: ExampleCandidate,
                event: 'Land',
            }),
            startedJson('Toolchain', 'Prepare'),
            endedJson('Toolchain', 'Prepare', 'Passed'),
            startedJson('FirstParent', 'Preflight'),
            endedJson('FirstParent', 'Preflight', 'Skipped'),
            endedJson('Format', 'Preflight', 'Skipped'),
            endedJson('Tests', 'Test', 'Skipped'),
            endJson('Refused'),
        ]);
        Assert.contains(report.reason, `the candidate ${ExampleCandidate} can't be read`);
        Assert.equal(filesUnder(directory), { 'README.md': 'a checkout with no history\n' });
    });

    // FirstParent runs only on Land with a base: on Push with STEWARD_BASE set there is no such step, though the
    // candidate couldn't be read.
    Test.case('runs no first parent off land', async function() {
        const ran = await runCommand(singleTestsProject(), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([
                ['STEWARD_EVENT', 'Push'],
                ['STEWARD_BASE', ExampleBase],
            ]),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { base: ExampleBase, event: 'Push' }),
            ...SingleTestsReport.slice(1),
        ]);
    });

    // FirstParent runs only on Land with a base: on Land with no STEWARD_BASE there is no such step.
    Test.case('runs no first parent without a base', async function() {
        const ran = await runCommand(singleTestsProject(), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([
                ['STEWARD_EVENT', 'Land'],
                ['STEWARD_CANDIDATE', ExampleCandidate],
            ]),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { commit: ExampleCandidate, builtFrom: ExampleCandidate, event: 'Land' }),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            endJson('Passed'),
        ]);
    });
});
