// Holds Path and PortablePath to the answer each gives, on the paths of a macOS or Linux machine, where the house runs:
// joining, the parts of a name, absolute and relative, containment, portable keys, `~`, the module's own files and glob.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path, PortablePath } from '@nexus/source/file-system/Path';
import { Test } from '@nexus/source/testing/Test';

Test.group('separator', function() {
    Test.case("is this machine's for Path and always '/' for PortablePath", function() {
        // The tests run on macOS and Linux, whose separator is '/'.
        Assert.equal(Path.separator, '/');
        Assert.equal(PortablePath.separator, '/');
    });

    Test.case('separates directories in the machine search path', function() {
        Assert.equal(Path.listSeparator, process.platform === 'win32' ? ';' : ':');
    });

    Test.case('is what join puts between names', function() {
        Assert.equal(Path.join('a', 'b'), `a${Path.separator}b`);
        Assert.equal(PortablePath.join('a', 'b'), `a${PortablePath.separator}b`);
    });
});

Test.group('Path.join', function() {
    Test.case('joins segments and normalizes what they make', function() {
        Assert.equal(Path.join('/projects', 'ahra', 'modules/os', '..', 'data'), '/projects/ahra/modules/data');
    });

    Test.case('skips an empty segment after the first', function() {
        Assert.equal(Path.join('/projects', '', 'ahra'), '/projects/ahra');
    });

    Test.case('refuses an empty first segment, which would make a relative path of a missing root', function() {
        Assert.throws(() => Path.join('', 'Library'), { name: 'RangeError', message: /Path\.join/u });
    });
});

Test.group('the parts of a name', function() {
    Test.table(
        'answers each part as the name is written',
        [
            {
                name: 'a file',
                path: '/photos/Beach.JPG',
                directory: '/photos',
                base: 'Beach.JPG',
                stem: 'Beach',
                extension: '.JPG',
            },
            {
                name: 'two extensions',
                path: 'backups/day.tar.gz',
                directory: 'backups',
                base: 'day.tar.gz',
                stem: 'day.tar',
                extension: '.gz',
            },
            {
                name: 'a dot file',
                path: '/home/.bashrc',
                directory: '/home',
                base: '.bashrc',
                stem: '.bashrc',
                extension: '',
            },
            {
                name: 'no extension',
                path: '/usr/bin/git',
                directory: '/usr/bin',
                base: 'git',
                stem: 'git',
                extension: '',
            },
            {
                name: 'a trailing separator',
                path: '/projects/ahra/',
                directory: '/projects',
                base: 'ahra',
                stem: 'ahra',
                extension: '',
            },
            {
                name: 'a bare name',
                path: 'notes.md',
                directory: '.',
                base: 'notes.md',
                stem: 'notes',
                extension: '.md',
            },
        ],
        function(testContext, row) {
            Assert.equal(Path.directory(row.path), row.directory);
            Assert.equal(Path.name(row.path), row.base);
            Assert.equal(Path.stem(row.path), row.stem);
            Assert.equal(Path.extension(row.path), row.extension);
            Assert.equal(`${Path.stem(row.path)}${Path.extension(row.path)}`, Path.name(row.path));
        },
    );

    Test.case('refuses an empty path', function() {
        Assert.throws(() => Path.name(''), { name: 'RangeError', message: /Path\.name/u });
    });
});

Test.group('Path.absolute', function() {
    Test.case('joins a relative path onto its base', function() {
        Assert.equal(
            Path.absolute('reports/../June.pdf', '/Users/someone/Documents'),
            '/Users/someone/Documents/June.pdf',
        );
    });

    Test.case('keeps an absolute path where it points, normalized and with no trailing separator', function() {
        Assert.equal(Path.absolute('/tmp/./scratch/', '/Users/someone'), '/tmp/scratch');
    });

    Test.case('refuses a base that is not absolute, which would leave the answer to the working directory', function() {
        Assert.throws(() => Path.absolute('June.pdf', 'Documents'), { name: 'RangeError', message: /base/u });
    });

    Test.case('tells an absolute path from a relative one', function() {
        Assert.true(Path.isAbsolute('/etc/hosts'));
        Assert.false(Path.isAbsolute('etc/hosts'));
    });
});

Test.group('Path.relative', function() {
    Test.case('answers the way from the root to the path', function() {
        Assert.equal(Path.relative('/projects/ahra/modules/os', '/projects/ahra'), 'modules/os');
        Assert.equal(Path.relative('/projects/phi', '/projects/ahra'), '../phi');
    });

    Test.case('answers a dot for the root itself, never an empty path', function() {
        Assert.equal(Path.relative('/projects/ahra/', '/projects/ahra'), '.');
    });

    Test.case('compares two relative paths as written', function() {
        Assert.equal(Path.relative('modules/os/AhraOs.ts', 'modules'), 'os/AhraOs.ts');
    });

    Test.case('refuses one absolute path and one relative', function() {
        Assert.throws(() => Path.relative('modules', '/projects'), {
            name: 'RangeError',
            message: /absolute and one relative/u,
        });
    });

    Test.case('refuses a relative path that climbs above where it starts', function() {
        Assert.throws(() => Path.relative('../phi', 'modules'), { name: 'RangeError', message: /climbs/u });
    });
});

