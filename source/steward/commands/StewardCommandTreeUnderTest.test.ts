/*
 * Holds the tree under test to contract/Commands.md (Where a candidate is copied): built from the base with a
 * candidate, a tool marked underTest runs the candidate's code in the run's work tree, so a candidate whose change
 * breaks its test goes red and its fix goes green, and its dependencies are the ones its own lockfile names. The work
 * tree is made once and installed once, however many asks and however many at once, keeps its files read-only while a
 * step adds what it makes, and its path is said nowhere. Built from the candidate, or with no candidate, the tree under
 * test is the checkout, and nothing is copied or installed. A tree that can't be copied refuses the run, an install the
 * box can't do holds it, and an install that failed fails every ask the same way. The work tree is a git checkout of the
 * candidate, its objects borrowed from the history with nothing written there, and a box without git holds the run.
 * The candidate's read-only copy holds no git and is said nowhere either.
 */

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { EnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import { StewardCommandNotNow } from '@nexus/source/steward/commands/StewardCommandNotNow';
import type { ProjectInterface, StepInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import { StewardCommandStepFailed } from '@nexus/source/steward/commands/StewardCommandStepFailed';
import type { ToolCommandInterface, ToolRunnerInterface } from '@nexus/source/steward/commands/StewardCommandTools';
import { runToolCommand } from '@nexus/source/steward/commands/StewardCommandTools';
import type { RanInterface } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import {
    bytesOf,
    fakeToolRunner,
    readRunLog,
    reportOf,
    runCommand,
    stepOf,
} from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { layFiles, Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import { makeCopiedTreeWritable } from '@nexus/source/version-control/GitObjects';
import type { TreeEntryFixtureInterface } from '@nexus/source/version-control/tests/GitFixtures';
import { commitTextOfTree, layCheckout, treeText, writeLoose } from '@nexus/source/version-control/tests/GitFixtures';

const scratch = new Scratch('steward-under-test-');

Test.afterAll(function() {
    // A tree a failed case left behind may hold read-only directories, given their write permission back first.
    makeCopiedTreeWritable(scratch.root);
    scratch.remove();
});

// A tree's files, each path relative to its root with forward slashes, to its text.
type FilesType = Readonly<Record<string, string>>;

// The tiny project every real run here judges: a module that adds, and a node:test file holding it to 2 + 3.
const passingFiles: FilesType = {
    'lib.mjs': 'export function add(first, second) {\n    return first + second;\n}\n',
    'test.mjs': [
        "import { test } from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import { add } from './lib.mjs';",
        "test('adds', function() { assert.equal(add(2, 3), 5); });",
        '',
    ].join('\n'),
};

// Lays files as git trees in gitDirectory's store, a tree for each directory, and answers the root tree's name.
function writeTree(gitDirectory: string, files: FilesType): string {
    const blobs = new Map<string, string>();
    const directories = new Map<string, Record<string, string>>();
    for(const [path, text] of Object.entries(files)) {
        const slash = path.indexOf('/');
        if(slash < 0) {
            blobs.set(path, text);
            continue;
        }
        const below = directories.get(path.slice(0, slash)) ?? {};
        below[path.slice(slash + 1)] = text;
        directories.set(path.slice(0, slash), below);
    }
    const entries: TreeEntryFixtureInterface[] = [];
    for(const [name, text] of blobs) {
        entries.push({ mode: '100644', name, object: writeLoose(gitDirectory, 'Blob', utf8ToBytes(text)) });
    }
    for(const [name, below] of directories) {
        entries.push({ mode: '40000', name, object: writeTree(gitDirectory, below) });
    }
    entries.sort((first, second) => (first.name < second.name ? -1 : first.name > second.name ? 1 : 0));
    return writeLoose(gitDirectory, 'Tree', treeText(entries));
}

// Lays a commit of files in gitDirectory's store, with parents, and answers its name.
function writeCommit(gitDirectory: string, files: FilesType, message: string, ...parents: string[]): string {
    return writeLoose(gitDirectory, 'Commit', commitTextOfTree(writeTree(gitDirectory, files), message, ...parents));
}

// A checkout holding the base's tree, as one built from the base does, with the base and the candidate in its history.
interface HistoryInterface {
    readonly root: string;
    readonly base: string;
    readonly candidate: string;
}

function layHistory(baseFiles: FilesType, candidateFiles: FilesType): HistoryInterface {
    const root = scratch.directory();
    const gitDirectory = layCheckout(root);
    layFiles(root, baseFiles);
    const base = writeCommit(gitDirectory, baseFiles, 'The base');
    const candidate = writeCommit(gitDirectory, candidateFiles, 'The candidate', base);
    return { root, base, candidate };
}

// The variables of a steward built from the base, judging candidate, with git kept from the machine's own
// configuration.
function builtFromBase(history: HistoryInterface): ReadonlyMap<string, string> {
    return new Map([
        ['STEWARD_BASE', history.base],
        ['STEWARD_CANDIDATE', history.candidate],
        ['STEWARD_BUILT_FROM', 'Base'],
        ['GIT_CONFIG_NOSYSTEM', '1'],
        ['GIT_CONFIG_GLOBAL', '/dev/null'],
    ]);
}

// Runs node and git for real, the programs a test here starts: node as the one running the test, git from the path.
const programRunner: ToolRunnerInterface = {
    find: function(name: string): string | undefined {
        if(name === 'node') {
            return Process.runtimePath();
        }
        return name === 'git' ? Program.findOnPath('git', EnvironmentVariables.get('PATH')) : undefined;
    },
    run: runToolCommand,
};

// Runs node for real and finds no git, as a box without it.
const nodeOnlyRunner: ToolRunnerInterface = {
    find: function(name: string): string | undefined {
        return name === 'node' ? Process.runtimePath() : undefined;
    },
    run: runToolCommand,
};

// A step that runs the tree's tests with node:test as the thing under test, and fails with what they said.
const testsStep: StepInterface = stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
    const result = await context.runTool({ name: 'node', arguments: ['--test', 'test.mjs'], underTest: true });
    if(result.failed()) {
        const lines = result.lines();
        throw context.fail({ message: "the candidate's tests failed", ...(lines !== undefined ? { lines } : {}) });
    }
    return undefined;
});

// A fake tool that exits 0 at once, saying nothing.
const exitsAtOnce: ToolRunnerInterface['run'] = function() {
    return Promise.resolve({ code: 0 });
};

// The names a directory holds, none when it can't be read.
function namesIn(directory: string): string[] {
    const listed = Directory.list(directory);
    return listed.outcome === 'Success' ? listed.entries.map((entry) => entry.name) : [];
}

Test.group("a candidate's code, judged by a steward built from the base", function() {
    // The base's tree passes, so a red verify is the candidate's: its change breaks the test, and its fix mends it.
    Test.table(
        'runs in the work tree',
        [
            {
                name: 'a change that breaks the test goes red',
                library: 'export function add(first, second) {\n    return first - second;\n}\n',
                exit: 1,
            },
            {
                name: 'its fix goes green',
                library: 'export function add(first, second) {\n    return second + first;\n}\n',
                exit: 0,
            },
        ],
        async function(testContext, row) {
            const history = layHistory(passingFiles, { ...passingFiles, 'lib.mjs': row.library });
            const ran = await runCommand(
                { name: 'example', verify: { steps: [testsStep] } },
                {
                    arguments: ['verify'],
                    directory: history.root,
                    variables: builtFromBase(history),
                    tools: programRunner,
                    temporaryDirectory: scratch.directory(),
                },
            );
            Assert.equal(ran.exit, row.exit, ran.standardError);
            Assert.equal(
                namesIn(history.root).sort(),
                ['.git', 'lib.mjs', 'test.mjs'],
                'something was written into the checkout',
            );
        },
    );

    // The candidate's lockfile names another version of its one dependency than the base's does, and its test holds it
    // to that version, so a run that installed the base's, or ran in the checkout, goes red.
    Test.case("runs with the dependencies the candidate's lockfile names", async function() {
        const vendored: FilesType = {
            'vendor/dependency-1/index.mjs': "export const version = '1';\n",
            'vendor/dependency-2/index.mjs': "export const version = '2';\n",
        };
        const testOf = function(version: string): string {
            return [
                "import { test } from 'node:test';",
                "import assert from 'node:assert/strict';",
                "import { version } from 'dependency';",
                `test('the dependency', function() { assert.equal(version, '${version}'); });`,
                '',
            ].join('\n');
        };
        const history = layHistory(
            { ...vendored, 'lock.txt': 'dependency-1\n', 'test.mjs': testOf('1') },
            { ...vendored, 'lock.txt': 'dependency-2\n', 'test.mjs': testOf('2') },
        );
        const installed: string[] = [];
        const project: ProjectInterface = {
            name: 'example',
            verify: { steps: [testsStep] },
            // Installs the one dependency the tree's lockfile names, from the tree's own vendor directory.
            installUnderTest: function(context: StewardCommandContext, tree: string) {
                const locked = File.readText(Path.join(tree, 'lock.txt'));
                Assert.succeeded(locked);
                const named = locked.text.trim();
                installed.push(named);
                const source = File.readText(Path.join(tree, 'vendor', named, 'index.mjs'));
                Assert.succeeded(source);
                const dependency = Path.join(tree, 'node_modules', 'dependency');
                Assert.succeeded(
                    File.write(
                        Path.join(dependency, 'package.json'),
                        '{ "name": "dependency", "type": "module", "exports": "./index.mjs" }\n',
                        { createDirectories: true },
                    ),
                );
                Assert.succeeded(File.write(Path.join(dependency, 'index.mjs'), source.text));
                return Promise.resolve(undefined);
            },
        };
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: history.root,
            variables: builtFromBase(history),
            tools: programRunner,
            temporaryDirectory: scratch.directory(),
        });
        Assert.equal(ran.exit, 0, ran.standardError);
        Assert.equal(installed, ['dependency-2']);
        Assert.equal(namesIn(history.root).includes('node_modules'), false, 'the install wrote into the checkout');
    });
});

