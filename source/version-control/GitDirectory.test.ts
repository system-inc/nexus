// Holds readHead to the commit a checkout has checked out, read from git's own files laid here by hand: a detached
// `HEAD`, a branch through a loose reference or packed-refs, and a linked worktree's .git file; and to undefined, never
// a guess, for anything it can't read whole.

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { layFiles, Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import { readHead } from '@nexus/source/version-control/GitDirectory';

const scratch = new Scratch('git-directory-');

Test.afterAll(function() {
    scratch.remove();
});

const headCommit = 'ab'.repeat(20);
const otherCommit = 'cd'.repeat(20);

// A checkout laid from files, answering its root.
function checkout(files: Readonly<Record<string, string>>): string {
    const root = scratch.directory();
    layFiles(root, files);
    return root;
}

Test.group('readHead names the commit', function() {
    // `HEAD` holding a commit itself is a detached checkout.
    Test.case('of a detached HEAD', function() {
        Assert.equal(readHead(checkout({ '.git/HEAD': `${headCommit}\n` })), headCommit);
    });

    // A branch is read from its loose reference.
    Test.case('of a branch through a loose reference', function() {
        Assert.equal(
            readHead(checkout({ '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': `${headCommit}\n` })),
            headCommit,
        );
    });

    // A branch with no loose reference is read from its line of packed-refs, past the header and other branches.
    Test.case('of a branch through packed-refs', function() {
        const root = checkout({
            '.git/HEAD': 'ref: refs/heads/main\n',
            '.git/packed-refs': `# pack-refs with: peeled fully-peeled sorted\n${otherCommit} refs/heads/other\n${
                headCommit
            } refs/heads/main\n^${otherCommit}\n`,
        });
        Assert.equal(readHead(root), headCommit);
    });

    // A loose reference is newer than packed-refs, so it wins.
    Test.case('of a loose reference over a stale packed one', function() {
        const root = checkout({
            '.git/HEAD': 'ref: refs/heads/main\n',
            '.git/refs/heads/main': `${headCommit}\n`,
            '.git/packed-refs': `${otherCommit} refs/heads/main\n`,
        });
        Assert.equal(readHead(root), headCommit);
    });

    // A symbolic reference that names another is followed to its commit.
    Test.case('through a symbolic reference', function() {
        const root = checkout({
            '.git/HEAD': 'ref: refs/heads/alias\n',
            '.git/refs/heads/alias': 'ref: refs/heads/main\n',
            '.git/refs/heads/main': `${headCommit}\n`,
        });
        Assert.equal(readHead(root), headCommit);
    });

    // A linked worktree's .git file names its own git directory, relative to the root, which keeps its `HEAD`; its
    // commondir names the shared directory the references live in.
    Test.case('of a linked worktree named relatively', function() {
        const root = checkout({
            '.git': 'gitdir: repository/worktrees/side\n',
            'repository/worktrees/side/HEAD': 'ref: refs/heads/side\n',
            'repository/worktrees/side/commondir': '../..\n',
            'repository/refs/heads/side': `${headCommit}\n`,
        });
        Assert.equal(readHead(root), headCommit);
    });

    // The same, with the git directory and the common directory named by their whole paths, and the reference packed.
    Test.case('of a linked worktree named by whole paths', function() {
        const repository = checkout({});
        const worktreeGit = NodePath.join(repository, 'worktrees', 'side');
        layFiles(repository, {
            'worktrees/side/HEAD': 'ref: refs/heads/side\n',
            'worktrees/side/commondir': `${repository}\n`,
            'packed-refs': `${headCommit} refs/heads/side\n`,
        });
        Assert.equal(readHead(checkout({ '.git': `gitdir: ${worktreeGit}\n` })), headCommit);
    });
});

// A checkout readHead can't read whole, and the files it is laid from.
interface UnreadableCheckoutInterface {
    readonly name: string;
    readonly files: Readonly<Record<string, string>>;
}

// Each checkout here can't be read whole, so naming any commit would be a guess.
Test.table<UnreadableCheckoutInterface>(
    'readHead answers undefined',
    [
        { name: 'for a directory that is no checkout', files: {} },
        { name: 'for a .git with no HEAD', files: { '.git/config': '' } },
        { name: 'for a branch with no commit yet', files: { '.git/HEAD': 'ref: refs/heads/main\n' } },
        {
            name: 'for a branch packed-refs does not list',
            files: { '.git/HEAD': 'ref: refs/heads/main\n', '.git/packed-refs': `${headCommit} refs/heads/other\n` },
        },
        { name: 'for a commit in capitals', files: { '.git/HEAD': `${headCommit.toUpperCase()}\n` } },
        { name: 'for a SHA-256 commit', files: { '.git/HEAD': `${'ab'.repeat(32)}\n` } },
        { name: 'for a commit cut short', files: { '.git/HEAD': `${'ab'.repeat(19)}\n` } },
        {
            name: 'for a reference holding no commit',
            files: { '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': 'not a commit\n' },
        },
        {
            name: 'for a reference outside refs/',
            files: { '.git/HEAD': 'ref: HEAD_ELSEWHERE\n', '.git/HEAD_ELSEWHERE': `${headCommit}\n` },
        },
        {
            name: 'for a reference that climbs out of refs/',
            files: { '.git/HEAD': 'ref: refs/../outside\n', '.git/outside': `${headCommit}\n` },
        },
        { name: 'for a .git file naming no gitdir', files: { '.git': 'worktree somewhere\n' } },
        { name: 'for a .git file naming an empty gitdir', files: { '.git': 'gitdir: \n' } },
        {
            name: 'for a .git file naming a directory that is not there',
            files: { '.git': 'gitdir: missing/worktree\n' },
        },
        {
            name: 'for symbolic references that name each other',
            files: {
                '.git/HEAD': 'ref: refs/heads/a\n',
                '.git/refs/heads/a': 'ref: refs/heads/b\n',
                '.git/refs/heads/b': 'ref: refs/heads/a\n',
            },
        },
    ],
    function(testContext, row) {
        Assert.missing(readHead(checkout(row.files)));
    },
);