Test.group('Path.isWithin', function() {
    Test.table(
        'answers whether the path is the root or under it',
        [
            { name: 'the root itself', path: '/a/b', root: '/a/b', within: true },
            { name: 'a child', path: '/a/b/c', root: '/a/b', within: true },
            { name: 'a deep child', path: '/a/b/c/d/e.txt', root: '/a/b', within: true },
            { name: 'a child named ..x', path: '/a/b/..x', root: '/a/b', within: true },
            { name: 'a sibling sharing the root as a prefix', path: '/a/bc', root: '/a/b', within: false },
            { name: 'the parent', path: '/a', root: '/a/b', within: false },
            { name: 'a path that climbs back out', path: '/a/b/../c', root: '/a/b', within: false },
            { name: 'a root with a trailing separator', path: '/a/b/c', root: '/a/b/', within: true },
            { name: 'the file system root', path: '/a/b', root: '/', within: true },
            { name: 'a relative child', path: 'modules/os', root: 'modules', within: true },
            { name: 'a relative sibling', path: 'modules-old/os', root: 'modules', within: false },
            { name: 'anything under the working directory', path: 'modules/os', root: '.', within: true },
        ],
        function(testContext, row) {
            Assert.equal(Path.isWithin(row.path, row.root), row.within);
        },
    );

    Test.case('refuses one absolute path and one relative', function() {
        Assert.throws(() => Path.isWithin('/a/b', 'a'), { name: 'RangeError', message: /absolute and one relative/u });
    });
});

Test.group('portable keys', function() {
    Test.case('writes a local path with forward slashes', function() {
        Assert.equal(Path.toPortable('/projects/ahra/modules'), '/projects/ahra/modules');
    });

    Test.table(
        'answers the path under the root as a key, or nothing when it is outside',
        [
            {
                name: 'a file under the root',
                path: '/drive/photos/2026/beach.jpg',
                root: '/drive',
                key: 'photos/2026/beach.jpg',
            },
            { name: 'the root itself', path: '/drive', root: '/drive', key: '.' },
            { name: 'a child named ..x', path: '/drive/..x', root: '/drive', key: '..x' },
            { name: 'a sibling sharing the root as a prefix', path: '/drive-old/a', root: '/drive', key: undefined },
            { name: 'a path above the root', path: '/', root: '/drive', key: undefined },
        ],
        function(testContext, row) {
            Assert.equal(Path.portableRelative(row.path, row.root), row.key);
        },
    );
});

Test.group('the home directory', function() {
    Test.table(
        'expands only ~ and ~/',
        [
            { name: 'a bare tilde', path: '~', expanded: '/Users/someone' },
            { name: 'a path under home', path: '~/Drive/notes.md', expanded: '/Users/someone/Drive/notes.md' },
            { name: "another user's home", path: '~other/notes.md', expanded: '~other/notes.md' },
            { name: 'a tilde inside a path', path: 'notes/~/draft.md', expanded: 'notes/~/draft.md' },
            { name: 'an absolute path', path: '/etc/hosts', expanded: '/etc/hosts' },
        ],
        function(testContext, row) {
            Assert.equal(Path.expandHome(row.path, '/Users/someone'), row.expanded);
        },
    );

    Test.table(
        'refuses a home directory that is not absolute',
        [
            { name: 'an empty home', homeDirectory: '' },
            { name: 'an unset home written into text', homeDirectory: 'undefined' },
        ],
        function(testContext, row) {
            Assert.throws(() => Path.expandHome('~/Drive', row.homeDirectory), {
                name: 'RangeError',
                message: /home directory/u,
            });
        },
    );

    Test.table(
        'abbreviates a path under home to ~',
        [
            { name: 'home itself', path: '/Users/someone', abbreviated: '~' },
            { name: 'a path under home', path: '/Users/someone/Drive/notes.md', abbreviated: '~/Drive/notes.md' },
            {
                name: 'a sibling sharing home as a prefix',
                path: '/Users/someone-else/notes.md',
                abbreviated: '/Users/someone-else/notes.md',
            },
            { name: 'a relative path', path: 'Drive/notes.md', abbreviated: 'Drive/notes.md' },
        ],
        function(testContext, row) {
            Assert.equal(Path.abbreviateHome(row.path, '/Users/someone'), row.abbreviated);
        },
    );
});