Test.group('the work tree', function() {
    // Three steps ask, the first twice at once, while the install is still under way: one tree, one install.
    Test.case('is made and installed once, and shared by every ask', async function(testContext) {
        const history = layHistory({ 'README.md': 'base\n' }, { 'README.md': 'candidate\n' });
        const temporary = scratch.directory();
        const trees: string[] = [];
        const fakeRun = testContext.fake(exitsAtOnce);
        let installs = 0;
        const project: ProjectInterface = {
            name: 'example',
            verify: {
                steps: [
                    // Each step is of the Test phase, so they run in the order given and the first ask is First's.
                    stepOf('First', 'Test', async function(context: StewardCommandContext) {
                        const [tree] = await Promise.all([
                            context.treeUnderTest(),
                            context.runTool({ name: 'node', underTest: true }),
                        ]);
                        trees.push(tree);
                        return undefined;
                    }),
                    stepOf('Second', 'Test', async function(context: StewardCommandContext) {
                        trees.push(await context.treeUnderTest());
                        return undefined;
                    }),
                    stepOf('Third', 'Test', async function(context: StewardCommandContext) {
                        await context.runTool({ name: 'node', directory: 'packages', underTest: true });
                        return undefined;
                    }),
                ],
            },
            installUnderTest: async function(context: StewardCommandContext, tree: string) {
                installs++;
                trees.push(tree, await context.treeUnderTest());
                // The install is still under way when the first step's second ask comes.
                await delay(10);
                return undefined;
            },
        };
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: history.root,
            variables: builtFromBase(history),
            tools: fakeToolRunner(fakeRun),
            temporaryDirectory: temporary,
        });
        Assert.equal(ran.exit, 0, ran.standardError);
        Assert.equal(installs, 1);
        const tree = trees[0] ?? '';
        Assert.startsWith(tree, temporary, "the work tree isn't in the run's scratch");
        Assert.equal(trees, [tree, tree, tree, tree]);
        Assert.equal(
            fakeRun.calls.map((call: readonly [AbortSignal, ToolCommandInterface]) => [
                call[1].path,
                call[1].directory,
            ]),
            [
                ['/fake/bin/git', tree],
                ['/fake/bin/node', tree],
                ['/fake/bin/node', Path.join(tree, 'packages')],
            ],
        );
        Assert.equal(namesIn(temporary), [], "the run's scratch wasn't removed as it ended");
    });

    // Every file copied stays read-only, so a step can't change by writing what a later step judges, while a step adds
    // what it makes beside them.
    Test.case('keeps its files read-only and takes what a step makes', async function() {
        const history = layHistory({ 'README.md': 'base\n' }, { 'README.md': 'candidate\n', 'source/a.mjs': '' });
        const said: string[] = [];
        const ran = await runCommand(
            {
                name: 'example',
                verify: {
                    steps: [
                        stepOf('Writer', 'Build', async function(context: StewardCommandContext) {
                            const tree = await context.treeUnderTest();
                            for(const path of ['README.md', 'source/a.mjs', 'made.txt', 'source/.cache/made.txt']) {
                                const written = File.write(Path.join(tree, ...path.split('/')), 'made\n', {
                                    createDirectories: true,
                                });
                                said.push(`${path} ${written.outcome}`);
                            }
                            return undefined;
                        }),
                    ],
                },
            },
            {
                arguments: ['verify'],
                directory: history.root,
                variables: builtFromBase(history),
                tools: fakeToolRunner(exitsAtOnce),
                temporaryDirectory: scratch.directory(),
            },
        );
        Assert.equal(ran.exit, 0, ran.standardError);
        Assert.equal(said, [
            'README.md Failure',
            'source/a.mjs Failure',
            'made.txt Success',
            'source/.cache/made.txt Success',
        ]);
    });

    // A tool says the work tree's path, and so does the step's own Failure: the report and standard error hold neither.
    Test.case('is named nowhere the run writes or says', async function(testContext) {
        const history = layHistory({ 'README.md': 'base\n' }, { 'README.md': 'candidate\n' });
        let spelled: readonly string[] = [];
        const fakeRun = testContext.fake(function(_: AbortSignal, command: ToolCommandInterface) {
            if(command.path === '/fake/bin/git') {
                return Promise.resolve({ code: 0 });
            }
            command.standardError.write(bytesOf(`${Path.join(command.directory, 'test.mjs')}:1 failed\n`));
            return Promise.resolve({ code: 1 });
        });
        const ran = await runCommand(
            {
                name: 'example',
                verify: {
                    steps: [
                        stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
                            const tree = await context.treeUnderTest();
                            const real = File.realPath(tree);
                            spelled = [tree, real.outcome === 'Success' ? real.realPath : tree];
                            const lines = (await context.runTool({ name: 'node', underTest: true })).lines();
                            throw context.fail({
                                message: `the tests in ${Path.join(tree, 'test.mjs')} failed`,
                                ...(lines !== undefined ? { lines } : {}),
                            });
                        }),
                    ],
                },
            },
            {
                arguments: ['verify'],
                directory: history.root,
                variables: builtFromBase(history),
                tools: fakeToolRunner(fakeRun),
                temporaryDirectory: scratch.directory(),
            },
        );
        Assert.equal(ran.exit, 1, ran.standardError);
        // The report is framed in base64 on a log, so it is read back as the JSON of each object.
        const report = readRunLog(ran)
            .objects.map((read) => encodeJson(read.object))
            .join('\n');
        Assert.count(spelled, 2);
        for(const path of spelled) {
            Assert.true(!report.includes(path), `the report names the work tree:\n${report}`);
            Assert.true(!ran.standardError.includes(path), `standard error names the work tree:\n${ran.standardError}`);
        }
        Assert.contains(report, '"message":"the tests in test.mjs failed","lines":["test.mjs:1 failed"]');
        Assert.contains(ran.standardError, 'Tests failed: the tests in test.mjs failed');
        Assert.contains(ran.standardError, 'test.mjs:1 failed');
    });
});

