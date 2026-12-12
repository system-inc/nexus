/*
 * Holds readFirstParent to the first parent of a commit read from git's own object files laid here by hand: loose,
 * packed whole, and packed as a chain of both kinds of delta, through an index with small offsets and one with large;
 * and to an error that names no path on the machine, never a first parent, for anything it can't read whole. Holds
 * readPathEntry to the entry a commit's tree holds at a path, through the trees between, and to none where it holds
 * nothing. Holds copyCommitTree to a tree copied whole and read-only, its links copied as links and never followed, each
 * submodule copied from a store the history holds, and to a refusal in words for a path that would reach out of the
 * tree, case twins on a disk that folds case, each bound passed, and a gitlink whose commit isn't there.
 */

// Dependencies - Nexus
import { concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Hash } from '@nexus/source/encoding/hashing/Hash';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { runWithFileSystem } from '@nexus/source/file-system/FileSystem';
import { fileSystemMemoryAdapter } from '@nexus/source/file-system/FileSystemMemoryAdapter';
import { Path } from '@nexus/source/file-system/Path';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import type { TreeCopyBoundsInterface } from '@nexus/source/version-control/GitObjects';
import {
    copyCommitTree,
    GitlinkMode,
    makeCopiedTreeWritable,
    readBlob,
    readFirstParent,
    readPathEntry,
} from '@nexus/source/version-control/GitObjects';
import type { PackEntryType } from '@nexus/source/version-control/tests/GitFixtures';
import {
    commitText,
    commitTextOfTree,
    deltaOf,
    deltaSize,
    ExampleBaseA,
    ExampleBaseB,
    looseHeader,
    objectName,
    treeText,
    wholeEntry,
    writeLoose,
    writeLooseAs,
    writePack,
} from '@nexus/source/version-control/tests/GitFixtures';

const scratch = new Scratch('git-objects-');

Test.afterAll(function() {
    // A copied tree is read-only, so it is given its write permission back before it can be removed.
    makeCopiedTreeWritable(scratch.root);
    scratch.remove();
});

// How many bytes a commit's tree line takes, which every commit here opens with, so a delta copies it and inserts the
// rest.
const treeLine = 'tree '.length + 40 + 1;

// The sha1 of bytes, as bytes.
function sha1(bytes: Uint8Array): Uint8Array {
    return Hash.digestBytes(bytes, { algorithm: 'Sha1' });
}

// Bytes deflate can't shrink, so an entry holding them keeps its size in a pack.
function incompressible(size: number): Uint8Array {
    const blocks: Uint8Array[] = [];
    let block = sha1(utf8ToBytes('incompressible'));
    for(let length = 0; length < size; length += block.length) {
        blocks.push(block);
        block = sha1(block);
    }
    return concatenateBytes(blocks).subarray(0, size);
}

// Reading commit's first parent throws, saying each of words and naming no path on the machine.
function expectUnreadable(gitDirectory: string, commit: string, ...words: string[]): void {
    let message: string;
    try {
        const parent = readFirstParent(gitDirectory, commit);
        message = `answered the first parent ${String(parent)}`;
    }
    catch(error) {
        message = error instanceof Error ? error.message : String(error);
    }
    for(const said of words) {
        Assert.contains(message, said, `the message is ${message}, not saying ${said}`);
    }
    Assert.true(!message.includes(gitDirectory), `the message names the git directory: ${message}`);
    Assert.true(!message.includes(scratch.root), `the message names the scratch directory: ${message}`);
}

Test.case('reads a loose blob under the object name computed by Git', function() {
    const directory = scratch.directory();
    const content = utf8ToBytes('café\n');
    // git hash-object --stdin over these six UTF-8 bytes, including the final line feed.
    const expected = '572eb43fe8e34fb87d01c69e01151ff696022924';
    Assert.equal(writeLoose(directory, 'Blob', content), expected);
    Assert.equal(readBlob(directory, expected), content);
});

Test.case('reads the objects through the file system in effect, as one held in memory', function() {
    const gitDirectory = '/memory/repository/.git';

    const read = runWithFileSystem(fileSystemMemoryAdapter(), function() {
        const merge = writeLoose(gitDirectory, 'Commit', commitText('Merge', ExampleBaseA, ExampleBaseB));
        const blob = writeLoose(gitDirectory, 'Blob', utf8ToBytes('held in memory\n'));
        return { parent: readFirstParent(gitDirectory, merge), blob: readBlob(gitDirectory, blob) };
    });

    Assert.equal(read, { parent: ExampleBaseA, blob: utf8ToBytes('held in memory\n') });
    Assert.true(File.missing(gitDirectory));
});