Test.group('the module the call is written in', function() {
    Test.case('answers the directory and file of this module', function() {
        Assert.equal(Path.moduleDirectory(import.meta), import.meta.dirname);
        Assert.equal(Path.moduleFile(import.meta), import.meta.filename);
    });

    Test.case('reads the url, so a module bundled with no dirname is answered too', function() {
        const bundled = { url: 'file:///projects/ahra/app/Photo%20Library.ts' };
        Assert.equal(Path.moduleDirectory(bundled), '/projects/ahra/app');
        Assert.equal(Path.moduleFile(bundled), '/projects/ahra/app/Photo Library.ts');
    });

    Test.case('names a file beside the module', function() {
        Assert.equal(
            Path.besideModule({ url: 'file:///projects/ahra/modules/art/Art.ts' }, 'tests', 'Sample.json'),
            '/projects/ahra/modules/art/tests/Sample.json',
        );
    });

    Test.case('refuses a module not loaded from a file', function() {
        Assert.throws(() => Path.moduleDirectory({ url: 'https://example.com/Module.js' }), {
            name: 'RangeError',
            message: /https:/u,
        });
    });
});

Test.group('file URLs', function() {
    Test.case('writes a path as a file URL, escaping what a URL reads as its own', function() {
        Assert.equal(Path.toFileUrl('/projects/a b#c?.ts'), 'file:///projects/a%20b%23c%3F.ts');
    });

    Test.case('reads a file URL back to the path it names', function() {
        Assert.equal(Path.fromFileUrl('file:///projects/a%20b%23c%3F.ts'), '/projects/a b#c?.ts');
        Assert.equal(Path.fromFileUrl(new URL('file:///projects/x.ts')), '/projects/x.ts');
    });

    Test.case('refuses a relative path, which would be resolved against the working directory', function() {
        Assert.throws(() => Path.toFileUrl('modules/x.ts'), { name: 'RangeError', message: /absolute/u });
    });

    Test.case('refuses a URL that is not a file URL', function() {
        Assert.throws(() => Path.fromFileUrl('https://example.com/x.ts'), { name: 'RangeError', message: /https:/u });
    });
});

Test.group('PortablePath', function() {
    Test.case('joins with forward slashes, as a storage key or a remote machine reads them', function() {
        Assert.equal(PortablePath.join('backups', '2026/12', 'ahra.db'), 'backups/2026/12/ahra.db');
        Assert.equal(PortablePath.join('/home/loom', '.loom', 'jobs'), '/home/loom/.loom/jobs');
    });

    Test.case('answers the parts of a key', function() {
        Assert.equal(PortablePath.directory('backups/2026/ahra.db.zst'), 'backups/2026');
        Assert.equal(PortablePath.name('backups/2026/ahra.db.zst'), 'ahra.db.zst');
        Assert.equal(PortablePath.stem('backups/2026/ahra.db.zst'), 'ahra.db');
        Assert.equal(PortablePath.extension('backups/2026/ahra.db.zst'), '.zst');
    });

    Test.case('normalizes a path, keeping a trailing slash', function() {
        Assert.equal(PortablePath.normalize('/srv//loom/./jobs/../scratch/'), '/srv/loom/scratch/');
    });

    Test.case('answers containment and relative keys as Path does', function() {
        Assert.true(PortablePath.isWithin('photos/2026/beach.jpg', 'photos'));
        Assert.false(PortablePath.isWithin('photos-old/beach.jpg', 'photos'));
        Assert.equal(PortablePath.relative('photos/2026/beach.jpg', 'photos'), '2026/beach.jpg');
    });

    Test.table(
        'matches a path against a glob',
        [
            { name: 'a file at the top', path: 'Path.ts', patterns: '**/*.ts', matches: true },
            { name: 'a file deep down', path: 'source/file-system/Path.ts', patterns: '**/*.ts', matches: true },
            {
                name: 'a file under a dot directory',
                path: 'source/.cache/Path.ts',
                patterns: '**/*.ts',
                matches: false,
            },
            { name: 'a path written with ./', path: './source/Path.ts', patterns: 'source/*.ts', matches: true },
            { name: 'a brace alternative', path: 'source/Path.tsx', patterns: 'source/*.{ts,tsx}', matches: true },
            { name: 'a letter case that differs', path: 'Source/Path.ts', patterns: 'source/*.ts', matches: false },
            { name: 'any of a list', path: 'tests/Path.json', patterns: ['**/*.ts', 'tests/*.json'], matches: true },
            { name: 'none of a list', path: 'tests/Path.md', patterns: ['**/*.ts', 'tests/*.json'], matches: false },
            { name: 'an empty list', path: 'Path.ts', patterns: [], matches: false },
        ],
        function(testContext, row) {
            Assert.equal(PortablePath.matchesGlob(row.path, row.patterns), row.matches);
        },
    );
});