// Every entry under directory, each with its bytes or its kind, so a listing taken before a run and one taken after
// differ when anything under it was written.
function snapshotOf(directory: string): string[] {
    const listed = Directory.list(directory, { recursive: true });
    Assert.succeeded(listed);
    return listed.entries.map(function(entry) {
        if(entry.type !== 'File') {
            return `${entry.name} ${entry.type}`;
        }
        const read = File.readText(Path.join(directory, entry.name));
        return `${entry.name} ${read.outcome === 'Success' ? read.text : 'unreadable'}`;
    });
}

Test.group("the work tree's git", function() {
    // git, run in the work tree, answers about the candidate: its files, a clean status but for what a step made, and
    // the candidate as `HEAD`. The history the objects are borrowed from is left as it was.
    Test.case('is a checkout of the candidate, nothing written into the history', async function() {
        const history = layHistory({ 'README.md': 'base\n' }, { 'README.md': 'candidate\n', 'source/a.mjs': '' });
        const before = snapshotOf(Path.join(history.root, '.git'));
        const said: string[] = [];
        const git = async function(context: StewardCommandContext, given: readonly string[]): Promise<void> {
            const result = await context.runTool({ name: 'git', arguments: given, underTest: true });
            said.push(`${given.join(' ')}: ${result.failed() ? 'failed' : result.outputText().trim()}`);
        };
        const ran = await runCommand(
            {
                name: 'example',
                verify: {
                    steps: [
                        stepOf('Git', 'Test', async function(context: StewardCommandContext) {
                            const tree = await context.treeUnderTest();
                            Assert.succeeded(File.write(Path.join(tree, 'made.txt'), 'made\n'));
                            await git(context, ['ls-files']);
                            await git(context, ['status', '--porcelain']);
                            await git(context, ['rev-parse', 'HEAD']);
                            return undefined;
                        }),
                    ],
                },
            },
            {
                arguments: ['verify'],
                directory: history.root,
                variables: builtFromBase(history),
                tools: programRunner,
                temporaryDirectory: scratch.directory(),
            },
        );
        Assert.equal(ran.exit, 0, ran.standardError);
        Assert.equal(said, [
            'ls-files: README.md\nsource/a.mjs',
            'status --porcelain: ?? made.txt',
            `rev-parse HEAD: ${history.candidate}`,
        ]);
        Assert.equal(snapshotOf(Path.join(history.root, '.git')), before, 'something was written into the history');
    });

    // A box without git can't make the work tree a checkout, so it holds the run for another box.
    Test.case('holds the run on a box without git', async function() {
        const history = layHistory(passingFiles, passingFiles);
        const ran = await runCommand(
            { name: 'example', verify: { steps: [testsStep] } },
            {
                arguments: ['verify'],
                directory: history.root,
                variables: builtFromBase(history),
                tools: nodeOnlyRunner,
                temporaryDirectory: scratch.directory(),
            },
        );
        Assert.equal(ran.exit, 75, ran.standardError);
        Assert.contains(ran.standardError, "git isn't on the path");
    });
});

