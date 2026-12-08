// Holds StewardCommandContext.judgedSet to contract/Commands.md's Inputs, wall 4: built from the base with a candidate,
// the set a step judges is the base's names still in the candidate's tree, then the names the candidate adds, none
// twice, so a candidate that drops a test from its own configuration while keeping the file is still judged on it;
// built from the candidate, or with no candidate, it is the set read from the tree judged, as read.

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import { runCommand, stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { decodeJsonOrThrow } from '@nexus/source/structured-text/json/Json';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import { isArray, isString } from '@nexus/source/validation/Guard';
import type { TreeEntryFixtureInterface } from '@nexus/source/version-control/tests/GitFixtures';
import {
    commitTextOfTree,
    ExampleBaseA,
    layCheckout,
    treeText,
    writeLoose,
} from '@nexus/source/version-control/tests/GitFixtures';

const scratch = new Scratch('steward-judged-set-');

Test.afterAll(function() {
    scratch.remove();
});

// The file each tree names its set in, a JSON list of names, as a project's configuration would.
const setFile = 'judged.json';

// Whether value is a list of names.
function isNameList(value: unknown): value is string[] {
    return isArray(value) && value.every(isString);
}

// The set a tree's configuration names, read from its set file.
function readSet(tree: string): string[] {
    const read = File.readText(NodePath.join(tree, setFile));
    if(read.outcome === 'Failure') {
        throw new Error(read.message);
    }
    return decodeJsonOrThrow(read.text, setFile, isNameList);
}

// A checkout at root whose own set file names baseSet, the base's tree, and whose history holds a candidate commit whose
// tree's set file names candidateSet beside a file for each of files, answering the candidate.
function layBaseAndCandidate(
    root: string,
    baseSet: readonly string[],
    candidateSet: readonly string[],
    files: readonly string[],
): string {
    const gitDirectory = layCheckout(root);
    Assert.succeeded(File.write(NodePath.join(root, setFile), JSON.stringify(baseSet)));
    const entries: TreeEntryFixtureInterface[] = [
        {
            mode: '100644',
            name: setFile,
            object: writeLoose(gitDirectory, 'Blob', utf8ToBytes(JSON.stringify(candidateSet))),
        },
        ...files.map((file) => ({
            mode: '100644',
            name: file,
            object: writeLoose(gitDirectory, 'Blob', utf8ToBytes(`// ${file}\n`)),
        })),
    ];
    // A tree lists its entries in git's order, which for files alone is their names' byte order.
    entries.sort((first, second) => (first.name < second.name ? -1 : first.name > second.name ? 1 : 0));
    const tree = writeLoose(gitDirectory, 'Tree', treeText(entries));
    return writeLoose(gitDirectory, 'Commit', commitTextOfTree(tree, 'The candidate'));
}

interface JudgedSetRowInterface {
    readonly name: string;
    readonly builtFrom: 'Base' | 'Candidate';
    // Whether the runner names the candidate, so its tree is copied; without one the tree judged is the checkout.
    readonly withCandidate: boolean;
    readonly baseSet: readonly string[];
    readonly candidateSet: readonly string[];
    // The files the candidate's tree holds beside its set file.
    readonly files: readonly string[];
    readonly judged: readonly string[];
}

const rows: readonly JudgedSetRowInterface[] = [
    {
        name: "judges a test the candidate's configuration drops while its file is still there",
        builtFrom: 'Base',
        withCandidate: true,
        baseSet: ['a.test.ts', 'b.test.ts'],
        candidateSet: ['a.test.ts'],
        files: ['a.test.ts', 'b.test.ts'],
        judged: ['a.test.ts', 'b.test.ts'],
    },
    {
        name: 'leaves out a test the candidate deleted',
        builtFrom: 'Base',
        withCandidate: true,
        baseSet: ['a.test.ts', 'b.test.ts'],
        candidateSet: ['a.test.ts'],
        files: ['a.test.ts'],
        judged: ['a.test.ts'],
    },
    {
        name: 'judges a test the candidate adds',
        builtFrom: 'Base',
        withCandidate: true,
        baseSet: ['a.test.ts'],
        candidateSet: ['a.test.ts', 'c.test.ts'],
        files: ['a.test.ts', 'c.test.ts'],
        judged: ['a.test.ts', 'c.test.ts'],
    },
    {
        name: "keeps the base's order, then the candidate's, and names nothing twice",
        builtFrom: 'Base',
        withCandidate: true,
        baseSet: ['b.test.ts', 'a.test.ts', 'b.test.ts'],
        candidateSet: ['d.test.ts', 'a.test.ts', 'c.test.ts', 'd.test.ts'],
        files: ['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts'],
        judged: ['b.test.ts', 'a.test.ts', 'd.test.ts', 'c.test.ts'],
    },
    {
        name: "built from the candidate, judges the candidate's set alone",
        builtFrom: 'Candidate',
        withCandidate: true,
        baseSet: ['a.test.ts', 'b.test.ts'],
        candidateSet: ['a.test.ts'],
        files: ['a.test.ts', 'b.test.ts'],
        judged: ['a.test.ts'],
    },
    {
        name: "built from the base with no candidate, judges the checkout's set as read",
        builtFrom: 'Base',
        withCandidate: false,
        baseSet: ['b.test.ts', 'a.test.ts', 'b.test.ts'],
        candidateSet: ['a.test.ts'],
        files: ['a.test.ts'],
        judged: ['b.test.ts', 'a.test.ts', 'b.test.ts'],
    },
];

Test.table('the set a step judges', rows, async function(_, row) {
    const root = scratch.directory();
    const candidate = layBaseAndCandidate(root, row.baseSet, row.candidateSet, row.files);
    let judged: string[] = [];
    const variables = new Map([
        ['STEWARD_BUILT_FROM', row.builtFrom],
        ['STEWARD_BASE', ExampleBaseA],
    ]);
    if(row.withCandidate) {
        variables.set('STEWARD_CANDIDATE', candidate);
    }
    const ran = await runCommand(
        verifyProject(
            stepOf('Tests', 'Test', function(context: StewardCommandContext) {
                judged = context.judgedSet(readSet);
                return Promise.resolve(undefined);
            }),
        ),
        {
            arguments: ['verify'],
            directory: root,
            variables,
            temporaryDirectory: scratch.directory(),
        },
    );
    Assert.equal(ran.exit, 0, ran.standardError);
    Assert.equal(judged, row.judged);
});