Test.group('readFirstParent reads', function() {
    // A merge's first parent is the first of its two, and a commit with no parent answers none.
    Test.case('a loose commit', function() {
        const gitDirectory = scratch.directory();
        const merge = writeLoose(gitDirectory, 'Commit', commitText('Merge', ExampleBaseA, ExampleBaseB));
        const root = writeLoose(gitDirectory, 'Commit', commitText('The first commit'));
        Assert.equal(readFirstParent(gitDirectory, merge), ExampleBaseA);
        Assert.missing(readFirstParent(gitDirectory, root));
    });

    // One commit whole, one an offset delta of it laid past a blob that puts its base more than one byte's distance
    // back, and one a reference delta of that delta, so a chain of both kinds is followed, through an index with small
    // offsets and one with large.
    Test.table(
        'packed commits through an index',
        [
            { name: 'small offsets', largeOffsets: false },
            { name: 'large offsets', largeOffsets: true },
        ],
        function(testContext, row) {
            const whole = commitText('Whole', ExampleBaseA);
            const blob = incompressible(600);
            const byOffset = commitText('Whole, as an offset delta', ExampleBaseB);
            const byReference = commitText('Whole, as a reference delta', ExampleBaseA, ExampleBaseB);
            const entries: PackEntryType[] = [
                wholeEntry('Commit', whole),
                wholeEntry('Blob', blob),
                {
                    type: 'OffsetDelta',
                    name: objectName('Commit', byOffset),
                    delta: deltaOf(whole, byOffset, treeLine),
                    offsetBase: 0,
                },
                {
                    type: 'ReferenceDelta',
                    name: objectName('Commit', byReference),
                    delta: deltaOf(byOffset, byReference, treeLine),
                    referenceBase: objectName('Commit', byOffset),
                },
            ];
            const gitDirectory = scratch.directory();
            writePack(gitDirectory, entries, row.largeOffsets);
            Assert.equal(readFirstParent(gitDirectory, objectName('Commit', whole)), ExampleBaseA);
            Assert.equal(readFirstParent(gitDirectory, objectName('Commit', byOffset)), ExampleBaseB);
            Assert.equal(readFirstParent(gitDirectory, objectName('Commit', byReference)), ExampleBaseA);
            expectUnreadable(gitDirectory, objectName('Blob', blob), 'is a blob');
        },
    );

    // A linked worktree's git directory holds no objects of its own: they are its repository's, which commondir names.
    Test.case("a linked worktree's objects", function() {
        const repository = scratch.directory();
        const merge = writeLoose(repository, 'Commit', commitText('Merge', ExampleBaseA));
        const worktree = Path.join(repository, 'worktrees', 'side');
        Assert.succeeded(Directory.create(worktree));
        Assert.succeeded(File.write(Path.join(worktree, 'commondir'), '../..\n'));
        Assert.equal(readFirstParent(worktree, merge), ExampleBaseA);
    });
});

// One history a reader can't read whole: what its error says, and how it is laid, answering the commit to read.
interface UnreadableCaseInterface {
    readonly name: string;
    readonly words: string;
    readonly lay: (gitDirectory: string) => string;
}

// The merge each refused history is laid around, and its name.
const mergeText = commitText('Merge', ExampleBaseA);
const mergeName = objectName('Commit', mergeText);