Test.group("the candidate's read-only copy", function() {
    // The copy a step reads is the candidate's tree alone, with no git of its own.
    Test.case('holds no git', async function() {
        const history = layHistory({ 'README.md': 'base\n' }, { 'README.md': 'candidate\n' });
        let names: string[] = [];
        const ran = await runCommand(
            {
                name: 'example',
                verify: {
                    steps: [
                        stepOf('Reader', 'Test', async function(context: StewardCommandContext) {
                            await context.treeUnderTest();
                            names = namesIn(context.candidateTree());
                            return undefined;
                        }),
                    ],
                },
            },
            {
                arguments: ['verify'],
                directory: history.root,
                variables: builtFromBase(history),
                tools: programRunner,
                temporaryDirectory: scratch.directory(),
            },
        );
        Assert.equal(ran.exit, 0, ran.standardError);
        Assert.equal(names, ['README.md']);
    });

    // A step names a path inside the copy in its Failure: the report and the Failure said on standard error read it
    // relative to the copy.
    Test.case('is named nowhere the run writes or says', async function() {
        const history = layHistory({ 'README.md': 'base\n' }, { 'README.md': 'candidate\n' });
        let spelled: readonly string[] = [];
        const ran = await runCommand(
            {
                name: 'example',
                verify: {
                    steps: [
                        stepOf('Reader', 'Test', function(context: StewardCommandContext) {
                            const tree = context.candidateTree();
                            const real = File.realPath(tree);
                            spelled = [tree, real.outcome === 'Success' ? real.realPath : tree];
                            const readme = Path.join(tree, 'README.md');
                            throw context.fail({ message: `${readme} says candidate` });
                        }),
                    ],
                },
            },
            {
                arguments: ['verify'],
                directory: history.root,
                variables: builtFromBase(history),
                temporaryDirectory: scratch.directory(),
            },
        );
        Assert.equal(ran.exit, 1, ran.standardError);
        const report = readRunLog(ran)
            .objects.map((read) => encodeJson(read.object))
            .join('\n');
        Assert.count(spelled, 2);
        for(const path of spelled) {
            Assert.true(!report.includes(path), `the report names the candidate's copy:\n${report}`);
        }
        Assert.contains(report, '"message":"README.md says candidate"');
        Assert.contains(ran.standardError, 'Reader failed: README.md says candidate');
    });
});

