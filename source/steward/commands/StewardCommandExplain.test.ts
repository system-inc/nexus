// Holds explain to contract/Commands.md: the declaration it records right after Begin, with each command's steps in the
// order they run, the inputs it reads, whether its steward must be built from the base, and its install; and a report
// handed to it, said in plain words when it reads and refused when it doesn't.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { ProjectInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import type { InstallInterface } from '@nexus/source/steward/report/StewardReportObjects';
import {
    CutReportLog,
    ExampleBase,
    ExampleCandidate,
    FirstParentDeclared,
    GreenReportLog,
    RedReportFile,
    singleTestsDeclaration,
    singleTestsProject,
    StewardInputs,
} from '@nexus/source/steward/tests/StewardTestCommandExamples';
import { runCommand, stepOf } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import {
    beginJson,
    endJson,
    endReasonApart,
    filesUnder,
    reportJsonOf,
} from '@nexus/source/steward/tests/StewardTestReportJson';
import { layFiles, Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';

const scratch = new Scratch('steward-explain-');

Test.afterAll(function() {
    scratch.remove();
});

// Declares a toolchain, an input, a metric and an event, and holds verify and measure with their steps written out of
// phase order.
function explainedProject(): ProjectInterface {
    return {
        name: 'example',
        toolchains: new Map([['go', '1.27.4']]),
        inputs: ['EXAMPLE_ROOT'],
        metrics: [{ name: 'warm root', unit: 's', better: 'Lower' }],
        events: [
            {
                name: 'BlockBuilt',
                fields: [
                    { name: 'block', type: 'String' },
                    { name: 'units', type: 'Number' },
                    { name: 'vouched', type: 'Boolean' },
                ],
            },
        ],
        verify: {
            steps: [
                stepOf('Tests', 'Test'),
                stepOf('Compile', 'Build'),
                stepOf('Speed', 'Measure'),
                stepOf('Format', 'Preflight'),
            ],
        },
        measure: { steps: [stepOf('Speed', 'Measure'), stepOf('Quiet', 'Preflight')] },
    };
}

const exampleInstall: InstallInterface = {
    paths: ['.gitmodules', 'pnpm-lock.yaml'],
    modules: [
        { system: 'Git', name: 'libraries/structure', version: ExampleBase },
        { system: 'Npm', name: '@types/node', version: '22.10.1' },
        { system: 'Npm', name: 'typescript', version: '5.7.2' },
    ],
};

// exampleInstall as a Declaration holds it.
const exampleInstallJson = {
    paths: ['.gitmodules', 'pnpm-lock.yaml'],
    modules: [
        { system: 'Git', name: 'libraries/structure', version: ExampleBase },
        { system: 'Npm', name: '@types/node', version: '22.10.1' },
        { system: 'Npm', name: 'typescript', version: '5.7.2' },
    ],
};

Test.group('explain', function() {
    // explain with no argument records one Declaration right after Begin: each command held with its steps in the order
    // they run, the steward's own FirstParent first in Preflight, the toolchains, every input read, the metrics and the
    // events.
    Test.case('explains the declaration', async function() {
        const ran = await runCommand(explainedProject(), { arguments: ['explain'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Explain'),
            {
                type: 'Declaration',
                commands: {
                    Verify: {
                        steps: [
                            FirstParentDeclared,
                            { name: 'Format', phase: 'Preflight' },
                            { name: 'Compile', phase: 'Build' },
                            { name: 'Tests', phase: 'Test' },
                            { name: 'Speed', phase: 'Measure' },
                        ],
                    },
                    Measure: {
                        steps: [
                            FirstParentDeclared,
                            { name: 'Quiet', phase: 'Preflight' },
                            { name: 'Speed', phase: 'Measure' },
                        ],
                    },
                },
                toolchains: { go: '1.27.4' },
                inputs: [...StewardInputs, 'EXAMPLE_ROOT'],
                metrics: [{ name: 'warm root', unit: 's', better: 'Lower' }],
                events: { BlockBuilt: { block: 'String', units: 'Number', vouched: 'Boolean' } },
            },
            endJson('Passed'),
        ]);
    });

    // explain's Declaration gives each step the description the project wrote for it, and leaves it out of a step given
    // none.
    Test.case('explains step descriptions', async function() {
        const project: ProjectInterface = {
            name: 'example',
            verify: {
                steps: [
                    { ...stepOf('Tests', 'Test'), description: 'runs every test with the race detector' },
                    stepOf('Format', 'Preflight'),
                ],
            },
        };
        const ran = await runCommand(project, { arguments: ['explain'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Explain'),
            singleTestsDeclaration({
                commands: {
                    Verify: {
                        steps: [
                            FirstParentDeclared,
                            { name: 'Format', phase: 'Preflight' },
                            { name: 'Tests', phase: 'Test', description: 'runs every test with the race detector' },
                        ],
                    },
                },
            }),
            endJson('Passed'),
        ]);
    });

    // explain reads a report that reads whole, from a file of a failed run or framed on a log among a runner's other
    // lines, and exits 0, since the report read; it leaves the report as it found it.
    Test.table(
        'explains a report',
        [
            { name: 'in a file', path: 'run.jsonl', files: RedReportFile },
            { name: 'in a log', path: 'run.log', files: GreenReportLog },
        ],
        async function(_, row) {
            const directory = scratch.directory();
            layFiles(directory, row.files);
            const ran = await runCommand(singleTestsProject(), { arguments: ['explain', row.path], directory });
            Assert.equal(ran.exit, 0);
            Assert.equal(reportJsonOf(ran), [beginJson('Explain'), singleTestsDeclaration(), endJson('Passed')]);
            Assert.equal(filesUnder(directory), row.files);
        },
    );

    // explain handed a log cut off before its end line says why it is no report, and is refused, exit 2.
    Test.case('refuses a broken report', async function() {
        const directory = scratch.directory();
        layFiles(directory, CutReportLog);
        const ran = await runCommand(singleTestsProject(), { arguments: ['explain', 'cut.log'], directory });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Explain'), singleTestsDeclaration(), endJson('Refused')]);
        Assert.matches(report.reason, /didn't read as a report/u);
        Assert.equal(filesUnder(directory), CutReportLog);
    });
});

Test.group("explain's builtFrom and install", function() {
    // explain's Declaration says the project's steward must be built from the base, and holds the install it derives, after
    // the events; built from the base, its Begin names the base as the build.
    Test.case('explains built from and the install', async function() {
        const ran = await runCommand(
            { ...singleTestsProject(), builtFrom: 'Base', install: exampleInstall },
            {
                arguments: ['explain'],
                directory: scratch.directory(),
                variables: new Map([
                    ['STEWARD_BUILT_FROM', 'Base'],
                    ['STEWARD_BASE', ExampleBase],
                ]),
            },
        );
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Explain', { base: ExampleBase, builtFrom: ExampleBase }),
            singleTestsDeclaration({ builtFrom: 'Base', install: exampleInstallJson }),
            endJson('Passed'),
        ]);
    });

    // A project that needs no particular build holds its install in explain's Declaration from either build, with no
    // builtFrom.
    Test.case('explains the install of a candidate build', async function() {
        const ran = await runCommand(
            { ...singleTestsProject(), install: exampleInstall },
            {
                arguments: ['explain'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_CANDIDATE', ExampleCandidate]]),
            },
        );
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Explain', { commit: ExampleCandidate, builtFrom: ExampleCandidate }),
            singleTestsDeclaration({ install: exampleInstallJson }),
            endJson('Passed'),
        ]);
    });

    // explain judges nothing and is how a runner learns a project needs a base build, so a project whose steward must
    // be built from the base is explained with no STEWARD_BUILT_FROM, its Declaration saying builtFrom Base and holding
    // its install, exit 0.
    Test.case('explains a project that needs the base without a build', async function() {
        const ran = await runCommand(
            { ...singleTestsProject(), builtFrom: 'Base', install: exampleInstall },
            { arguments: ['explain'], directory: scratch.directory() },
        );
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Explain'),
            singleTestsDeclaration({ builtFrom: 'Base', install: exampleInstallJson }),
            endJson('Passed'),
        ]);
    });
});