// Each history here can't be read whole, so any first parent would be a guess: a commit that isn't there, an
// object that isn't a commit, content that isn't what its name says, a loose file or a pack that doesn't read,
// and a chain of deltas that loops or ends in a base that isn't there.
Test.table<UnreadableCaseInterface>(
    'readFirstParent refuses',
    [
        {
            name: 'a commit that is not there',
            words: 'no loose object and no pack holds it',
            lay: function(gitDirectory: string): string {
                writeLoose(gitDirectory, 'Commit', commitText('Another'));
                return mergeName;
            },
        },
        {
            name: 'an object that is not a commit',
            words: 'is a blob',
            lay: function(gitDirectory: string): string {
                return writeLoose(gitDirectory, 'Blob', utf8ToBytes('hello\n'));
            },
        },
        {
            name: "content that is another object's",
            words: 'holds content whose name is',
            lay: function(gitDirectory: string): string {
                const other = commitText('Another', ExampleBaseB);
                writeLooseAs(gitDirectory, mergeName, looseHeader('Commit', other.length), other);
                return mergeName;
            },
        },
        {
            name: 'a loose file whose size disagrees',
            words: 'says 1 bytes',
            lay: function(gitDirectory: string): string {
                writeLooseAs(gitDirectory, mergeName, utf8ToBytes('commit 1\0'), mergeText);
                return mergeName;
            },
        },
        {
            name: 'a loose file that is not deflated',
            words: "isn't deflated",
            lay: function(gitDirectory: string): string {
                const path = Path.join(gitDirectory, 'objects', mergeName.slice(0, 2), mergeName.slice(2));
                Assert.succeeded(File.write(path, 'plain text', { createDirectories: true }));
                return mergeName;
            },
        },
        {
            name: "content that is not a commit's",
            words: "doesn't start with its tree",
            lay: function(gitDirectory: string): string {
                return writeLoose(gitDirectory, 'Commit', utf8ToBytes(`parent ${ExampleBaseA}\n\nNo tree\n`));
            },
        },
        {
            name: 'a pack index of another version',
            words: "isn't a pack index of version 2",
            lay: function(gitDirectory: string): string {
                const indexPath = writePack(gitDirectory, [wholeEntry('Commit', mergeText)], false);
                const index = new Uint8Array(requireSuccessOutcome(File.readBytes(indexPath)).bytes);
                new DataView(index.buffer, index.byteOffset, index.byteLength).setUint32(4, 3);
                Assert.succeeded(File.write(indexPath, index));
                return mergeName;
            },
        },
        {
            name: 'a reference delta of itself',
            words: 'deeper than',
            lay: function(gitDirectory: string): string {
                writePack(
                    gitDirectory,
                    [
                        {
                            type: 'ReferenceDelta',
                            name: mergeName,
                            delta: deltaOf(mergeText, mergeText, treeLine),
                            referenceBase: mergeName,
                        },
                    ],
                    false,
                );
                return mergeName;
            },
        },
        {
            name: 'an offset delta of itself',
            words: 'which is no earlier entry',
            lay: function(gitDirectory: string): string {
                writePack(
                    gitDirectory,
                    [
                        {
                            type: 'OffsetDelta',
                            name: mergeName,
                            delta: deltaOf(mergeText, mergeText, treeLine),
                            offsetBase: 0,
                            distance: 0,
                        },
                    ],
                    false,
                );
                return mergeName;
            },
        },
        {
            name: 'a delta of a base that is not there',
            words: 'the base ',
            lay: function(gitDirectory: string): string {
                writePack(
                    gitDirectory,
                    [
                        {
                            type: 'ReferenceDelta',
                            name: mergeName,
                            delta: deltaOf(mergeText, mergeText, treeLine),
                            referenceBase: ExampleBaseB,
                        },
                    ],
                    false,
                );
                return mergeName;
            },
        },
    ],
    function(testContext, row) {
        const gitDirectory = scratch.directory();
        expectUnreadable(gitDirectory, row.lay(gitDirectory), row.words);
    },
);

// The blob each delta here is laid against, and its name.
const base = utf8ToBytes('0123456789');
const baseName = objectName('Blob', base);