Test.group('the tree under test, on a run not built from the base with a candidate', function() {
    // The checkout holds the tree to judge, so a tool marked underTest runs there, and nothing is copied or installed.
    Test.table(
        'is the checkout',
        [
            { name: 'built from the candidate', builtFrom: 'Candidate', candidate: true },
            { name: 'built from the base with no candidate', builtFrom: 'Base', candidate: false },
            { name: 'with no candidate and no build named', builtFrom: undefined, candidate: false },
        ],
        async function(testContext, row) {
            const history = layHistory({ 'README.md': 'base\n' }, { 'README.md': 'candidate\n' });
            const temporary = scratch.directory();
            const fakeRun = testContext.fake(exitsAtOnce);
            const install = testContext.fake(function() {
                return Promise.resolve(undefined);
            });
            const asked: string[] = [];
            const variables = new Map([['STEWARD_BASE', history.base]]);
            if(row.builtFrom !== undefined) {
                variables.set('STEWARD_BUILT_FROM', row.builtFrom);
            }
            if(row.candidate) {
                variables.set('STEWARD_CANDIDATE', history.candidate);
            }
            const ran = await runCommand(
                {
                    name: 'example',
                    verify: {
                        steps: [
                            stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
                                asked.push(await context.treeUnderTest());
                                await context.runTool({ name: 'node', directory: 'packages/app', underTest: true });
                                asked.push(...namesIn(temporary));
                                return undefined;
                            }),
                        ],
                    },
                    installUnderTest: install,
                },
                {
                    arguments: ['verify'],
                    directory: history.root,
                    variables,
                    tools: fakeToolRunner(fakeRun),
                    temporaryDirectory: temporary,
                },
            );
            Assert.equal(ran.exit, 0, ran.standardError);
            Assert.equal(asked, [history.root]);
            Assert.equal(
                fakeRun.calls.map((call: readonly [AbortSignal, ToolCommandInterface]) => call[1].directory),
                [Path.join(history.root, 'packages', 'app')],
            );
            Assert.equal(install.calls, []);
        },
    );
});

