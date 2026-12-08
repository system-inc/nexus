/*
 * Holds pnpmInstallUnderTest to what a project's installUnderTest owes the run: `pnpm install --offline
 * --frozen-lockfile` in the work tree with its virtual store there too, green when pnpm passes, NotNow (75) naming the dependency when the box's store
 * lacks one, and a Failure of the step that asked, with pnpm's last lines, when the candidate's lockfile doesn't match
 * its package.json or pnpm fails another way. Every pnpm here is a fake; none starts.
 */

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import {
    pnpmInstallUnderTest,
    PnpmInstallUnderTestArguments,
} from '@nexus/source/steward/commands/StewardCommandInstallUnderTest';
import type { ToolCommandInterface } from '@nexus/source/steward/commands/StewardCommandTools';
import {
    bytesOf,
    fakeToolRunner,
    readRunLog,
    runCommand,
    stepOf,
} from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import { makeCopiedTreeWritable } from '@nexus/source/version-control/GitObjects';
import { commitTextOfTree, layCheckout, treeText, writeLoose } from '@nexus/source/version-control/tests/GitFixtures';

const scratch = new Scratch('steward-install-under-test-');

Test.afterAll(function() {
    // A tree a failed case left behind may hold read-only directories, given their write permission back first.
    makeCopiedTreeWritable(scratch.root);
    scratch.remove();
});

// What pnpm says for a dependency its offline install can't take from the store, as pnpm prints it.
const offlineMiss =
    ' ERR_PNPM_NO_OFFLINE_TARBALL  A package is missing from the store but cannot download it in offline mode. The missing package may be downloaded from https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz.';

// What pnpm says for a frozen install whose lockfile is out of date with its package.json.
const outdatedLockfile =
    ' ERR_PNPM_OUTDATED_LOCKFILE  Cannot install with "frozen-lockfile" because pnpm-lock.yaml is not up to date with package.json';

// One outcome of pnpm's install: what it says and exits with, and what the run ends with, its exit and the words its
// standard error or its Failure holds.
interface OutcomeRowInterface {
    readonly name: string;
    readonly said: string;
    readonly code: number;
    readonly exit: number;
    readonly saying: string | undefined;
    readonly failure: string | undefined;
    readonly lines: readonly string[] | undefined;
}

const rows: readonly OutcomeRowInterface[] = [
    {
        name: 'an install that passes is green',
        said: 'Lockfile is up to date, resolution step is skipped\nDone in 1.2s\n',
        code: 0,
        exit: 0,
        saying: undefined,
        failure: undefined,
        lines: undefined,
    },
    {
        name: "a dependency the box's store lacks holds the run, naming it",
        said: `Lockfile is up to date, resolution step is skipped\n${offlineMiss}\n`,
        code: 1,
        exit: 75,
        saying: `not now, said Tests: pnpm can't install the candidate's dependencies offline, since the box's store lacks one: ${offlineMiss.trim()}`,
        failure: undefined,
        lines: undefined,
    },
    {
        name: "a lockfile that doesn't match its package.json fails the step",
        said: `${outdatedLockfile}\n\nNote that in CI environments this setting is true by default.\n`,
        code: 1,
        exit: 1,
        saying: undefined,
        failure: `the candidate's pnpm-lock.yaml doesn't match its package.json, so its dependencies can't be installed: ${outdatedLockfile.trim()}`,
        lines: [outdatedLockfile, '', 'Note that in CI environments this setting is true by default.'],
    },
    {
        name: "any other failure fails the step with pnpm's last lines",
        said: 'Progress: resolved 12, reused 12\n ERR_PNPM_EPERM  operation not permitted\n',
        code: 1,
        exit: 1,
        saying: undefined,
        failure: "pnpm install exited 1, so the candidate's dependencies weren't installed",
        lines: ['Progress: resolved 12, reused 12', ' ERR_PNPM_EPERM  operation not permitted'],
    },
];

Test.table('pnpm installs the candidate offline', rows, async function(testContext, row) {
    const root = scratch.directory();
    const gitDirectory = layCheckout(root);
    const readme = writeLoose(gitDirectory, 'Blob', utf8ToBytes('candidate\n'));
    const tree = writeLoose(gitDirectory, 'Tree', treeText([{ mode: '100644', name: 'README.md', object: readme }]));
    const candidate = writeLoose(gitDirectory, 'Commit', commitTextOfTree(tree, 'The candidate'));
    const temporary = scratch.directory();
    const fakeRun = testContext.fake(function(_: AbortSignal, command: ToolCommandInterface) {
        // git writes the work tree's index before the install, and passes.
        if(command.path === '/fake/bin/git') {
            return Promise.resolve({ code: 0 });
        }
        command.standardOutput.write(bytesOf(row.said));
        return Promise.resolve({ code: row.code });
    });
    const trees: string[] = [];
    const ran = await runCommand(
        {
            name: 'example',
            verify: {
                steps: [
                    stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
                        trees.push(await context.treeUnderTest());
                        return undefined;
                    }),
                ],
            },
            installUnderTest: pnpmInstallUnderTest,
        },
        {
            arguments: ['verify'],
            directory: root,
            variables: new Map([
                ['STEWARD_BASE', 'b2'.repeat(20)],
                ['STEWARD_CANDIDATE', candidate],
                ['STEWARD_BUILT_FROM', 'Base'],
            ]),
            tools: fakeToolRunner(fakeRun),
            temporaryDirectory: temporary,
        },
    );
    Assert.equal(ran.exit, row.exit, ran.standardError);
    // The work tree's index is written by git before the install, so pnpm's is the second call.
    Assert.count(fakeRun.calls, 2);
    Assert.equal(fakeRun.calls[0]?.[1].path, '/fake/bin/git');
    const command = fakeRun.calls[1]?.[1];
    Assert.equal(command?.path, '/fake/bin/pnpm');
    Assert.equal(command?.arguments, PnpmInstallUnderTestArguments);
    Assert.equal(command?.arguments, [
        'install',
        '--offline',
        '--frozen-lockfile',
        '--virtual-store-dir',
        'node_modules/.pnpm',
    ]);
    // The work tree, in the run's scratch: never the checkout.
    Assert.startsWith(command?.directory ?? '', temporary);
    Assert.equal(command?.directory ? Path.name(command.directory) : undefined, 'under-test');
    Assert.equal(trees, row.exit === 0 ? [command?.directory] : []);
    if(row.saying !== undefined) {
        Assert.contains(ran.standardError, row.saying);
    }
    const failures = readRunLog(ran).objects.flatMap((read) => (read.object.type === 'Failure' ? [read.object] : []));
    Assert.equal(
        failures.map((failure) => ({ message: failure.message, lines: failure.lines })),
        row.failure === undefined ? [] : [{ message: row.failure, lines: row.lines }],
    );
});