Test.group('a delta', function() {
    // Lays base as a loose blob and a pack whose one entry is delta of it, standing for target's name, answering the
    // git directory.
    function layDelta(delta: Uint8Array, target: Uint8Array): string {
        const gitDirectory = scratch.directory();
        writeLoose(gitDirectory, 'Blob', base);
        writePack(
            gitDirectory,
            [{ type: 'ReferenceDelta', name: objectName('Blob', target), delta, referenceBase: baseName }],
            false,
        );
        return gitDirectory;
    }

    // A delta that copies and inserts builds its target, a blob, which reads whole and is refused only for not
    // being a commit.
    Test.case('that copies and inserts builds its target', function() {
        const target = utf8ToBytes('01234abc');
        expectUnreadable(layDelta(deltaOf(base, target, 5), target), objectName('Blob', target), 'is a blob');
    });

    // A delta that reaches past its base, builds other than the size it says, or holds the reserved instruction is
    // refused while it is applied, before anything it built is named.
    Test.table(
        'is refused',
        [
            {
                name: 'whose base size disagrees',
                delta: concatenateBytes([deltaSize(9), deltaSize(1), new Uint8Array([1, 0x61])]),
                words: 'base of 9 bytes',
            },
            {
                name: 'that copies past its base',
                delta: concatenateBytes([deltaSize(10), deltaSize(20), new Uint8Array([0x80 | 0x01 | 0x10, 5, 10])]),
                words: 'reaches past its base',
            },
            {
                name: 'that builds short',
                delta: concatenateBytes([deltaSize(10), deltaSize(3), new Uint8Array([1, 0x61])]),
                words: 'says 3 bytes and builds 1',
            },
            {
                name: 'that inserts past its size',
                delta: concatenateBytes([deltaSize(10), deltaSize(1), new Uint8Array([2, 0x61, 0x62])]),
                words: 'builds past the size',
            },
            {
                name: 'that holds the reserved instruction',
                delta: concatenateBytes([deltaSize(10), deltaSize(1), new Uint8Array([0])]),
                words: 'reserves',
            },
            { name: 'that is cut off', delta: deltaSize(10), words: 'cut off' },
        ],
        function(testContext, row) {
            const target = utf8ToBytes('anything');
            expectUnreadable(
                layDelta(row.delta, target),
                objectName('Blob', target),
                'a delta of its chain: ',
                row.words,
            );
        },
    );
});

Test.group('readPathEntry reads', function() {
    // A commit whose tree holds a file and a directory holding a submodule's gitlink, each read by its path.
    function layCommit(): { readonly gitDirectory: string; readonly commit: string; readonly blob: string } {
        const gitDirectory = scratch.directory();
        const blob = writeLoose(gitDirectory, 'Blob', utf8ToBytes('hello\n'));
        const inner = writeLoose(
            gitDirectory,
            'Tree',
            treeText([{ mode: GitlinkMode, name: 'structure', object: ExampleBaseA }]),
        );
        const tree = writeLoose(
            gitDirectory,
            'Tree',
            treeText([
                { mode: '100644', name: 'README.md', object: blob },
                { mode: '40000', name: 'libraries', object: inner },
            ]),
        );
        const commit = writeLoose(gitDirectory, 'Commit', commitTextOfTree(tree, 'Lay a submodule'));
        return { gitDirectory, commit, blob };
    }

    Test.case('a gitlink under a directory, and a file at the root', function() {
        const laid = layCommit();
        Assert.equal(readPathEntry(laid.gitDirectory, laid.commit, 'libraries/structure'), {
            mode: GitlinkMode,
            name: 'structure',
            object: ExampleBaseA,
        });
        Assert.equal(readPathEntry(laid.gitDirectory, laid.commit, 'README.md'), {
            mode: '100644',
            name: 'README.md',
            object: laid.blob,
        });
    });

    // A path its tree holds nothing at, or that goes on past a file, answers none rather than a guess.
    Test.case('none where the tree holds nothing', function() {
        const laid = layCommit();
        Assert.missing(readPathEntry(laid.gitDirectory, laid.commit, 'libraries/nexus'));
        Assert.missing(readPathEntry(laid.gitDirectory, laid.commit, 'README.md/inside'));
        Assert.missing(readPathEntry(laid.gitDirectory, laid.commit, 'vendor'));
    });

    // A commit asked for that is another kind, and a tree cut off in an entry, are refused rather than read.
    Test.case('nothing from a blob asked as a commit, or a tree cut off', function() {
        const laid = layCommit();
        Assert.throws(() => readPathEntry(laid.gitDirectory, laid.blob, 'README.md'), {
            message: /a commit was asked for/u,
        });
        const cutTree = writeLoose(laid.gitDirectory, 'Tree', utf8ToBytes('100644 README.md\0abc'));
        const cutCommit = writeLoose(laid.gitDirectory, 'Commit', commitTextOfTree(cutTree, 'A cut tree'));
        Assert.throws(() => readPathEntry(laid.gitDirectory, cutCommit, 'README.md'), {
            message: /is cut off in an entry/u,
        });
    });
});