Test.group("a work tree that can't be made", function() {
    // Runs one step, Asker, that asks for the tree under test twice through does, catching each throw by its name, then
    // a later step, against history with install as the project's installUnderTest.
    async function runAsker(
        history: HistoryInterface,
        install: ProjectInterface['installUnderTest'],
        does: (context: StewardCommandContext) => Promise<unknown>,
    ): Promise<{ readonly ran: RanInterface; readonly caught: string[] }> {
        const caught: string[] = [];
        const ran = await runCommand(
            {
                name: 'example',
                verify: {
                    steps: [
                        stepOf('Asker', 'Check', async function(context: StewardCommandContext) {
                            for(let ask = 0; ask < 2; ask++) {
                                try {
                                    await does(context);
                                }
                                catch(error) {
                                    caught.push(error instanceof Error ? error.name : 'not an error');
                                }
                            }
                            return undefined;
                        }),
                        stepOf('Later', 'Test'),
                    ],
                },
                ...(install !== undefined ? { installUnderTest: install } : {}),
            },
            {
                arguments: ['verify'],
                directory: history.root,
                variables: builtFromBase(history),
                tools: fakeToolRunner(exitsAtOnce),
                temporaryDirectory: scratch.directory(),
            },
        );
        return { ran, caught };
    }

    // A candidate the history doesn't hold refuses the run, as candidateTree's copy does, even when the step catches it.
    Test.case("is refused when the candidate's tree can't be copied", async function() {
        const history = layHistory({ 'README.md': 'base\n' }, { 'README.md': 'candidate\n' });
        const missing = { ...history, candidate: 'c3'.repeat(20) };
        const asked = await runAsker(missing, undefined, function(context) {
            return context.runTool({ name: 'node', underTest: true });
        });
        Assert.equal(asked.ran.exit, 2, asked.ran.standardError);
        Assert.equal(asked.caught, ['Refuse', 'Refuse']);
        Assert.contains(asked.ran.standardError, `the candidate ${'c3'.repeat(20)}`);
    });

    // An install that asks for the candidate's tree, which can't be copied since something already stands where it goes,
    // and swallows the refusal, still refuses the run: the step that asked is told so, as if it had asked itself.
    Test.case('is refused when the install swallowed a refusal', async function() {
        const history = layHistory({ 'README.md': 'base\n' }, { 'README.md': 'candidate\n' });
        const asked = await runAsker(
            history,
            function(context: StewardCommandContext, tree: string) {
                Assert.succeeded(File.write(Path.join(Path.directory(tree), 'candidate'), 'in the way\n'));
                try {
                    context.candidateTree();
                }
                catch {
                    // The install goes on without it, and the run is refused all the same.
                }
                return Promise.resolve(undefined);
            },
            function(context) {
                return context.treeUnderTest();
            },
        );
        Assert.equal(asked.ran.exit, 2, asked.ran.standardError);
        Assert.equal(asked.caught, ['Refuse', 'Refuse']);
        Assert.contains(asked.ran.standardError, 'lands where another path of the tree was copied');
    });

    // An install the box can't do holds the run, even when the step catches it, and the install isn't tried again.
    Test.case('is held when the install says not now', async function(testContext) {
        const history = layHistory({ 'README.md': 'base\n' }, { 'README.md': 'candidate\n' });
        const install = testContext.fake(function(): Promise<undefined> {
            throw new StewardCommandNotNow('the box lacks a dependency');
        });
        const asked = await runAsker(history, install, function(context) {
            return context.treeUnderTest();
        });
        Assert.equal(asked.ran.exit, 75, asked.ran.standardError);
        Assert.equal(asked.caught, ['NotNow', 'NotNow']);
        Assert.count(install.calls, 1);
        Assert.contains(asked.ran.standardError, 'the box lacks a dependency');
    });

    // An install that failed fails the step that asked with the install's Failure, recorded once, and every later ask
    // is answered the same way without installing again.
    Test.case('fails every ask when the install failed', async function(testContext) {
        const history = layHistory({ 'README.md': 'base\n' }, { 'README.md': 'candidate\n' });
        const install = testContext.fake(function() {
            return Promise.resolve({ message: 'the lockfile is stale', lines: ['ERR_PNPM_OUTDATED_LOCKFILE'] });
        });
        const asked = await runAsker(history, install, function(context) {
            return context.runTool({ name: 'node', underTest: true });
        });
        Assert.equal(asked.ran.exit, 1, asked.ran.standardError);
        Assert.equal(asked.caught, [new StewardCommandStepFailed().name, new StewardCommandStepFailed().name]);
        Assert.count(install.calls, 1);
        Assert.equal(reportOf(asked.ran).slice(1), [
            'Started Asker',
            'Failure Asker: the lockfile is stale',
            'Ended Asker Failed',
            'Ended Later Skipped',
            'End Failed',
        ]);
    });

    // An install that recorded a Failure through its context and answered nothing still failed, and the step that
    // asked says so beside the Failure the install recorded.
    Test.case('fails every ask when the install recorded a failure', async function() {
        const history = layHistory({ 'README.md': 'base\n' }, { 'README.md': 'candidate\n' });
        const asked = await runAsker(
            history,
            function(context: StewardCommandContext) {
                context.failure({ message: 'pnpm said no' });
                return Promise.resolve(undefined);
            },
            function(context) {
                return context.treeUnderTest();
            },
        );
        Assert.equal(asked.ran.exit, 1, asked.ran.standardError);
        Assert.equal(asked.caught, [new StewardCommandStepFailed().name, new StewardCommandStepFailed().name]);
        Assert.equal(reportOf(asked.ran).slice(1), [
            'Started Asker',
            'Failure Asker: pnpm said no',
            "Failure Asker: the candidate's dependencies can't be installed, and the install said why above",
            'Ended Asker Failed',
            'Ended Later Skipped',
            'End Failed',
        ]);
    });
});
