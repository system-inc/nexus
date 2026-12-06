// Holds checkStewardEntry to the entry contract/Commands.md names, on small repositories written here whose `steward`
// is a `/bin/sh` script running a minimal steward on node: a whole entry finds nothing, and each fault planted in one is
// found and named by the check it breaks.

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import type { StewardEntryCheckType } from '@nexus/source/steward/entry/StewardEntryCheck';
import { checkStewardEntry } from '@nexus/source/steward/entry/StewardEntryCheck';
import { explainReport, LogForm, writeReport } from '@nexus/source/steward/tests/StewardTestReportExamples';
import { Run } from '@nexus/source/system/Run';
import type { TestContext } from '@nexus/source/testing/Test';
import { Test } from '@nexus/source/testing/Test';

// A minimal steward as plain JavaScript: it says its help, refuses a command it doesn't hold or an argument explain
// doesn't take with 2, naming it as the real steward does, and answers explain with a fixed framed report. It fails
// every run whose variables hold a runner's own or whose `TMPDIR` isn't a directory in the scratch the check was handed,
// so a check that let either through finds every run broken.
function fakeStewardSource(reportText: string, scratchParent: string): string {
    return `'use strict';
const NodePath = require('node:path');
const report = ${JSON.stringify(reportText)};
const scratchParent = ${JSON.stringify(scratchParent)};
const given = process.argv.slice(2);
function refuse(problem) {
    process.stderr.write('steward: refused: ' + problem + '\\n');
    process.exitCode = 2;
}
function main() {
    const lent = Object.keys(process.env).filter(function(name) { return name.startsWith('STEWARD_'); });
    if(lent.length > 0 || NodePath.dirname(process.env.TMPDIR ?? '') !== scratchParent) {
        process.stderr.write('steward: run with a runner\\'s variables, or a TMPDIR outside the scratch\\n');
        process.exitCode = 1;
        return;
    }
    if(given[0] === '--help') {
        process.stdout.write('steward <command> [flags]\\n');
        return;
    }
    if(given[0] !== 'explain') {
        refuse(JSON.stringify(given[0] ?? '') + ' is no command');
        return;
    }
    for(let index = 1; index < given.length; index++) {
        if(given[index] === '--report' && given[index + 1] === 'Log') {
            index++;
            continue;
        }
        refuse("steward explain doesn't take the argument " + JSON.stringify(given[index]));
        return;
    }
    process.stdout.write(report);
}
main();
`;
}

interface FakeRepositoryInterface {
    readonly root: string;
    // Where the check makes its scratch, beside the tree and never in it.
    readonly scratchParent: string;
}

// A repository whose root holds the entry entryOf writes, given the command that runs the fake steward, or no entry
// when entryOf is undefined. The fake steward lives beside the tree, so the tree holds only the entry and a file of
// its own.
function fakeRepository(
    testContext: TestContext,
    entryOf: ((runFake: string) => string) | undefined,
    permissions: number,
): FakeRepositoryInterface {
    const directory = testContext.temporaryDirectory();
    const root = NodePath.join(directory, 'repository');
    const scratchParent = NodePath.join(directory, 'scratch');
    const fake = NodePath.join(directory, 'fake-steward.cjs');
    Assert.succeeded(Directory.create(scratchParent));
    Assert.succeeded(
        File.write(fake, fakeStewardSource(bytesToUtf8(writeReport(LogForm, explainReport())), scratchParent)),
    );
    Assert.succeeded(File.write(NodePath.join(root, 'README.md'), '# A repository\n', { createDirectories: true }));
    if(entryOf !== undefined) {
        const entry = `#!/bin/sh\n${entryOf(`'${process.execPath}' '${fake}'`)}\n`;
        Assert.succeeded(File.write(NodePath.join(root, 'steward'), entry, { permissions }));
        // Written with the mode asked for whatever the process's umask, so a row's mode is the one it names.
        Assert.succeeded(File.setPermissions(NodePath.join(root, 'steward'), permissions));
    }
    return { root, scratchParent };
}

// A whole entry: it builds nothing here, and execs the steward with every argument as given.
function wholeEntry(runFake: string): string {
    return `exec ${runFake} "$@"`;
}

Test.case('a whole entry holds, and the check leaves no scratch behind', async function(testContext) {
    const repository = fakeRepository(testContext, wholeEntry, 0o755);
    const problems = await checkStewardEntry(repository.root, { temporaryDirectory: repository.scratchParent });
    Assert.equal(problems, []);
    const left = Directory.list(repository.scratchParent);
    Assert.succeeded(left);
    Assert.equal(left.entries, []);
});

Test.case("a runner's variables never reach the entry", async function(testContext) {
    testContext.setEnvironmentVariable('STEWARD_EVENT', 'Land');
    const repository = fakeRepository(testContext, wholeEntry, 0o755);
    Assert.equal(await checkStewardEntry(repository.root, { temporaryDirectory: repository.scratchParent }), []);
});

// One fault planted in an entry: the checks that find it, in the order the check runs them, and words one of their
// messages holds.
interface FaultRowInterface {
    readonly name: string;
    readonly entryOf: ((runFake: string) => string) | undefined;
    readonly permissions: number;
    readonly checks: readonly StewardEntryCheckType[];
    readonly part: string;
}