// Bounds wide enough for every tree copied here, which a test narrows to one past what its tree holds.
const wideBounds: TreeCopyBoundsInterface = { files: 100, bytes: 1024 * 1024, pathBytes: 4096, depth: 16 };

// One entry of a tree laid here: its mode, its name, and the object it names.
interface LaidEntryInterface {
    readonly mode: string;
    readonly name: string;
    readonly object: string;
}

// Lays a commit whose tree holds entries, in the history at gitDirectory, answering the commit.
function commitOfEntries(gitDirectory: string, entries: readonly LaidEntryInterface[]): string {
    const tree = writeLoose(gitDirectory, 'Tree', treeText(entries));
    return writeLoose(gitDirectory, 'Commit', commitTextOfTree(tree, 'Lay a tree'));
}

// A blob of text in the history at gitDirectory, answering its name.
function blobOf(gitDirectory: string, text: string): string {
    return writeLoose(gitDirectory, 'Blob', utf8ToBytes(text));
}

// The permission bits of what is at path, its link not followed.
function permissionsOf(path: string): number {
    return requireSuccessOutcome(File.status(path, { followSymbolicLinks: false })).permissions & 0o777;
}

// Copying commit throws, saying each of words and naming no path on the machine, and answers the directory the tree
// was to be copied in.
function expectRefused(
    gitDirectory: string,
    commit: string,
    bounds: TreeCopyBoundsInterface,
    foldsCase: boolean,
    ...words: string[]
): string {
    const holder = scratch.directory();
    const destination = Path.join(holder, 'tree');
    const thrown = Assert.throws(function() {
        copyCommitTree(gitDirectory, commit, destination, { bounds, foldsCase });
    });
    const message = thrown instanceof Error ? thrown.message : String(thrown);
    for(const said of words) {
        Assert.contains(message, said, `the message is ${message}, not saying ${said}`);
    }
    Assert.true(!message.includes(scratch.root), `the message names the scratch directory: ${message}`);
    return holder;
}

