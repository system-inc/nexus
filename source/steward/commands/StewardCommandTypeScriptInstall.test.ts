/*
 * Holds deriveTypeScriptInstall to the install of a project written here by hand: the packages a pnpm-lock.yaml of several
 * documents locks, and each submodule the explained commit's .gitmodules names with the commit that commit's tree pins
 * it at, both read from git's own files, never from a .gitmodules on disk; and to a refusal, naming why, for an install
 * it can't derive whole, that is past its bounds, or whose commit or history it can't read. Holds explain to the install
 * a project derives this way, read from STEWARD_HISTORY's repository when it is set, from STEWARD_CANDIDATE, else
 * STEWARD_BASE, else the checkout's `HEAD`, and to a refusal when it can't.
 */

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import type { ProjectInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import { deriveTypeScriptInstall, pnpmPackages } from '@nexus/source/steward/commands/StewardCommandTypeScriptInstall';
import { InstallModulesBound } from '@nexus/source/steward/report/StewardReportShape';
import type { RanInterface } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { readRunLog, runCommand, stepOf } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { layFiles, Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import { GitlinkMode } from '@nexus/source/version-control/GitObjects';
import {
    commitTextOfTree,
    ExampleBaseA,
    ExampleBaseB,
    layCheckout,
    treeText,
    writeLoose,
} from '@nexus/source/version-control/tests/GitFixtures';

const scratch = new Scratch('steward-typescript-install-');

Test.afterAll(function() {
    scratch.remove();
});

// A lockfile of two documents, as pnpm writes one with its environment's lock first. Each locks packages under its
// top-level `packages:`, a scoped one quoted and one locked in both, beside importers and snapshots, whose keys at the
// same indent are no packages of the install.
const lockText = `---
lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      typescript:
        specifier: 5.7.2
        version: 5.7.2

packages:

  '@types/node@22.10.1':
    resolution: {integrity: sha512-one}

  typescript@5.7.2:
    resolution: {integrity: sha512-two}

snapshots:

  typescript@5.7.2: {}

---
lockfileVersion: '9.0'

packages:

  # A comment among the keys is passed over.
  typescript@5.7.2:
    resolution: {integrity: sha512-two}

  undici-types@6.20.0:
    resolution: {integrity: sha512-three}
`;

// Two submodules, one under a directory, as git writes .gitmodules.
const gitModulesText = `[submodule "structure"]
\tpath = libraries/structure
\turl = https://example.com/structure.git
[submodule "vendor"]
\tpath = vendor
\turl = https://example.com/vendor.git
`;

// Lays a commit in the history at directory whose tree pins structure at ExampleBaseA under libraries and vendor at
// ExampleBaseB, and holds gitModules as its .gitmodules when given, answering the commit.
function writeCommit(directory: string, gitModules: string | undefined): string {
    const gitDirectory = layCheckout(directory);
    const libraries = writeLoose(
        gitDirectory,
        'Tree',
        treeText([{ mode: GitlinkMode, name: 'structure', object: ExampleBaseA }]),
    );
    const tree = writeLoose(
        gitDirectory,
        'Tree',
        treeText([
            ...(gitModules !== undefined
                ? [
                      {
                          mode: '100644',
                          name: '.gitmodules',
                          object: writeLoose(gitDirectory, 'Blob', utf8ToBytes(gitModules)),
                      },
                  ]
                : []),
            { mode: '40000', name: 'libraries', object: libraries },
            { mode: GitlinkMode, name: 'vendor', object: ExampleBaseB },
        ]),
    );
    return writeLoose(gitDirectory, 'Commit', commitTextOfTree(tree, 'Pin two submodules'));
}

// A checkout at a fresh root whose `HEAD` is a commit as writeCommit lays it, its .gitmodules the one files names, or
// committed when given apart. files are written at the root beside it.
function writeProject(
    files: Readonly<Record<string, string>>,
    committed: string | undefined = files['.gitmodules'],
): { readonly root: string; readonly commit: string } {
    const root = scratch.directory();
    const commit = writeCommit(root, committed);
    layFiles(root, { '.git/HEAD': `${commit}\n`, ...files });
    return { root, commit };
}

// The install derived from a project written with files, its commit and git directory read as explain reads them.
function derive(files: Readonly<Record<string, string>>): ReturnType<typeof deriveTypeScriptInstall> {
    const written = writeProject(files);
    return deriveTypeScriptInstall({
        root: written.root,
        commit: written.commit,
        gitDirectory: `${written.root}/.git`,
    });
}

// Deriving throws, saying words.
function expectRefused(files: Readonly<Record<string, string>>, words: string): void {
    const error = Assert.throws(() => derive(files), {}, "deriving didn't refuse");
    Assert.instanceOf(error, Error);
    Assert.contains(error.message, words, `deriving didn't refuse saying ${words}`);
}

Test.group('deriveTypeScriptInstall', function() {
    Test.case('derives every package and submodule, sorted, each once', function() {
        Assert.equal(derive({ 'pnpm-lock.yaml': lockText, '.gitmodules': gitModulesText }), {
            paths: ['.gitmodules', 'pnpm-lock.yaml'],
            modules: [
                { system: 'Git', name: 'libraries/structure', version: ExampleBaseA },
                { system: 'Git', name: 'vendor', version: ExampleBaseB },
                { system: 'Npm', name: '@types/node', version: '22.10.1' },
                { system: 'Npm', name: 'typescript', version: '5.7.2' },
                { system: 'Npm', name: 'undici-types', version: '6.20.0' },
            ],
        });
    });

    // Only the files that exist are paths of the install, and a project with neither has an empty one.
    Test.case('names only the files it read', function() {
        Assert.equal(derive({}), { paths: [], modules: [] });
        Assert.equal(derive({ 'pnpm-lock.yaml': 'packages:\n\n  left-pad@1.3.0:\n    resolution: {}\n' }), {
            paths: ['pnpm-lock.yaml'],
            modules: [{ system: 'Npm', name: 'left-pad', version: '1.3.0' }],
        });
    });

    Test.case('refuses a key under packages that names no version', function() {
        expectRefused({ 'pnpm-lock.yaml': 'packages:\n\n  left-pad:\n    resolution: {}\n' }, 'line 3');
        Assert.throws(() => pnpmPackages("packages:\n  '@scoped':\n"), { message: /isn't <name>@<version>/u });
    });

    Test.case('refuses a submodule its tree pins nothing at', function() {
        expectRefused(
            { '.gitmodules': `${gitModulesText}[submodule "missing"]\n\tpath = libraries/missing\n` },
            'pins none there',
        );
    });

    Test.case('refuses a submodule whose path breaks the grammar', function() {
        expectRefused({ '.gitmodules': '[submodule "up"]\n\tpath = ../outside\n' }, 'outside the grammar');
    });

    // With no commit or no history to read, the pins can't be read, even to learn there are none, and an install that
    // guessed them would name the wrong commits.
    Test.table(
        'refuses when the pins are unread',
        [
            { name: 'no commit', commit: false, history: true, words: 'names no commit to read its pins from' },
            { name: 'no history', commit: true, history: false, words: 'STEWARD_HISTORY' },
        ],
        function(testContext, row) {
            const written = writeProject({ 'pnpm-lock.yaml': lockText });
            Assert.throws(
                () =>
                    deriveTypeScriptInstall({
                        root: written.root,
                        commit: row.commit ? written.commit : undefined,
                        gitDirectory: row.history ? `${written.root}/.git` : undefined,
                    }),
                { message: new RegExp(row.words, 'u') },
            );
        },
    );

    // What is on disk beside the commit is not what the commit pins: the commit's own .gitmodules is read.
    Test.case('reads .gitmodules from the commit, never from disk', function() {
        const written = writeProject(
            { '.gitmodules': '[submodule "missing"]\n\tpath = libraries/missing\n' },
            gitModulesText,
        );
        Assert.equal(
            deriveTypeScriptInstall({
                root: written.root,
                commit: written.commit,
                gitDirectory: `${written.root}/.git`,
            }),
            {
                paths: ['.gitmodules'],
                modules: [
                    { system: 'Git', name: 'libraries/structure', version: ExampleBaseA },
                    { system: 'Git', name: 'vendor', version: ExampleBaseB },
                ],
            },
        );
    });

    Test.case('refuses an install past its bound of modules', function() {
        let text = 'packages:\n';
        for(let index = 0; index <= InstallModulesBound; index++) {
            text += `  package-${String(index)}@1.0.0:\n    resolution: {}\n`;
        }
        expectRefused({ 'pnpm-lock.yaml': text }, `past the ${String(InstallModulesBound)}`);
    });
});

// A project hands deriveTypeScriptInstall to its declaration, and explain derives the install from its root and its `HEAD`.
const project: ProjectInterface = {
    name: 'example',
    install: deriveTypeScriptInstall,
    verify: { steps: [stepOf('Tests', 'Test')] },
};

// Each module of the install a run's Declaration holds, as its system, name and version.
function installOf(ran: RanInterface): string[] | undefined {
    const declaration = readRunLog(ran).objects[1]?.object;
    return declaration?.type === 'Declaration'
        ? declaration.install?.modules.map((held) => `${held.system} ${held.name} ${held.version}`)
        : undefined;
}

Test.group('explain derives the install', function() {
    Test.case('into its Declaration', async function() {
        const written = writeProject({ 'pnpm-lock.yaml': lockText, '.gitmodules': gitModulesText });
        const ran = await runCommand(project, { arguments: ['explain'], directory: written.root });
        Assert.equal(ran.exit, 0, ran.standardError);
        const declaration = readRunLog(ran).objects[1]?.object;
        Assert.equal(declaration?.type, 'Declaration');
        if(declaration?.type === 'Declaration') {
            Assert.equal(
                declaration.install?.modules.map((held) => `${held.system} ${held.name} ${held.version}`),
                [
                    `Git libraries/structure ${ExampleBaseA}`,
                    `Git vendor ${ExampleBaseB}`,
                    'Npm @types/node 22.10.1',
                    'Npm typescript 5.7.2',
                    'Npm undici-types 6.20.0',
                ],
            );
        }
        Assert.contains(ran.standardOutput, 'Its install: 2 Git, 3 Npm modules', ran.standardOutput);
    });

    // Run in a tree with no .git, as a runner's copied tree is, explain reads the pins from STEWARD_HISTORY's repository,
    // at STEWARD_CANDIDATE, or at STEWARD_BASE for an Ask of one commit; the lockfile is still read from the tree.
    Test.table(
        "from STEWARD_HISTORY's repository",
        [
            { name: 'at the candidate', variable: 'STEWARD_CANDIDATE' },
            { name: 'at the base an Ask names', variable: 'STEWARD_BASE' },
        ],
        async function(testContext, row) {
            const root = scratch.directory();
            layFiles(root, { 'pnpm-lock.yaml': 'packages:\n\n  left-pad@1.3.0:\n    resolution: {}\n' });
            const history = scratch.directory();
            const commit = writeCommit(history, gitModulesText);
            const ran = await runCommand(project, {
                arguments: ['explain'],
                directory: root,
                variables: new Map([
                    ['STEWARD_HISTORY', history],
                    [row.variable, commit],
                ]),
            });
            Assert.equal(ran.exit, 0, ran.standardError);
            Assert.equal(installOf(ran), [
                `Git libraries/structure ${ExampleBaseA}`,
                `Git vendor ${ExampleBaseB}`,
                'Npm left-pad 1.3.0',
            ]);
        },
    );

    // With no STEWARD_HISTORY and no git directory at the root, there is nothing to read the pins from, and explain
    // refuses, naming what it needs.
    Test.case('or refuses with no history to read the pins from', async function() {
        const root = scratch.directory();
        layFiles(root, { 'pnpm-lock.yaml': lockText });
        const ran = await runCommand(project, { arguments: ['explain'], directory: root });
        Assert.equal(ran.exit, 2, ran.standardError);
        Assert.contains(ran.standardError, "the install can't be derived", ran.standardError);
        Assert.contains(ran.standardError, 'STEWARD_HISTORY', ran.standardError);
    });

    // An install that can't be derived refuses explain, naming why, and its Declaration holds no install rather than a guess.
    Test.case('or refuses, naming why', async function() {
        const written = writeProject({ '.gitmodules': '[submodule "up"]\n\tpath = ../outside\n' });
        const ran = await runCommand(project, { arguments: ['explain'], directory: written.root });
        Assert.equal(ran.exit, 2);
        Assert.contains(ran.standardError, "the install can't be derived", ran.standardError);
        const objects = readRunLog(ran).objects.map((read) => read.object);
        const declaration = objects[1];
        Assert.equal(declaration?.type, 'Declaration');
        Assert.missing(declaration?.type === 'Declaration' ? declaration.install : 'none');
    });
});
