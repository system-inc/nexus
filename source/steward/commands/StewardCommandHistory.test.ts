/*
 * Holds a candidate the runner's copy of the history is behind on apart from one it can't hold (Commands.md, Inputs):
 * with STEWARD_HISTORY a repository read whole that lacks the candidate, the candidate's tree and the first parent
 * check each hold the run, NotNow (75), naming the commit; with STEWARD_HISTORY no repository, or one whose pack
 * directory or alternate can't be read, they refuse it, exit 2, naming the commit and why. A candidate STEWARD_HISTORY
 * holds only through an alternate is copied and read.
 */

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import type { RanInterface } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { runCommand, stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import type { TestContext } from '@nexus/source/testing/Test';
import { Test } from '@nexus/source/testing/Test';
import { makeCopiedTreeWritable } from '@nexus/source/version-control/GitObjects';
import {
    commitTextOfTree,
    ExampleBaseA,
    ExampleBaseB,
    layCheckout,
    treeText,
    writeLoose,
} from '@nexus/source/version-control/tests/GitFixtures';
import { makeUnreadable, UnreadableCaseOptions } from '@nexus/source/version-control/tests/UnreadableDirectory';

const scratch = new Scratch('steward-history-');

Test.afterAll(function() {
    // A copied tree is read-only, so it is given its write permission back before it can be removed.
    makeCopiedTreeWritable(scratch.root);
    scratch.remove();
});

// What a history directory is: a repository holding no objects, one whose pack directory no one may read, one whose
// alternate is missing, or a directory that is no repository.
type HistoryKindType = 'Repository' | 'UnreadablePack' | 'MissingAlternate' | 'NotARepository';

// Writes the alternates file of the objects directory under gitDirectory, holding lines.
function writeAlternates(gitDirectory: string, ...lines: string[]): void {
    Assert.succeeded(
        File.write(NodePath.join(gitDirectory, 'objects', 'info', 'alternates'), `${lines.join('\n')}\n`, {
            createDirectories: true,
        }),
    );
}

// A history directory of the kind named.
function historyOf(testContext: TestContext, kind: HistoryKindType): string {
    const history = scratch.directory();
    if(kind === 'NotARepository') {
        return history;
    }
    const gitDirectory = layCheckout(history);
    if(kind === 'UnreadablePack') {
        const pack = NodePath.join(gitDirectory, 'objects', 'pack');
        Assert.succeeded(Directory.create(pack));
        makeUnreadable(testContext, pack);
    }
    if(kind === 'MissingAlternate') {
        writeAlternates(gitDirectory, '../../nowhere/objects');
    }
    return history;
}

// Runs a step that asks for the candidate's tree, with STEWARD_HISTORY history and candidate STEWARD_CANDIDATE, and
// answers the run and what the step read of the tree's README.md, when it read it.
async function runCandidateTree(
    history: string,
    candidate: string,
): Promise<{ readonly ran: RanInterface; readonly readme: string | undefined }> {
    const root = scratch.directory();
    layCheckout(root);
    let readme: string | undefined;
    const ran = await runCommand(
        verifyProject(
            stepOf('Reader', 'Check', function(context: StewardCommandContext) {
                const read = File.readText(NodePath.join(context.candidateTree(), 'README.md'));
                readme = read.outcome === 'Success' ? read.text : undefined;
                return Promise.resolve(undefined);
            }),
        ),
        {
            arguments: ['verify'],
            directory: root,
            variables: new Map([
                ['STEWARD_CANDIDATE', candidate],
                ['STEWARD_HISTORY', history],
            ]),
            temporaryDirectory: scratch.directory(),
        },
    );
    return { ran, readme };
}

// Runs a Land onto ExampleBaseB, whose first parent check reads candidate from STEWARD_HISTORY history.
function runFirstParent(history: string, candidate: string): Promise<RanInterface> {
    const root = scratch.directory();
    layCheckout(root);
    return runCommand(verifyProject(stepOf('Tests', 'Test')), {
        arguments: ['verify'],
        directory: root,
        variables: new Map([
            ['STEWARD_EVENT', 'Land'],
            ['STEWARD_BASE', ExampleBaseB],
            ['STEWARD_CANDIDATE', candidate],
            ['STEWARD_HISTORY', history],
        ]),
    });
}

// One history the candidate ExampleBaseA isn't read from: its kind, the exit both call sites end with, and words their
// standard error says beside the candidate.
interface BehindRowInterface {
    readonly name: string;
    readonly kind: HistoryKindType;
    readonly exit: number;
    readonly saying: string;
}

const rows: readonly BehindRowInterface[] = [
    {
        name: 'a repository that lacks it holds the run, NotNow',
        kind: 'Repository',
        exit: 75,
        saying: "the runner's copy of the history is behind it",
    },
    {
        name: 'a repository whose alternate is missing refuses the run',
        kind: 'MissingAlternate',
        exit: 2,
        saying: 'objects/info/alternates names the alternate "../../nowhere/objects", which can\'t be read',
    },
    {
        name: 'a directory that is no repository refuses the run',
        kind: 'NotARepository',
        exit: 2,
        saying: 'from STEWARD_HISTORY',
    },
];

// A repository whose pack directory can't be listed, which needs a process that isn't root.
const unreadableRows: readonly BehindRowInterface[] = [
    {
        name: "a repository whose pack directory can't be read refuses the run",
        kind: 'UnreadablePack',
        exit: 2,
        saying: "the pack directory can't be read: permission denied",
    },
];

// Holds a run to the exit a row names, its standard error naming the candidate and saying the row's words.
function expectBehind(ran: RanInterface, row: BehindRowInterface): void {
    Assert.equal(ran.exit, row.exit, ran.standardError);
    Assert.contains(ran.standardError, ExampleBaseA, ran.standardError);
    Assert.contains(ran.standardError, row.saying, ran.standardError);
}

Test.table("the candidate's tree, from STEWARD_HISTORY", rows, async function(testContext, row) {
    expectBehind((await runCandidateTree(historyOf(testContext, row.kind), ExampleBaseA)).ran, row);
});

Test.table('the first parent check, from STEWARD_HISTORY', rows, async function(testContext, row) {
    expectBehind(await runFirstParent(historyOf(testContext, row.kind), ExampleBaseA), row);
});

Test.table(
    "the candidate's tree, from an unreadable STEWARD_HISTORY",
    UnreadableCaseOptions,
    unreadableRows,
    async function(testContext, row) {
        expectBehind((await runCandidateTree(historyOf(testContext, row.kind), ExampleBaseA)).ran, row);
    },
);

Test.table(
    'the first parent check, from an unreadable STEWARD_HISTORY',
    UnreadableCaseOptions,
    unreadableRows,
    async function(testContext, row) {
        expectBehind(await runFirstParent(historyOf(testContext, row.kind), ExampleBaseA), row);
    },
);

// A history cloned with --reference keeps its commits in the store its alternates name, here a sibling's whole
// objects directory, and answers the candidate's merge onto ExampleBaseB, its tree holding README.md.
function historyThroughAlternate(): { readonly history: string; readonly candidate: string } {
    const history = scratch.directory();
    const gitDirectory = layCheckout(history);
    const reference = NodePath.join(history, 'reference');
    const readme = writeLoose(reference, 'Blob', utf8ToBytes('held by the reference\n'));
    const tree = writeLoose(reference, 'Tree', treeText([{ mode: '100644', name: 'README.md', object: readme }]));
    const candidate = writeLoose(reference, 'Commit', commitTextOfTree(tree, 'Merge', ExampleBaseB, ExampleBaseA));
    writeAlternates(gitDirectory, NodePath.join(reference, 'objects'));
    return { history, candidate };
}

Test.case("a candidate held only through an alternate is copied for the candidate's tree", async function() {
    const through = historyThroughAlternate();
    const copied = await runCandidateTree(through.history, through.candidate);
    Assert.equal(copied.ran.exit, 0, copied.ran.standardError);
    Assert.equal(copied.readme, 'held by the reference\n');
});

Test.case('a candidate held only through an alternate is read for the first parent check', async function() {
    const through = historyThroughAlternate();
    const ran = await runFirstParent(through.history, through.candidate);
    Assert.equal(ran.exit, 0, ran.standardError);
});