const faultRows: readonly FaultRowInterface[] = [
    {
        name: 'no entry',
        entryOf: undefined,
        permissions: 0o755,
        checks: ['Present'],
        part: 'there is no steward at the root',
    },
    {
        name: 'an entry that is not executable',
        entryOf: wholeEntry,
        permissions: 0o644,
        checks: ['Executable'],
        part: 'its mode is 644',
    },
    {
        name: 'an entry that turns every failing exit into 1',
        entryOf: (runFake: string) => `${runFake} "$@" || exit 1`,
        permissions: 0o755,
        checks: ['UnknownCommand', 'Arguments'],
        part: 'exited 1, where the steward refuses an unknown command with 2',
    },
    {
        name: 'an entry that swallows standard output',
        entryOf: (runFake: string) => `exec ${runFake} "$@" >/dev/null`,
        permissions: 0o755,
        checks: ['Help', 'Explain'],
        part: 'printed no report that reads on standard output',
    },
    {
        name: 'an entry that swallows standard error',
        entryOf: (runFake: string) => `exec ${runFake} "$@" 2>/dev/null`,
        permissions: 0o755,
        checks: ['UnknownCommand', 'Arguments'],
        part: "didn't name steward-entry-check-unknown on standard error",
    },
    {
        name: 'an entry that splits its arguments',
        entryOf: (runFake: string) => `exec ${runFake} $*`,
        permissions: 0o755,
        checks: ['Arguments'],
        part: "didn't name the flag whole on standard error",
    },
    {
        name: 'an entry that exits with a code of its own',
        entryOf: (runFake: string) => `${runFake} "$@"\nexit 3`,
        permissions: 0o755,
        checks: ['Help', 'UnknownCommand', 'Explain', 'Explain', 'Arguments'],
        part: './steward --help exited 3, where help exits 0; standard error said nothing',
    },
    {
        name: 'an entry that writes into the tree',
        entryOf: (runFake: string) => `echo built > steward-built\nexec ${runFake} "$@"`,
        permissions: 0o755,
        checks: ['Tree'],
        part: 'the runs changed the tree: changed ., added steward-built',
    },
];

Test.table('each fault in an entry is found by the check it breaks', faultRows, async function(testContext, row) {
    const repository = fakeRepository(testContext, row.entryOf, row.permissions);
    const problems = await checkStewardEntry(repository.root, { temporaryDirectory: repository.scratchParent });
    Assert.equal(
        problems.map((problem) => problem.check),
        row.checks,
    );
    Assert.contains(problems.map((problem) => problem.message).join('\n'), row.part);
});

// A root reached through a link is the directory it points to, so a write inside the tree shows as one, never hidden
// behind the link judged as itself. The file system module makes no links, so node, started here, makes it.
Test.case('a root that is a link is snapshotted as the directory it points to', async function(testContext) {
    const repository = fakeRepository(
        testContext,
        (runFake: string) => `echo built > steward-built\nexec ${runFake} "$@"`,
        0o755,
    );
    const linked = NodePath.join(NodePath.dirname(repository.root), 'linked');
    await Run.program(process.execPath, [
        '-e',
        "require('node:fs').symlinkSync(process.argv[1], process.argv[2])",
        repository.root,
        linked,
    ]);
    const linkStatus = File.status(linked, { followSymbolicLinks: false });
    Assert.succeeded(linkStatus);
    Assert.equal(linkStatus.type, 'SymbolicLink');
    const problems = await checkStewardEntry(linked, { temporaryDirectory: repository.scratchParent });
    Assert.equal(
        problems.map((problem) => problem.check),
        ['Tree'],
    );
    Assert.contains(problems[0]?.message ?? '', 'the runs changed the tree: changed ., added steward-built');
});

Test.case('an entry that never ends is stopped at the bound', async function(testContext) {
    const repository = fakeRepository(testContext, () => 'while :; do :; done', 0o755);
    const problems = await checkStewardEntry(repository.root, {
        temporaryDirectory: repository.scratchParent,
        runBoundMilliseconds: 300,
    });
    Assert.equal(
        problems.map((problem) => problem.check),
        ['Help', 'UnknownCommand', 'Explain', 'Arguments'],
    );
    Assert.contains(problems[0]?.message ?? '', "./steward --help didn't end within 0.3 seconds, and was stopped");
});

Test.case('a path skipped is passed over, and .git always is', async function(testContext) {
    const repository = fakeRepository(
        testContext,
        (runFake: string) =>
            `mkdir -p .git cache\necho built > .git/written\necho built > cache/written\nexec ${runFake} "$@"`,
        0o755,
    );
    Assert.succeeded(Directory.create(NodePath.join(repository.root, '.git')));
    Assert.succeeded(Directory.create(NodePath.join(repository.root, 'cache')));
    const problems = await checkStewardEntry(repository.root, {
        temporaryDirectory: repository.scratchParent,
        skipPaths: ['cache'],
    });
    Assert.equal(problems, []);
});
