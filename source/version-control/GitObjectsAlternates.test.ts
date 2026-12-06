/*
 * Holds the reading of a history's alternates to git's own (gitrepository-layout, objects/info/alternates): a commit
 * held only through an alternate is read and copied, through a relative path, a quoted one, an alternate named twice
 * and an alternate's own alternates, and an alternate that is missing, isn't a directory, can't be read, loops, nests
 * past git's depth, passes the count or sits in a file past its size is refused, naming it as its file spells it and no
 * path on the machine, never read as a history that lacks the commit. Holds a pack directory that can't be listed to
 * the same refusal, and one that isn't there to holding no packs.
 */

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import type { TestContext } from '@nexus/source/testing/Test';
import { Test } from '@nexus/source/testing/Test';
import {
    copyCommitTree,
    makeCopiedTreeWritable,
    readFirstParent,
    repositoryHoldsObject,
} from '@nexus/source/version-control/GitObjects';
import {
    commitText,
    commitTextOfTree,
    ExampleBaseA,
    ExampleBaseB,
    objectName,
    treeText,
    wholeEntry,
    writeLoose,
    writePack,
} from '@nexus/source/version-control/tests/GitFixtures';
import { makeUnreadable, UnreadableCaseOptions } from '@nexus/source/version-control/tests/UnreadableDirectory';

// The merge every history here is read for, on ExampleBaseA.
const mergeText = commitText('Merge', ExampleBaseA);
const mergeName = objectName('Commit', mergeText);

// Writes the alternates file of the objects directory under gitDirectory, holding lines.
function writeAlternates(gitDirectory: string, ...lines: string[]): void {
    Assert.succeeded(
        File.write(NodePath.join(gitDirectory, 'objects', 'info', 'alternates'), `${lines.join('\n')}\n`, {
            createDirectories: true,
        }),
    );
}

// Makes the objects directory of the store at directory, empty.
function makeStore(directory: string): void {
    Assert.succeeded(Directory.create(NodePath.join(directory, 'objects')));
}

// A history at root's `history`, a bare repository whose own objects directory holds nothing, answering its path.
function emptyHistory(root: string): string {
    const history = NodePath.join(root, 'history');
    makeStore(history);
    return history;
}

// What looking for an object in the history throws, failing when it answers instead, held to name no path of root's.
function lookThrows(root: string, look: () => unknown): string {
    const message = errorMessage(Assert.throws(look));
    Assert.true(!message.includes(root), `the message names a path on the machine: ${message}`);
    return message;
}

// One history whose commit only an alternate holds, laid by arrange in root around the history, answering the commit.
interface HeldRowInterface {
    readonly name: string;
    readonly arrange: (root: string, history: string) => string;
}

Test.table<HeldRowInterface>(
    'a commit held only through an alternate is read',
    [
        {
            name: 'a relative path to a loose object, past a comment and a blank line',
            arrange: function(root: string, history: string): string {
                writeAlternates(history, "# the clone's reference", '', '../../other/objects');
                return writeLoose(NodePath.join(root, 'other'), 'Commit', mergeText);
            },
        },
        {
            name: "a quoted path, then an absolute one in the alternate's own file, to a packed object",
            arrange: function(root: string, history: string): string {
                writeAlternates(history, '"../../middle/objects"');
                writeAlternates(NodePath.join(root, 'middle'), NodePath.join(root, 'deep', 'objects'));
                writePack(NodePath.join(root, 'deep'), [wholeEntry('Commit', mergeText)], false);
                return mergeName;
            },
        },
        {
            // Named once more past 63 others, so the 64 a history may hold are reached only when it counts once.
            name: 'an alternate named twice',
            arrange: function(root: string, history: string): string {
                const lines = ['../../other/objects'];
                for(let index = 1; index < 64; index++) {
                    makeStore(NodePath.join(root, `store${String(index)}`));
                    lines.push(`../../store${String(index)}/objects`);
                }
                writeAlternates(history, ...lines, NodePath.join(root, 'other', 'objects'));
                return writeLoose(NodePath.join(root, 'other'), 'Commit', mergeText);
            },
        },
        {
            // Git quotes a path holding a double quote, a backslash or a byte past ASCII, each byte of é in octal.
            name: 'a path quoted with escapes',
            arrange: function(root: string, history: string): string {
                writeAlternates(history, '"../../a \\"quoted\\" \\\\ caf\\303\\251/objects"');
                return writeLoose(NodePath.join(root, 'a "quoted" \\ café'), 'Commit', mergeText);
            },
        },
    ],
    function(testContext, row) {
        const root = testContext.temporaryDirectory();
        const history = emptyHistory(root);
        const commit = row.arrange(root, history);
        Assert.equal(repositoryHoldsObject(history, commit), true);
        Assert.equal(readFirstParent(history, commit), ExampleBaseA);
    },
);

Test.case(
    "a commit held only through an alternate is copied, its tree and files from the alternate's store",
    function(testContext) {
        const root = testContext.temporaryDirectory();
        const history = emptyHistory(root);
        writeAlternates(history, '../../other/objects');
        const other = NodePath.join(root, 'other');
        const readme = writeLoose(other, 'Blob', utf8ToBytes('held elsewhere\n'));
        const tree = writeLoose(other, 'Tree', treeText([{ mode: '100644', name: 'README.md', object: readme }]));
        const commit = writeLoose(other, 'Commit', commitTextOfTree(tree, 'Merge', ExampleBaseA));
        const destination = NodePath.join(root, 'tree');
        testContext.afterTest(function() {
            makeCopiedTreeWritable(destination);
        });
        copyCommitTree(history, commit, destination, {
            bounds: { files: 100, bytes: 1024 * 1024, pathBytes: 4096, depth: 16 },
            foldsCase: false,
        });
        const copied = File.readText(NodePath.join(destination, 'README.md'));
        Assert.succeeded(copied);
        Assert.equal(copied.text, 'held elsewhere\n');
    },
);

