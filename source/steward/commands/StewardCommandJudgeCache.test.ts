// Holds the run to contract/Commands.md's entry: a steward built from the base refuses before any step, exit 2, naming
// the variable, when its own process may have been built from a cache a step's code can write, node's compile cache or
// tsx loaded with its cache on, in each way node is told to load tsx; tsx with TSX_DISABLE_CACHE=1 runs, as does a
// node argument that only looks like tsx, and a steward built from the candidate runs in every case.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { ExampleBase } from '@nexus/source/steward/tests/StewardTestCommandExamples';
import { runCommand, stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { beginJson, endJson, endReasonApart, reportJsonOf } from '@nexus/source/steward/tests/StewardTestReportJson';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';

const scratch = new Scratch('steward-judge-cache-');

Test.afterAll(function() {
    scratch.remove();
});

// The arguments tsx's own binary hands node, as `tsx steward.ts` starts it: its preflight required by path and its
// loader imported by file URL, both in its installed directory.
const tsxBinaryArguments: readonly string[] = [
    '--require',
    '/project/node_modules/.pnpm/tsx@4.23.15/node_modules/tsx/dist/preflight.cjs',
    '--import',
    'file:///project/node_modules/.pnpm/tsx@4.23.15/node_modules/tsx/dist/loader.mjs',
];

// How one run's own process was started: node's execution arguments and the process's variables beside the runner's.
interface StartedInterface {
    readonly name: string;
    readonly executionArguments: readonly string[];
    readonly variables: readonly (readonly [string, string])[];
}

// A run of a project with one step, built from the build given, started as started says.
function runStarted(started: StartedInterface, builtFrom: 'Base' | 'Candidate'): ReturnType<typeof runCommand> {
    return runCommand(verifyProject(stepOf('Tests', 'Test')), {
        arguments: ['verify'],
        directory: scratch.directory(),
        executionArguments: started.executionArguments,
        variables: new Map([['STEWARD_BUILT_FROM', builtFrom], ['STEWARD_BASE', ExampleBase], ...started.variables]),
    });
}

interface CachedRowInterface extends StartedInterface {
    // The variable the refusal names.
    readonly names: string;
}

const cachedRows: readonly CachedRowInterface[] = [
    {
        name: 'tsx imported by name',
        executionArguments: ['--import', 'tsx'],
        variables: [],
        names: 'TSX_DISABLE_CACHE',
    },
    {
        name: 'tsx imported by name in one argument',
        executionArguments: ['--import=tsx'],
        variables: [],
        names: 'TSX_DISABLE_CACHE',
    },
    {
        name: "tsx's esm entry imported",
        executionArguments: ['--import', 'tsx/esm'],
        variables: [],
        names: 'TSX_DISABLE_CACHE',
    },
    {
        name: "tsx's cjs entry required",
        executionArguments: ['--require', 'tsx/cjs'],
        variables: [],
        names: 'TSX_DISABLE_CACHE',
    },
    {
        name: "tsx's own binary",
        executionArguments: tsxBinaryArguments,
        variables: [],
        names: 'TSX_DISABLE_CACHE',
    },
    {
        name: 'tsx with its cache variable set to something other than 1',
        executionArguments: ['--import', 'tsx'],
        variables: [['TSX_DISABLE_CACHE', '0']],
        names: 'TSX_DISABLE_CACHE',
    },
    {
        name: 'tsx imported through NODE_OPTIONS',
        executionArguments: [],
        variables: [['NODE_OPTIONS', '--max-old-space-size=4096 --import tsx']],
        names: 'NODE_OPTIONS',
    },
    {
        name: 'tsx imported through NODE_OPTIONS by a quoted path',
        executionArguments: [],
        variables: [['NODE_OPTIONS', '--import "file:///a project/node_modules/tsx/dist/loader.mjs"']],
        names: 'NODE_OPTIONS',
    },
    {
        name: "node's compile cache",
        executionArguments: [],
        variables: [['NODE_COMPILE_CACHE', '/project/.cache/node']],
        names: 'NODE_COMPILE_CACHE',
    },
    {
        name: "node's compile cache beside tsx with its cache off",
        executionArguments: ['--import', 'tsx'],
        variables: [
            ['NODE_COMPILE_CACHE', '/project/.cache/node'],
            ['TSX_DISABLE_CACHE', '1'],
        ],
        names: 'NODE_COMPILE_CACHE',
    },
];

// Built from the base, each refuses before any step, its report Begin and End alone, its reason naming the variable;
// built from the candidate, a person's run, each runs.
Test.table('a judge started from a cache a step can write', cachedRows, async function(_, row) {
    const fromBase = await runStarted(row, 'Base');
    Assert.equal(fromBase.exit, 2, fromBase.standardError);
    const report = endReasonApart(reportJsonOf(fromBase));
    Assert.equal(report.objects, [
        beginJson('Verify', { base: ExampleBase, builtFrom: ExampleBase }),
        endJson('Refused'),
    ]);
    Assert.contains(report.reason, row.names, report.reason);
    Assert.contains(fromBase.standardError, row.names, fromBase.standardError);

    const fromCandidate = await runStarted(row, 'Candidate');
    Assert.equal(fromCandidate.exit, 0, fromCandidate.standardError);
});

const coldRows: readonly StartedInterface[] = [
    {
        name: 'tsx imported with its cache off',
        executionArguments: ['--import', 'tsx'],
        variables: [['TSX_DISABLE_CACHE', '1']],
    },
    {
        name: "tsx's own binary with its cache off",
        executionArguments: tsxBinaryArguments,
        variables: [['TSX_DISABLE_CACHE', '1']],
    },
    {
        name: 'tsx imported through NODE_OPTIONS with its cache off',
        executionArguments: [],
        variables: [
            ['NODE_OPTIONS', '--import tsx'],
            ['TSX_DISABLE_CACHE', '1'],
        ],
    },
    {
        name: 'node started with no loader',
        executionArguments: [],
        variables: [['NODE_OPTIONS', '--max-old-space-size=4096']],
    },
    {
        name: 'modules and words that only look like tsx',
        executionArguments: [
            '--import',
            'tsx-like',
            '--require=/project/node_modules/my-tsx/index.js',
            '--title=tsx',
            '--import',
            '/project/tsx.mjs',
        ],
        variables: [['NODE_OPTIONS', '--require ./tsx --conditions=tsx']],
    },
];

// Built from the base, a judge started cold runs.
Test.table('a judge started cold', coldRows, async function(_, row) {
    const ran = await runStarted(row, 'Base');
    Assert.equal(ran.exit, 0, ran.standardError);
});
