// The projects, commits and reports the command tests share: a project that runs one step, one with flags of its own,
// one that measures, releases, lands or generates, the commits a runner hands, and the reports explain is handed.

// Dependencies - Nexus
import { bytesToBase64, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { FirstParentDescription } from '@nexus/source/steward/commands/StewardCommandFirstParent';
import { StewardCommandNotNow } from '@nexus/source/steward/commands/StewardCommandNotNow';
import type { ProjectInterface, StepInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import { stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import {
    FileForm,
    greenVerifyReport,
    LogForm,
    redReleaseReport,
    writeReport,
} from '@nexus/source/steward/tests/StewardTestReportExamples';
import type { ReportJsonType } from '@nexus/source/steward/tests/StewardTestReportJson';
import { beginJson, endedJson, endJson, startedJson } from '@nexus/source/steward/tests/StewardTestReportJson';
import type { StrictJsonValueType } from '@nexus/source/structured-text/json/StrictJson';

// What a step does when it runs, as a test writes it.
export type StepRunType = StepInterface['run'];

// A tree a landing names, a commit a runner hands as its candidate, and one it hands as the base the candidate was
// merged onto.
export const ExampleLandingTree = '89abcdef0123456789abcdef0123456789abcdef';
export const ExampleCandidate = '0123456789abcdef0123456789abcdef01234567';
export const ExampleBase = 'fedcba9876543210fedcba9876543210fedcba98';

export function base64Of(text: string): string {
    return bytesToBase64(utf8ToBytes(text));
}

// The runner's variables in the order contract/Commands.md's Inputs table lists them: the order a declaration names
// them in before the project's own.
export const StewardInputs: readonly string[] = [
    'STEWARD_EVENT',
    'STEWARD_CANDIDATE',
    'STEWARD_BASE',
    'STEWARD_HISTORY',
    'STEWARD_TASK',
    'STEWARD_BASELINE',
    'STEWARD_CACHE',
    'STEWARD_ARTIFACTS',
    'STEWARD_REPLAY',
    'STEWARD_BUILT_FROM',
];

// The steward's own FirstParent step as a declaration names it, first in Preflight of every command that runs steps.
export const FirstParentDeclared: ReportJsonType = {
    name: 'FirstParent',
    phase: 'Preflight',
    description: FirstParentDescription,
};

// Holds verify with one step that passes: what a test of the command line runs.
export function singleTestsProject(): ProjectInterface {
    return verifyProject(stepOf('Tests', 'Test'));
}

// The report singleTestsProject's verify writes when it passes.
export const SingleTestsReport: readonly ReportJsonType[] = [
    beginJson('Verify'),
    startedJson('Tests', 'Test'),
    endedJson('Tests', 'Test', 'Passed'),
    endJson('Passed'),
];

// The Declaration explain writes for singleTestsProject, with fields after its own.
export function singleTestsDeclaration(fields: Readonly<Record<string, StrictJsonValueType>> = {}): ReportJsonType {
    return {
        type: 'Declaration',
        commands: { Verify: { steps: [FirstParentDeclared, { name: 'Tests', phase: 'Test' }] } },
        toolchains: {},
        inputs: [...StewardInputs],
        metrics: [],
        events: {},
        ...fields,
    };
}

// Holds verify with flags of its own: a switch and one that takes a value.
export function flaggedProject(): ProjectInterface {
    return {
        name: 'example',
        verify: {
            steps: [stepOf('Tests', 'Test')],
            flags: [
                { name: 'quick', takesValue: false, help: 'the quick tier' },
                { name: 'shard', takesValue: true, help: 'which shard to run' },
            ],
        },
    };
}

// Declares a metric and an event, and holds measure with a quiet check and a measurement, Speed, that does what
// measure says.
export function measuredProject(measure?: StepRunType): ProjectInterface {
    return {
        name: 'example',
        metrics: [
            { name: 'warm root', unit: 's', better: 'Lower' },
            { name: 'cold root', unit: 's', better: 'Lower' },
        ],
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
        measure: { steps: [stepOf('Speed', 'Measure', measure), stepOf('Quiet', 'Preflight')] },
    };
}

// Holds measure on a machine that isn't quiet: its quiet check says not now.
export function quietlessProject(): ProjectInterface {
    return {
        name: 'example',
        measure: {
            steps: [
                stepOf('Speed', 'Measure'),
                stepOf('Quiet', 'Preflight', async function() {
                    throw new StewardCommandNotNow("the machine isn't quiet");
                }),
            ],
        },
    };
}

const releasedArtifactBytes = 18874368;
const releasedArtifactHash = '0000000000000000000000000000000000000000000000000000000000000001';

// The artifact a release packages, and where it publishes it.
export const ReleasedArtifact: ReportJsonType = {
    type: 'Artifact',
    step: 'Package',
    name: 'example-darwin-arm64.tar.gz',
    bytes: releasedArtifactBytes,
    sha256: releasedArtifactHash,
};
export const PublishedArtifact: ReportJsonType = {
    type: 'Artifact',
    step: 'Publish',
    name: 'example-darwin-arm64.tar.gz',
    bytes: releasedArtifactBytes,
    sha256: releasedArtifactHash,
    where: 'https://example.com/releases/1.2.0/example-darwin-arm64.tar.gz',
};

// Holds release: the project's own check that the commit is the one the version names, then building, packaging and
// publishing an artifact. versionCheck is what that check does, passing when absent.
export function releasingProject(versionCheck?: StepRunType): ProjectInterface {
    return {
        name: 'example',
        release: {
            steps: [
                stepOf('Publish', 'Publish', async function(context) {
                    context.artifact({
                        name: 'example-darwin-arm64.tar.gz',
                        bytes: releasedArtifactBytes,
                        sha256: releasedArtifactHash,
                        where: 'https://example.com/releases/1.2.0/example-darwin-arm64.tar.gz',
                    });
                    return undefined;
                }),
                stepOf('Package', 'Package', async function(context) {
                    context.artifact({
                        name: 'example-darwin-arm64.tar.gz',
                        bytes: releasedArtifactBytes,
                        sha256: releasedArtifactHash,
                    });
                    return undefined;
                }),
                stepOf('Compile', 'Build'),
                stepOf('Version', 'Preflight', versionCheck),
            ],
        },
    };
}

// Holds verify: a step that asks to land a tree, then tests that do what tests says, passing when absent.
export function landingProject(tests?: StepRunType): ProjectInterface {
    return verifyProject(
        stepOf('Stamp', 'Build', async function(context) {
            context.landing(ExampleLandingTree, 'Stamp the version');
            return undefined;
        }),
        stepOf('Tests', 'Test', tests),
    );
}

// Holds generate: two steps writing three generated files.
export function generatingProject(): ProjectInterface {
    return {
        name: 'example',
        generate: {
            steps: [
                stepOf('Tables', 'Build', async function(context) {
                    context.generated('steady.txt', 'steady\n');
                    context.generated('generated/table.txt', 'new table\n');
                    return undefined;
                }),
                stepOf('Index', 'Build', async function(context) {
                    context.generated('index.txt', 'new index\n');
                    return undefined;
                }),
            ],
        },
    };
}

// Holds generate: one step writing a generated file and removing one no generator makes any more.
export function pruningProject(): ProjectInterface {
    return {
        name: 'example',
        generate: {
            steps: [
                stepOf('Tables', 'Build', async function(context) {
                    context.generated('steady.txt', 'steady\n');
                    context.removeGenerated('retired/table.txt');
                    return undefined;
                }),
            ],
        },
    };
}

// The tree generatingProject leaves, and one it changes two files of.
export const GeneratedTree: Readonly<Record<string, string>> = {
    'steady.txt': 'steady\n',
    'generated/table.txt': 'new table\n',
    'index.txt': 'new index\n',
};
export const StaleTree: Readonly<Record<string, string>> = {
    'steady.txt': 'steady\n',
    'generated/table.txt': 'old table\n',
    'index.txt': 'old index\n',
};

const decoder = new TextDecoder();

// A green verify's report framed on a log, ending with its end line.
const greenLog = decoder.decode(writeReport(LogForm, greenVerifyReport()));

// The reports explain is handed: a failed run's file, a green run's log among a runner's lines, and a log cut off
// before its end line.
export const RedReportFile: Readonly<Record<string, string>> = {
    'run.jsonl': decoder.decode(writeReport(FileForm, redReleaseReport())),
};
export const GreenReportLog: Readonly<Record<string, string>> = { 'run.log': `runner: starting\n${greenLog}` };
export const CutReportLog: Readonly<Record<string, string>> = {
    'cut.log': greenLog
        .split('\n')
        .filter((line) => !line.startsWith('steward-report-end:'))
        .join('\n'),
};

// Holds verify with a step in each of four phases, written out of phase order: what a run of named steps picks from.
export function partedProject(): ProjectInterface {
    return verifyProject(
        stepOf('Tests', 'Test'),
        stepOf('Lint', 'Check'),
        stepOf('Compile', 'Build'),
        stepOf('Format', 'Preflight'),
    );
}