// One history whose alternates can't be read whole, laid by arrange in root around the history, and words its refusal
// says.
interface RefusedRowInterface {
    readonly name: string;
    readonly arrange: (root: string, history: string, testContext: TestContext) => void;
    readonly saying: string;
}

// Each look in a history laid by arrange throws, saying the row's words, whether it asks if the history holds a commit
// or reads one.
function expectRefused(testContext: TestContext, row: RefusedRowInterface): void {
    const root = testContext.temporaryDirectory();
    const history = emptyHistory(root);
    row.arrange(root, history, testContext);
    Assert.contains(
        lookThrows(root, () => repositoryHoldsObject(history, ExampleBaseB)),
        row.saying,
    );
    Assert.contains(
        lookThrows(root, () => readFirstParent(history, ExampleBaseB)),
        row.saying,
    );
}

Test.table<RefusedRowInterface>(
    "an alternate that doesn't read is refused",
    [
        {
            name: 'missing',
            arrange: function(_: string, history: string): void {
                writeAlternates(history, '../../nowhere/objects');
            },
            saying: 'objects/info/alternates names the alternate "../../nowhere/objects", which can\'t be read: no such file or directory',
        },
        {
            name: 'not a directory',
            arrange: function(root: string, history: string): void {
                Assert.succeeded(File.write(NodePath.join(root, 'file'), 'objects\n'));
                writeAlternates(history, '../../file');
            },
            saying: 'names the alternate "../../file", which can\'t be read: it isn\'t a directory',
        },
        {
            name: 'a loop',
            arrange: function(root: string, history: string): void {
                writeAlternates(history, '../../other/objects');
                writeAlternates(NodePath.join(root, 'other'), '../../history/objects');
            },
            saying: 'the alternate "../../other/objects"\'s info/alternates names the alternate "../../history/objects", a store it is reached through, so its alternates loop',
        },
        {
            name: 'its own directory',
            arrange: function(_: string, history: string): void {
                writeAlternates(history, '.');
            },
            saying: 'objects/info/alternates names the alternate ".", a store it is reached through',
        },
        {
            name: "past git's depth",
            arrange: function(root: string, history: string): void {
                // The history's own file and six of its alternates' are read, so the seventh alternate is one too deep.
                writeAlternates(history, '../../store1/objects');
                for(let depth = 1; depth <= 6; depth++) {
                    writeAlternates(
                        NodePath.join(root, `store${String(depth)}`),
                        `../../store${String(depth + 1)}/objects`,
                    );
                }
                makeStore(NodePath.join(root, 'store7'));
            },
            saying: 'names the alternate "../../store7/objects", past the 6 alternates deep git reads',
        },
        {
            name: 'past the count',
            arrange: function(root: string, history: string): void {
                const lines: string[] = [];
                for(let index = 0; index <= 64; index++) {
                    makeStore(NodePath.join(root, `store${String(index)}`));
                    lines.push(`../../store${String(index)}/objects`);
                }
                writeAlternates(history, ...lines);
            },
            saying: 'names the alternate "../../store64/objects", past the 64 alternates a history may hold',
        },
        {
            name: 'a file past its size',
            arrange: function(_: string, history: string): void {
                writeAlternates(history, `#${'x'.repeat(64 * 1024)}`);
            },
            saying: "objects/info/alternates can't be read: it holds more than the 65536 bytes it may take",
        },
    ],
    function(testContext, row) {
        expectRefused(testContext, row);
    },
);

Test.table<RefusedRowInterface>(
    "a directory of a store that can't be listed is refused",
    UnreadableCaseOptions,
    [
        {
            name: 'an alternate',
            arrange: function(root: string, history: string, testContext: TestContext): void {
                const directory = NodePath.join(root, 'other', 'objects');
                makeStore(NodePath.join(root, 'other'));
                makeUnreadable(testContext, directory);
                writeAlternates(history, '../../other/objects');
            },
            saying: 'names the alternate "../../other/objects", which can\'t be read: permission denied',
        },
        {
            name: "the history's own pack directory",
            arrange: function(_: string, history: string, testContext: TestContext): void {
                const directory = NodePath.join(history, 'objects', 'pack');
                Assert.succeeded(Directory.create(directory));
                makeUnreadable(testContext, directory);
            },
            saying: "the pack directory can't be read: permission denied",
        },
        {
            name: "an alternate's pack directory",
            arrange: function(root: string, history: string, testContext: TestContext): void {
                const directory = NodePath.join(root, 'other', 'objects', 'pack');
                Assert.succeeded(Directory.create(directory));
                makeUnreadable(testContext, directory);
                writeAlternates(history, '../../other/objects');
            },
            saying: "the pack directory can't be read: permission denied",
        },
    ],
    function(testContext, row) {
        expectRefused(testContext, row);
    },
);

// A store with no pack directory holds no packs, as git's own glob of the indexes answers, so a commit it lacks is
// missing, never refused.
Test.case('a store with no pack directory holds no packs', function(testContext) {
    const history = emptyHistory(testContext.temporaryDirectory());
    Assert.equal(repositoryHoldsObject(history, ExampleBaseB), false);
    Assert.contains(
        errorMessage(Assert.throws(() => readFirstParent(history, ExampleBaseB))),
        'no loose object and no pack holds it',
    );
});