Test.group('copyCommitTree copies', function() {
    // Every kind of entry, copied as its mode says: the bytes as the history holds them, a link pointing where its blob
    // says even out of the tree, with nothing copied at its target, and nothing writable, an executable still runnable.
    Test.case('a file, an executable, links and a directory, none of them writable', function() {
        const gitDirectory = scratch.directory();
        const readme = blobOf(gitDirectory, 'hello\n');
        const inner = writeLoose(
            gitDirectory,
            'Tree',
            treeText([{ mode: '100644', name: 'inner.txt', object: readme }]),
        );
        const commit = commitOfEntries(gitDirectory, [
            { mode: '100644', name: 'README.md', object: readme },
            { mode: '120000', name: 'inward', object: blobOf(gitDirectory, 'README.md') },
            { mode: '40000', name: 'nested', object: inner },
            { mode: '120000', name: 'outward', object: blobOf(gitDirectory, '../outside/secret') },
            { mode: '100755', name: 'run.sh', object: blobOf(gitDirectory, '#!/bin/sh\necho laid\n') },
        ]);
        const holder = scratch.directory();
        const destination = Path.join(holder, 'tree');
        copyCommitTree(gitDirectory, commit, destination, { bounds: wideBounds, foldsCase: false });

        Assert.equal(requireSuccessOutcome(File.readText(Path.join(destination, 'README.md'))).text, 'hello\n');
        Assert.equal(
            requireSuccessOutcome(File.readText(Path.join(destination, 'nested', 'inner.txt'))).text,
            'hello\n',
        );
        Assert.equal(
            requireSuccessOutcome(File.readSymbolicLink(Path.join(destination, 'inward'))).target,
            'README.md',
        );
        Assert.equal(
            requireSuccessOutcome(File.readSymbolicLink(Path.join(destination, 'outward'))).target,
            '../outside/secret',
        );
        Assert.true(!File.exists(Path.join(holder, 'outside')), 'something was copied out of the tree');

        Assert.equal(permissionsOf(destination), 0o555);
        Assert.equal(permissionsOf(Path.join(destination, 'nested')), 0o555);
        Assert.equal(permissionsOf(Path.join(destination, 'README.md')), 0o444);
        Assert.equal(permissionsOf(Path.join(destination, 'nested', 'inner.txt')), 0o444);
        Assert.equal(permissionsOf(Path.join(destination, 'run.sh')), 0o555);
        Assert.failed(File.write(Path.join(destination, 'README.md'), 'changed'), {
            message: /permission denied/u,
        });
        Assert.failed(File.write(Path.join(destination, 'nested', 'new.txt'), 'added'), {
            message: /permission denied/u,
        });
    });

    // A submodule's gitlink pins a commit whose objects git keeps in the history's own store or in the submodule's
    // repository under modules, by its name, a nested one under its parent's; each is copied at its gitlink.
    Test.case('each submodule at its gitlink, from whichever store holds it', function() {
        const gitDirectory = scratch.directory();
        // The library's repository is kept under modules/libraries/library, and the one nested in it under that one's
        // own modules, as git keeps a submodule named libraries/library.
        const library = Path.join(gitDirectory, 'modules', 'libraries', 'library');
        const nested = Path.join(library, 'modules', 'deep');
        for(const repository of [library, nested]) {
            Assert.succeeded(Directory.create(Path.join(repository, 'objects')));
            Assert.succeeded(File.write(Path.join(repository, 'HEAD'), 'ref: refs/heads/main\n'));
        }
        const deepCommit = commitOfEntries(nested, [
            { mode: '100644', name: 'deep.txt', object: blobOf(nested, 'deep\n') },
        ]);
        const libraryCommit = commitOfEntries(library, [
            { mode: '100644', name: 'library.txt', object: blobOf(library, 'library\n') },
            { mode: GitlinkMode, name: 'deep', object: deepCommit },
        ]);
        const ownCommit = commitOfEntries(gitDirectory, [
            { mode: '100644', name: 'own.txt', object: blobOf(gitDirectory, 'own\n') },
        ]);
        const libraries = writeLoose(
            gitDirectory,
            'Tree',
            treeText([{ mode: GitlinkMode, name: 'library', object: libraryCommit }]),
        );
        const commit = commitOfEntries(gitDirectory, [
            { mode: '40000', name: 'libraries', object: libraries },
            { mode: GitlinkMode, name: 'own', object: ownCommit },
        ]);
        const destination = Path.join(scratch.directory(), 'tree');
        copyCommitTree(gitDirectory, commit, destination, { bounds: wideBounds, foldsCase: false });
        const read = function(...parts: string[]): string {
            return requireSuccessOutcome(File.readText(Path.join(destination, ...parts))).text;
        };
        Assert.equal(read('own', 'own.txt'), 'own\n');
        Assert.equal(read('libraries', 'library', 'library.txt'), 'library\n');
        Assert.equal(read('libraries', 'library', 'deep', 'deep.txt'), 'deep\n');
        Assert.equal(permissionsOf(Path.join(destination, 'libraries', 'library', 'deep')), 0o555);
    });

    // A linked worktree keeps its submodules' repositories under its own git directory's modules, while its commits
    // are in the repository its commondir names, whose modules may not be there at all.
    Test.case("a submodule kept under a linked worktree's own git directory", function() {
        const repository = scratch.directory();
        Assert.succeeded(Directory.create(Path.join(repository, 'objects')));
        const worktree = Path.join(repository, 'worktrees', 'side');
        Assert.succeeded(Directory.create(worktree));
        Assert.succeeded(File.write(Path.join(worktree, 'commondir'), '../..\n'));
        const library = Path.join(worktree, 'modules', 'library');
        Assert.succeeded(Directory.create(Path.join(library, 'objects')));
        Assert.succeeded(File.write(Path.join(library, 'HEAD'), 'ref: refs/heads/main\n'));
        const libraryCommit = commitOfEntries(library, [
            { mode: '100644', name: 'library.txt', object: blobOf(library, 'library\n') },
        ]);
        const commit = commitOfEntries(repository, [{ mode: GitlinkMode, name: 'library', object: libraryCommit }]);
        const destination = Path.join(scratch.directory(), 'tree');
        copyCommitTree(worktree, commit, destination, { bounds: wideBounds, foldsCase: false });
        Assert.equal(
            requireSuccessOutcome(File.readText(Path.join(destination, 'library', 'library.txt'))).text,
            'library\n',
        );
    });
});

Test.group('copyCommitTree refuses', function() {
    // A name a tree should never hold, which would copy a path out of the tree or one git itself never checks out, is
    // refused by its path, and nothing is copied where it points.
    Test.table(
        'a path that reaches out of the tree',
        [
            { name: 'a .. part', entry: '..', words: ['".."', 'has a .. part'] },
            { name: 'a .. part inside a name', entry: '../escaped', words: ['"../escaped"', 'has a .. part'] },
            { name: 'an absolute path', entry: '/escaped', words: ['"/escaped"', 'is absolute'] },
            { name: 'a name holding a slash', entry: 'a/b', words: ['"a/b"', "isn't one part of a path"] },
            { name: '.git', entry: '.git', words: ['".git"', 'names .git'] },
        ],
        function(testContext, row) {
            const gitDirectory = scratch.directory();
            const commit = commitOfEntries(gitDirectory, [
                { mode: '100644', name: row.entry, object: blobOf(gitDirectory, 'escaped\n') },
            ]);
            const holder = expectRefused(gitDirectory, commit, wideBounds, false, ...row.words);
            Assert.true(!File.exists(Path.join(holder, 'escaped')), 'a file was copied out of the tree');
        },
    );

    // On a disk that folds case, two names that differ only in case would land on one path, so both are named.
    Test.case('case twins on a disk that folds case', function() {
        const gitDirectory = scratch.directory();
        const inner = writeLoose(
            gitDirectory,
            'Tree',
            treeText([
                { mode: '100644', name: 'README.md', object: blobOf(gitDirectory, 'upper\n') },
                { mode: '100644', name: 'readme.md', object: blobOf(gitDirectory, 'lower\n') },
            ]),
        );
        const commit = commitOfEntries(gitDirectory, [{ mode: '40000', name: 'documents', object: inner }]);
        expectRefused(
            gitDirectory,
            commit,
            wideBounds,
            true,
            '"documents/README.md"',
            '"documents/readme.md"',
            'differ only in case',
        );
    });

    // Each bound, narrowed to one past a tiny tree, refuses it naming the bound.
    Test.table(
        'a tree past a bound',
        [
            { name: 'files', bounds: { ...wideBounds, files: 2 }, words: ['more than 2 files'] },
            { name: 'bytes', bounds: { ...wideBounds, bytes: 8 }, words: ['more than 8 bytes'] },
            {
                name: 'path bytes',
                bounds: { ...wideBounds, pathBytes: 10 },
                words: ['"directory/a.txt"', 'past the bound of 10 bytes'],
            },
            {
                name: 'depth',
                bounds: { ...wideBounds, depth: 1 },
                words: ['"directory/deeper"', 'past the bound of 1'],
            },
        ],
        function(testContext, row) {
            const gitDirectory = scratch.directory();
            const five = blobOf(gitDirectory, 'five\n');
            const deeper = writeLoose(
                gitDirectory,
                'Tree',
                treeText([{ mode: '100644', name: 'b.txt', object: five }]),
            );
            const directory = writeLoose(
                gitDirectory,
                'Tree',
                treeText([
                    { mode: '100644', name: 'a.txt', object: five },
                    { mode: '40000', name: 'deeper', object: deeper },
                ]),
            );
            const commit = commitOfEntries(gitDirectory, [{ mode: '40000', name: 'directory', object: directory }]);
            expectRefused(gitDirectory, commit, row.bounds, false, ...row.words);
        },
    );

    // A gitlink whose commit no store of the history holds names the submodule and the commit, and nothing is fetched.
    Test.case("a gitlink whose commit the history doesn't hold", function() {
        const gitDirectory = scratch.directory();
        const commit = commitOfEntries(gitDirectory, [{ mode: GitlinkMode, name: 'vendor', object: ExampleBaseA }]);
        expectRefused(
            gitDirectory,
            commit,
            wideBounds,
            false,
            '"vendor"',
            ExampleBaseA,
            "the history doesn't hold",
            'never fetches',
        );
    });

    // A commit the history doesn't hold names it, and an entry of a mode git never writes names the mode.
    Test.case('a commit not held, and a mode git never writes', function() {
        const gitDirectory = scratch.directory();
        expectRefused(gitDirectory, ExampleBaseB, wideBounds, false, ExampleBaseB, "isn't in the history");
        const odd = commitOfEntries(gitDirectory, [
            { mode: '100600', name: 'odd', object: blobOf(gitDirectory, 'odd\n') },
        ]);
        expectRefused(gitDirectory, odd, wideBounds, false, '"odd"', 'the mode 100600');
    });
});
