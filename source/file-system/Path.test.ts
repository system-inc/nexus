/*
 * Holds Path and PortablePath to the answer each gives, on the paths of a macOS or Linux machine, where the house runs:
 * joining, the parts of a name, absolute and relative, containment, portable keys, `~`, the module's own files and glob.
 * WindowsPath is held the same way on the paths of a Windows machine, from here. Path is written in plain TypeScript,
 * so the tables at the end hold every call to the answer Node's own path.posix, path.win32, url and matchesGlob give
 * for the same input, the awkward ones most of all; this file imports node:path and node:url only to ask them.
 */

// Dependencies - Node
import * as NodePath from 'node:path';
import * as NodeUrl from 'node:url';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path, PortablePath, WindowsPath } from '@nexus/source/file-system/Path';
import type * as PathModule from '@nexus/source/file-system/Path';
import { pathMatchesGlob } from '@nexus/source/file-system/path/PathGlob';
import { decodeJsonOrThrow } from '@nexus/source/serialization/Json';
import { Test } from '@nexus/source/testing/Test';
import { isString } from '@nexus/source/validation/Guard';

// Whether a module loaded by its URL is Path.ts, holding every form.
function isPathModule(value: unknown): value is typeof PathModule {
    return (
        typeof value === 'object' &&
        value !== null &&
        'Path' in value &&
        'WindowsPath' in value &&
        'PortablePath' in value
    );
}

Test.group('separator', function() {
    Test.case("is this machine's for Path and always '/' for PortablePath", function() {
        // The tests run on macOS and Linux, whose separator is '/'.
        Assert.equal(Path.separator, NodePath.sep);
        Assert.equal(PortablePath.separator, '/');
    });

    Test.case(
        "answers as WindowsPath on Windows, each refusal naming Path, and PortablePath answers with '/'",
        async function() {
            // Path reads the platform once as it loads, so a copy of the module is loaded while the process says Windows.
            const platform = Object.getOwnPropertyDescriptor(process, 'platform');
            Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
            let loaded: unknown;
            try {
                loaded = await import(`${new URL('Path.ts', import.meta.url).href}?host=windows`);
            }
            finally {
                if(platform !== undefined) {
                    Object.defineProperty(process, 'platform', platform);
                }
            }
            Assert.true(isPathModule(loaded), 'the copy loaded is Path.ts');
            Assert.equal(loaded.Path.separator, '\\');
            Assert.equal(loaded.Path.listSeparator, ';');
            Assert.equal(loaded.Path.join('C:/Users', 'someone'), 'C:\\Users\\someone');
            Assert.equal(loaded.Path.toPortable('C:\\Users\\someone'), 'C:/Users/someone');
            Assert.equal(loaded.Path.fromFileUrl('file:///C:/Users/a%20b'), 'C:\\Users\\a b');
            Assert.throws(() => loaded.Path.relative('C:a', 'b'), { name: 'RangeError', message: /^Path\.relative/u });
            Assert.equal(loaded.PortablePath.join('a', 'b'), 'a/b');
        },
    );

    Test.case("is always '\\' for WindowsPath, with ';' between directories in the search path", function() {
        Assert.equal(WindowsPath.separator, '\\');
        Assert.equal(WindowsPath.listSeparator, ';');
        Assert.equal(WindowsPath.separator, NodePath.win32.sep);
        Assert.equal(WindowsPath.listSeparator, NodePath.win32.delimiter);
    });

    Test.case('separates directories in the machine search path', function() {
        Assert.equal(Path.listSeparator, NodePath.delimiter);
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

Test.group('WindowsPath', function() {
    Test.case("joins a drive's path, reading either separator and writing '\\'", function() {
        Assert.equal(
            WindowsPath.join('C:/Users', 'someone\\Documents', '..', 'Desktop'),
            'C:\\Users\\someone\\Desktop',
        );
        Assert.equal(WindowsPath.join('\\\\server\\share', 'photos'), '\\\\server\\share\\photos');
    });

    Test.case('answers the parts of a name on a drive and on a share', function() {
        Assert.equal(WindowsPath.directory('C:\\photos\\Beach.JPG'), 'C:\\photos');
        Assert.equal(WindowsPath.directory('C:\\Beach.JPG'), 'C:\\');
        Assert.equal(WindowsPath.directory('\\\\server\\share\\Beach.JPG'), '\\\\server\\share\\');
        Assert.equal(WindowsPath.name('C:Beach.JPG'), 'Beach.JPG');
        Assert.equal(WindowsPath.stem('C:\\photos\\Beach.JPG'), 'Beach');
        Assert.equal(WindowsPath.extension('C:\\photos\\Beach.JPG'), '.JPG');
    });

    Test.case('tells a drive with a root and a share from a drive with none', function() {
        Assert.true(WindowsPath.isAbsolute('C:\\Users'));
        Assert.true(WindowsPath.isAbsolute('\\\\server\\share'));
        Assert.false(WindowsPath.isAbsolute('C:Users'));
    });

    Test.case('makes a path absolute against a base on a drive', function() {
        Assert.equal(
            WindowsPath.absolute('reports\\..\\June.pdf', 'C:\\Users\\someone'),
            'C:\\Users\\someone\\June.pdf',
        );
        Assert.equal(WindowsPath.absolute('\\Temp', 'D:\\Work'), 'D:\\Temp');
        Assert.equal(WindowsPath.absolute('c:June.pdf', 'C:\\Users'), 'c:\\Users\\June.pdf');
    });

    Test.table(
        'refuses a path Windows would place by a working directory',
        [
            { name: 'a drive with no root, beside a base on another drive', path: 'D:June.pdf', base: 'C:\\Users' },
            { name: 'a drive with no root, beside a base on a share', path: 'C:June.pdf', base: '\\\\server\\share' },
            { name: 'a base rooted on no drive', path: 'June.pdf', base: '\\Users' },
        ],
        function(testContext, row) {
            Assert.throws(() => WindowsPath.absolute(row.path, row.base), {
                name: 'RangeError',
                message: /^WindowsPath\.absolute .*(?:working directory it keeps|whichever drive)/u,
            });
        },
    );

    Test.case('ignores letter case in relative and isWithin, as Windows does', function() {
        Assert.equal(WindowsPath.relative('c:\\users\\SOMEONE\\Documents', 'C:\\Users\\someone'), 'Documents');
        Assert.true(WindowsPath.isWithin('C:\\USERS\\someone', 'c:\\users'));
        Assert.false(WindowsPath.isWithin('C:\\Users-old\\someone', 'C:\\Users'));
    });

    Test.case('answers a path on another drive whole, as outside', function() {
        Assert.equal(WindowsPath.relative('D:\\photos', 'C:\\Users'), 'D:\\photos');
        Assert.false(WindowsPath.isWithin('D:\\photos', 'C:\\'));
        Assert.equal(WindowsPath.portableRelative('D:\\photos', 'C:\\'), undefined);
    });

    Test.case('compares two paths on one drive with no root, whose working directory cancels out', function() {
        Assert.equal(WindowsPath.relative('C:photos\\2026', 'c:photos'), '2026');
    });

    Test.table(
        'refuses a pair only a working directory could compare',
        [
            { name: 'a drive with no root and a relative path', path: 'C:photos', root: 'photos', message: /C:/u },
            { name: 'drives with no root that differ', path: 'C:photos', root: 'D:photos', message: /C:/u },
            { name: 'a drive and a path rooted on none', path: '\\photos', root: 'C:\\', message: /no drive/u },
            { name: 'a relative path that climbs', path: '..\\photos', root: 'photos', message: /climbs/u },
            { name: 'a drive with no root that climbs', path: 'C:..\\photos', root: 'C:photos', message: /climbs/u },
        ],
        function(testContext, row) {
            Assert.throws(() => WindowsPath.relative(row.path, row.root), { name: 'RangeError', message: row.message });
        },
    );

    Test.case('writes a portable key with forward slashes', function() {
        Assert.equal(WindowsPath.toPortable('C:\\drive\\photos'), 'C:/drive/photos');
        Assert.equal(
            WindowsPath.portableRelative('C:\\drive\\photos\\2026\\beach.jpg', 'c:\\Drive'),
            'photos/2026/beach.jpg',
        );
    });

    Test.case('expands and abbreviates the home directory', function() {
        Assert.equal(WindowsPath.expandHome('~\\Documents', 'C:\\Users\\someone'), 'C:\\Users\\someone\\Documents');
        Assert.equal(WindowsPath.expandHome('~/Documents', 'C:\\Users\\someone'), 'C:\\Users\\someone\\Documents');
        Assert.equal(WindowsPath.abbreviateHome('C:\\Users\\someone\\Documents', 'C:\\Users\\someone'), '~\\Documents');
        // A path rooted on no drive can't be compared with home, so it is shown as written.
        Assert.equal(WindowsPath.abbreviateHome('\\Users\\someone', 'C:\\Users\\someone'), '\\Users\\someone');
    });

    Test.case('reads the file of a module from its url', function() {
        const bundled = { url: 'file:///C:/projects/ahra/app/Photo%20Library.ts' };
        Assert.equal(WindowsPath.moduleFile(bundled), 'C:\\projects\\ahra\\app\\Photo Library.ts');
        Assert.equal(WindowsPath.moduleDirectory(bundled), 'C:\\projects\\ahra\\app');
        Assert.equal(
            WindowsPath.besideModule(bundled, 'tests', 'Sample.json'),
            'C:\\projects\\ahra\\app\\tests\\Sample.json',
        );
        Assert.equal(WindowsPath.moduleFile({ url: 'file://server/share/Art.ts' }), '\\\\server\\share\\Art.ts');
    });

    Test.case('writes a file URL for a drive, a share and a long path', function() {
        Assert.equal(WindowsPath.toFileUrl('C:\\projects\\a b#c?.ts'), 'file:///C:/projects/a%20b%23c%3F.ts');
        Assert.equal(WindowsPath.toFileUrl('\\\\server\\share\\a'), 'file://server/share/a');
        Assert.equal(WindowsPath.toFileUrl('\\\\?\\C:\\a'), 'file:///C:/a');
        Assert.equal(WindowsPath.fromFileUrl('file:///C:/projects/a%20b%23c%3F.ts'), 'C:\\projects\\a b#c?.ts');
    });

    Test.table(
        'refuses a file URL Node would write or read wrongly',
        [
            {
                name: 'a path rooted on no drive, which Node places on the working directory',
                work: () => WindowsPath.toFileUrl('\\projects\\a.ts'),
                message: /no drive/u,
            },
            {
                name: 'a server name with a space, over which Node stops the process',
                work: () => WindowsPath.toFileUrl('\\\\a b\\share\\x'),
                message: /server a b/u,
            },
            {
                name: "a server name with '#', which Node cuts short to another server",
                work: () => WindowsPath.toFileUrl('\\\\a#b\\share\\x'),
                message: /server a#b/u,
            },
            {
                name: 'a server named localhost, which a URL reads as this machine',
                work: () => WindowsPath.toFileUrl('\\\\localhost\\share\\x'),
                message: /this machine/u,
            },
            {
                name: 'a server named in unicode, which can be read back only by a punycode table',
                work: () => WindowsPath.toFileUrl('\\\\bücher\\share\\x'),
                message: /server bücher/u,
            },
            {
                name: 'a long path naming no server',
                work: () => WindowsPath.toFileUrl('\\\\?\\UNC\\\\share\\x'),
                message: /no server/u,
            },
            {
                name: 'a drive with no root, which Node answers as a path read against its working directory',
                work: () => WindowsPath.fromFileUrl('file:///C:'),
                message: /working directory it keeps for C:/u,
            },
            {
                name: 'a server in punycode',
                work: () => WindowsPath.fromFileUrl('file://xn--bcher-kva/share/x'),
                message: /punycode/u,
            },
        ],
        function(testContext, row) {
            Assert.throws(row.work, { name: 'RangeError', message: row.message });
        },
    );
});

// The answer to a call, or that it threw, so a refusal on one side and a value on the other read as different.
function answerOf(work: () => unknown): string {
    try {
        return JSON.stringify(work());
    }
    catch {
        return 'threw';
    }
}

// A path as JSON writes it, so a failure names a control character or a lone surrogate it was given.
function named(path: string): string {
    return JSON.stringify(path);
}

// A glob without its leading './', as PortablePath.matchesGlob reads it once the path it matches is normalized.
function withoutLeadingCurrentDirectory(glob: string): string {
    let unprefixed = glob;
    while(unprefixed.startsWith('./') && unprefixed.length > 2) {
        unprefixed = unprefixed.slice(2);
    }
    return unprefixed;
}

/*
 * Paths a caller may hand either form, the awkward ones most of all: dots and doubled separators in every place,
 * names that are only dots or start or end with one, percent signs, URL syntax, spaces, controls, unicode composed and
 * decomposed, an astral character and a lone surrogate, a backslash and a drive letter, which posix reads as names.
 */
const awkwardPaths = [
    '.',
    './',
    '..',
    '../',
    '...',
    '/',
    '//',
    '///',
    '/.',
    '/..',
    '/../a',
    '//a',
    '//a/b',
    '///a//b///',
    'a',
    'a/',
    'a//',
    'a/b',
    'a/b/',
    'a//b',
    './a',
    '././a/./',
    '../a',
    '../../a/b',
    'a/..',
    'a/../..',
    'a/b/../../..',
    'a/./b/../c',
    'a/b/c/../../d/./e/',
    '/a/b/../../../c',
    '/a/./b/.',
    '/a/b/..',
    '.../a',
    'a/...',
    'a/.../b/..',
    '.a',
    '.a/',
    'a.',
    'a..',
    '..a',
    '..a/b',
    'a/..b',
    '.a.b',
    'a.b.c',
    'a.tar.gz',
    '/photos/Beach.JPG',
    '/home/.bashrc',
    'dir.d/file',
    'dir.d/',
    'a.b/c',
    ' ',
    'a b',
    ' /a ',
    '%',
    '%20',
    '%2f',
    '%2F',
    '%25',
    'a%2fb',
    '#',
    '?',
    'a#b?c',
    '/a?b#c',
    'a;b=c&d',
    '~',
    '~/a',
    'a~b',
    '[a]',
    '{a,b}',
    '*.ts',
    '**/x',
    'a|b^c`d',
    '"quoted"',
    '<a>',
    'é',
    'e\u0301',
    '日本/語.txt',
    '/Users/someone/Документы',
    '\ud83d\ude00.png',
    '\ud800',
    'a\\b',
    'C:\\Users',
    'C:/Users',
    '\t',
    'a\nb',
    '\u007f',
    '\u0000',
] as const;

// What a path is joined with: nothing, dots, separators, an absolute path, which joins as a name, and more.
const joinedSegments = [
    '',
    '.',
    '..',
    '../..',
    '/',
    '//',
    'b',
    'b/',
    '/b',
    './b',
    '../b',
    'b/../..',
    '.b',
    'b.c',
    '...',
    ' ',
    '%',
    'é',
] as const;

// Absolute bases a path is made absolute against, and roots a path is compared with.
const absoluteBases = ['/', '//', '/a', '/a/', '/a/b', '/a/./b/..', '/a/b/../../..', '/é', '/a b', '/..x'] as const;

// The way a path that climbs above where it starts reads.
function climbsAbove(relative: string): boolean {
    return relative === '..' || relative.startsWith('../');
}

Test.group('answers as Node answers', function() {
    Test.case('normalizes and names the parts as node:path.posix does', function() {
        for(const path of awkwardPaths) {
            for(const form of [Path, PortablePath]) {
                Assert.equal(form.normalize(path), NodePath.posix.normalize(path), `normalize ${named(path)}`);
                Assert.equal(form.directory(path), NodePath.posix.dirname(path), `directory ${named(path)}`);
                Assert.equal(form.name(path), NodePath.posix.basename(path), `name ${named(path)}`);
                Assert.equal(form.extension(path), NodePath.posix.extname(path), `extension ${named(path)}`);
                Assert.equal(
                    form.stem(path),
                    NodePath.posix.basename(path, NodePath.posix.extname(path)),
                    `stem ${named(path)}`,
                );
                Assert.equal(form.isAbsolute(path), NodePath.posix.isAbsolute(path), `isAbsolute ${named(path)}`);
            }
        }
    });

    Test.case('joins as node:path.posix does', function() {
        for(const path of awkwardPaths) {
            for(const segment of joinedSegments) {
                for(const form of [Path, PortablePath]) {
                    Assert.equal(
                        form.join(path, segment),
                        NodePath.posix.join(path, segment),
                        `${named(path)} then ${named(segment)}`,
                    );
                    Assert.equal(
                        form.join(path, segment, path),
                        NodePath.posix.join(path, segment, path),
                        `${named(path)} around ${named(segment)}`,
                    );
                }
            }
        }
    });

    Test.case('makes a path absolute as node:path.posix resolves it', function() {
        for(const path of awkwardPaths) {
            for(const base of absoluteBases) {
                for(const form of [Path, PortablePath]) {
                    Assert.equal(
                        form.absolute(path, base),
                        NodePath.posix.resolve(base, path),
                        `${named(path)} against ${base}`,
                    );
                }
            }
        }
    });

    Test.case('answers relative and isWithin as node:path.posix.relative does for absolute paths', function() {
        for(const relativePath of awkwardPaths) {
            const path = `/${relativePath}`;
            for(const root of absoluteBases) {
                // Node answers '' for the root itself, where these answer '.'.
                const expected = NodePath.posix.relative(root, path) || '.';
                for(const form of [Path, PortablePath]) {
                    Assert.equal(form.relative(path, root), expected, `${named(path)} relative to ${root}`);
                    Assert.equal(form.isWithin(path, root), !climbsAbove(expected), `${named(path)} within ${root}`);
                }
                Assert.equal(
                    Path.portableRelative(path, root),
                    climbsAbove(expected) ? undefined : expected,
                    `${named(path)} as a key under ${root}`,
                );
            }
        }
    });

    Test.case(
        'answers relative for two relative paths as node:path.posix.relative does from any directory',
        function() {
            for(const path of awkwardPaths) {
                if(NodePath.posix.isAbsolute(path) || climbsAbove(NodePath.posix.normalize(path))) {
                    continue;
                }
                for(const root of ['.', 'a', 'a/b', 'a/./b/', 'b/../a', '.a', 'é']) {
                    // Node reads both against the working directory, which cancels out when neither climbs above it.
                    const expected = NodePath.posix.relative(root, path) || '.';
                    for(const form of [Path, PortablePath]) {
                        Assert.equal(form.relative(path, root), expected, `${named(path)} relative to ${root}`);
                        Assert.equal(
                            form.isWithin(path, root),
                            !climbsAbove(expected),
                            `${named(path)} within ${root}`,
                        );
                    }
                }
            }
        },
    );

    Test.case('refuses an empty path everywhere Node would read the working directory', function() {
        for(const form of [Path, PortablePath]) {
            Assert.throws(() => form.normalize(''), { name: 'RangeError' });
            Assert.throws(() => form.directory(''), { name: 'RangeError' });
            Assert.throws(() => form.absolute('', '/a'), { name: 'RangeError' });
            Assert.throws(() => form.absolute('a', ''), { name: 'RangeError' });
            Assert.throws(() => form.relative('', '/a'), { name: 'RangeError' });
        }
    });

    Test.case("keeps a leading '//' in a directory, as Node does, though normalize makes it one", function() {
        // Posix leaves a path that starts with exactly two separators to the system, so Node's dirname keeps them.
        Assert.equal(Path.directory('//a'), '//');
        Assert.equal(Path.normalize('//a'), '/a');
    });

    Test.case('writes a file URL as node:url.pathToFileURL does, and reads it back', function() {
        for(const relativePath of awkwardPaths) {
            const path = `/${relativePath}`;
            const expected = NodeUrl.pathToFileURL(path).href;
            Assert.equal(Path.toFileUrl(path), expected, named(path));
            Assert.equal(
                Path.fromFileUrl(Path.toFileUrl(path)),
                NodeUrl.fileURLToPath(expected),
                `${named(path)} read back`,
            );
        }
    });

    Test.case("escapes '~', the brackets, '^' and '|' as Node does, though a URL needn't", function() {
        Assert.equal(Path.toFileUrl('/a~b/[c]^d|e'), 'file:///a%7Eb/%5Bc%5D%5Ed%7Ce');
    });

    Test.table(
        'reads a file URL as node:url.fileURLToPath does, refusing what it refuses',
        [
            { name: 'a plain path', url: 'file:///a/b' },
            { name: 'localhost, which names this machine', url: 'file://localhost/a' },
            { name: 'another host', url: 'file://server/a' },
            { name: 'dots, which the URL works out', url: 'file:///a/./b/../c' },
            { name: 'a query and a fragment, which name no part of the path', url: 'file:///a?b#c' },
            { name: 'an escaped slash', url: 'file:///a%2fb' },
            { name: 'an escaped slash in capitals', url: 'file:///a%2Fb' },
            { name: 'an escaped percent sign', url: 'file:///100%25' },
            { name: 'a malformed escape', url: 'file:///a%E0%A4' },
            { name: 'a percent sign with no escape', url: 'file:///a%zz' },
            { name: 'an escaped space and unicode', url: 'file:///a%20b/%C3%A9' },
            { name: 'unicode as written', url: 'file:///日本' },
            { name: 'a backslash, which a file URL reads as a slash', url: 'file:///a\\b' },
            { name: 'a trailing slash', url: 'file:///a/' },
            { name: 'the root', url: 'file:///' },
            { name: 'another protocol', url: 'https://example.com/a' },
            { name: 'no URL at all', url: 'not a url' },
        ],
        function(testContext, row) {
            Assert.equal(
                answerOf(() => Path.fromFileUrl(row.url)),
                answerOf(() => NodeUrl.fileURLToPath(row.url)),
            );
        },
    );
});

/*
 * Paths a caller may hand WindowsPath, the awkward ones most of all: a drive with and without a root, in either case
 * and with either separator, network shares whole and in part, device and long paths, names with a colon, reserved
 * device names, and letters whose lowercase is longer than they are.
 */
const awkwardWindowsPaths = [
    'C:',
    'c:',
    'C:.',
    'C:..',
    'C:a',
    'C:a\\b',
    'C:..\\a',
    'C:\\',
    'C:/',
    'c:\\',
    'C:\\\\',
    'C:\\a',
    'c:/a/b',
    'C:\\a\\',
    'C:\\a\\\\b//c',
    'C:\\.\\a\\.',
    'C:\\a\\..',
    'C:\\a\\..\\..\\b',
    'C:\\Users\\Someone',
    'c:\\users\\someone\\',
    'D:\\',
    'Z:\\Photos\\Beach.JPG',
    'C:\\a.b\\c',
    'C:\\.bashrc',
    'C:\\a:b',
    'C:\\é\\日本',
    'C:\\İ',
    'C:\\İ\\a',
    'C:\\a b#c?d%e',
    'C:\\a~b\\[c]^d|e',
    '1:\\a',
    '\\',
    '\\\\',
    '\\\\\\',
    '\\a',
    '\\a\\..\\..',
    '\\.\\a',
    '/a/',
    '\\\\server',
    '\\\\server\\',
    '\\\\server\\share',
    '\\\\server\\share\\',
    '\\\\server\\share\\a\\b',
    '\\\\server\\\\share\\a',
    '\\\\server\\share\\..\\x',
    '\\\\server\\share\\.\\a\\',
    '//server/share/a',
    '/\\server\\share',
    '\\\\SERVER\\Share\\A',
    '\\\\.\\pipe\\name',
    '\\\\.\\C:\\a',
    '\\\\?\\C:\\a',
    '\\\\?\\c:\\a\\..\\b',
    '\\\\?\\UNC\\server\\share\\a',
    '\\\\?\\COM1:',
    '\\\\?\\',
    '\\\\.\\',
    '\\\\?',
    '\\\\.',
    'a\\b',
    'a/b\\c',
    'a\\',
    '.\\a',
    '..\\a',
    'a\\..\\..\\b',
    'a.b\\c.d',
    'a:b',
    'ab:c',
    'ab:',
    'a\\b:',
    'a\\b:\\c',
    'a\\..\\C:b',
    'CON',
    'CON:',
    'con:a',
    'NUL:',
    'COM1:x',
    'LPT9:\\a',
    'COM\u00b9:',
    'CONx',
    'a\\CON:\\..',
] as const;

// Every path WindowsPath is held to Node with: the posix paths too, which Windows reads with '/' as a separator.
const windowsPaths = [...awkwardPaths, ...awkwardWindowsPaths] as const;

// Absolute Windows paths: each absolute one, and each relative one placed on the drive C:.
const absoluteWindowsPaths = windowsPaths.map(function(path) {
    return NodePath.win32.isAbsolute(path) ? path : `C:\\${path}`;
});

// What a Windows path is joined with, beside the posix segments: drives, shares, backslashes and a reserved device.
const joinedWindowsSegments = [
    '\\',
    '\\\\',
    'b\\',
    '\\b',
    '.\\b',
    '..\\b',
    '..\\..',
    'b\\..\\..',
    'C:',
    'C:\\b',
    'c:b',
    'D:\\',
    '\\\\server\\share',
    '//server/share',
    'CON:',
    'a:b',
] as const;

// Absolute Windows bases a path is made absolute against, and roots a path is compared with.
const windowsAbsoluteBases = [
    'C:\\',
    'C:\\a',
    'c:\\A\\',
    'C:\\a\\b',
    'C:/a/./b/..',
    'D:\\a',
    '\\',
    '\\a',
    '\\\\server',
    '\\\\server\\share',
    '\\\\server\\share\\a',
    '\\\\SERVER\\SHARE\\A\\',
    '\\\\?\\C:\\a',
    '\\\\.\\pipe',
    'C:\\é',
    'C:\\İ',
] as const;

// The working directories an environment gives Node's win32 calls: the process's own, and the one Windows keeps for
// each drive in the environment under '=C:', here a directory of this name on that drive.
interface WindowsEnvironmentInterface {
    readonly processDirectory: string;
    readonly driveDirectoryName: string;
}

/*
 * The answer to a call made while the process stands in the environment's directories, put back after.
 * Node's path.win32, the reference these cases hold Path to, reads process.env itself, and macOS refuses a real
 * variable named '=C:', so the test swaps the whole process.env for one that answers it.
 */
/* cohere-disable nexus/correctness-require-environment-variable -- Node's path.win32 reads the global process.env, so the stand-in must be the global itself */
function answerInWindowsEnvironment(environment: WindowsEnvironmentInterface, work: () => unknown): string {
    const processDirectory = Object.getOwnPropertyDescriptor(process, 'cwd');
    const processEnvironment = process.env;
    Object.defineProperty(process, 'cwd', {
        value: function() {
            return environment.processDirectory;
        },
        configurable: true,
        writable: true,
    });
    process.env = new Proxy(processEnvironment, {
        get: function(target, key) {
            if(typeof key === 'string' && /^=[A-Za-z]:$/u.test(key)) {
                return `${key.slice(1)}\\${environment.driveDirectoryName}`;
            }
            // The environment holds only text, under names that are text.
            return typeof key === 'string' ? target[key] : undefined;
        },
    });
    try {
        return answerOf(work);
    }
    finally {
        process.env = processEnvironment;
        if(processDirectory !== undefined) {
            Object.defineProperty(process, 'cwd', processDirectory);
        }
    }
}
/* cohere-enable nexus/correctness-require-environment-variable -- only answerInWindowsEnvironment above stands in for the global */

/*
 * Node's answer to a win32 call made in several environments, or undefined when it moves between them, which means
 * the answer reads a working directory. One environment stands deep on a drive no case names, one on a share, and one
 * on the drive or share of each path given, so an answer that reads any of them moves. None stands at the root of a
 * share, where Node answers '.' as the share without its trailing separator and './' with it, so the way from one to
 * the other is '..\share'.
 */
function nodeWindowsAnswer(work: () => unknown, paths: readonly string[]): string | undefined {
    const environments: WindowsEnvironmentInterface[] = [
        { processDirectory: 'Q:\\one\\deep', driveDirectoryName: 'one\\deep' },
        { processDirectory: '\\\\other\\share\\two', driveDirectoryName: 'two' },
    ];
    for(const path of paths) {
        const root = NodePath.win32.parse(path).root.replace(/[\\/]+$/u, '');
        if(root !== '') {
            environments.push({ processDirectory: `${root}\\three\\deep`, driveDirectoryName: 'three\\deeper\\still' });
        }
    }
    const answers = new Set(
        environments.map(function(environment) {
            return answerInWindowsEnvironment(environment, work);
        }),
    );
    return answers.size === 1 ? [...answers][0] : undefined;
}

// The way a Windows path that climbs above where it starts reads.
function climbsAboveOnWindows(relative: string): boolean {
    return relative === '..' || relative.startsWith('..\\');
}

/*
 * The file URL Node's pathToFileURL writes for a Windows path, as it writes it on Windows. Asked on another host, Node
 * checks whether to add the '/' a trailing separator calls for against that host's separator, so after a drive's root
 * it adds a second, 'file:///C://'; on Windows it adds none, and this answers that.
 */
function nodeWindowsFileUrl(path: string): string {
    const href = NodeUrl.pathToFileURL(path, { windows: true }).href;
    const resolved = NodePath.win32.resolve(path);
    const isShare = path.startsWith('\\\\') || resolved.startsWith('\\\\');
    return !isShare && /[\\/]$/u.test(path) && resolved.endsWith('\\') ? href.slice(0, -1) : href;
}

Test.group('WindowsPath answers as Node answers', function() {
    Test.case('normalizes and names the parts as node:path.win32 does', function() {
        for(const path of windowsPaths) {
            Assert.equal(WindowsPath.normalize(path), NodePath.win32.normalize(path), `normalize ${named(path)}`);
            Assert.equal(WindowsPath.directory(path), NodePath.win32.dirname(path), `directory ${named(path)}`);
            Assert.equal(WindowsPath.name(path), NodePath.win32.basename(path), `name ${named(path)}`);
            Assert.equal(WindowsPath.extension(path), NodePath.win32.extname(path), `extension ${named(path)}`);
            Assert.equal(
                WindowsPath.stem(path),
                NodePath.win32.basename(path, NodePath.win32.extname(path)),
                `stem ${named(path)}`,
            );
            Assert.equal(WindowsPath.isAbsolute(path), NodePath.win32.isAbsolute(path), `isAbsolute ${named(path)}`);
        }
    });

    Test.case('joins as node:path.win32 does', function() {
        for(const path of windowsPaths) {
            for(const segment of [...joinedSegments, ...joinedWindowsSegments]) {
                Assert.equal(
                    WindowsPath.join(path, segment),
                    NodePath.win32.join(path, segment),
                    `${named(path)} then ${named(segment)}`,
                );
                Assert.equal(
                    WindowsPath.join(path, segment, path),
                    NodePath.win32.join(path, segment, path),
                    `${named(path)} around ${named(segment)}`,
                );
            }
        }
    });

    Test.case(
        'makes a path absolute as node:path.win32 resolves it, refusing where Node would read a working directory',
        function() {
            for(const path of windowsPaths) {
                for(const base of windowsAbsoluteBases) {
                    const expected = nodeWindowsAnswer(() => NodePath.win32.resolve(base, path), [path, base]);
                    const answer = answerOf(() => WindowsPath.absolute(path, base));
                    Assert.equal(answer, expected ?? 'threw', `${named(path)} against ${named(base)}`);
                }
            }
        },
    );

    Test.case(
        'answers relative and isWithin as node:path.win32.relative does for absolute paths, refusing where it reads one',
        function() {
            for(const path of absoluteWindowsPaths) {
                for(const root of windowsAbsoluteBases) {
                    // Node answers '' for the root itself, where these answer '.'.
                    const expected = nodeWindowsAnswer(() => NodePath.win32.relative(root, path) || '.', [path, root]);
                    const relative = answerOf(() => WindowsPath.relative(path, root));
                    Assert.equal(relative, expected ?? 'threw', `${named(path)} relative to ${named(root)}`);
                    if(expected === undefined || expected === 'threw') {
                        Assert.throws(() => WindowsPath.isWithin(path, root), { name: 'RangeError' });
                        Assert.throws(() => WindowsPath.portableRelative(path, root), { name: 'RangeError' });
                        continue;
                    }
                    const way = decodeJsonOrThrow(expected, 'the way Node answered', isString);
                    // A way that climbs, or that is a path on another drive or share, leaves the root.
                    const isWithin = !climbsAboveOnWindows(way) && !NodePath.win32.isAbsolute(way);
                    Assert.equal(WindowsPath.isWithin(path, root), isWithin, `${named(path)} within ${named(root)}`);
                    Assert.equal(
                        WindowsPath.portableRelative(path, root),
                        isWithin ? way.split('\\').join('/') : undefined,
                        `${named(path)} as a key under ${named(root)}`,
                    );
                }
            }
        },
    );

    Test.case(
        'answers relative for two relative paths as node:path.win32.relative does, refusing a drive with no root',
        function() {
            for(const path of windowsPaths) {
                // A path that climbs, on a drive with no root or not, is refused, as its own case holds.
                const withoutDrive = /^[A-Za-z]:(?![\\/])/u.test(path) ? path.slice(2) : path;
                if(NodePath.win32.isAbsolute(path) || climbsAboveOnWindows(NodePath.win32.normalize(withoutDrive))) {
                    continue;
                }
                for(const root of ['.', 'a', 'a\\b', 'a/./b/', 'b\\..\\a', '.a', 'é', 'A', 'İ', 'C:a', 'c:']) {
                    // Node reads both against the working directory, which cancels out when neither climbs above it.
                    const expected = nodeWindowsAnswer(() => NodePath.win32.relative(root, path) || '.', [path, root]);
                    Assert.equal(
                        answerOf(() => WindowsPath.relative(path, root)),
                        expected ?? 'threw',
                        `${named(path)} relative to ${named(root)}`,
                    );
                }
            }
        },
    );

    Test.case(
        'writes a file URL as node:url.pathToFileURL does on Windows, refusing where it reads one, and reads it back',
        function() {
            for(const path of absoluteWindowsPaths) {
                const expected = nodeWindowsAnswer(() => nodeWindowsFileUrl(path), [path]);
                const answer = answerOf(() => WindowsPath.toFileUrl(path));
                Assert.equal(answer, expected ?? 'threw', named(path));
                if(expected !== undefined && expected !== 'threw') {
                    const url = decodeJsonOrThrow(expected, 'the file URL Node wrote', isString);
                    Assert.equal(
                        answerOf(() => WindowsPath.fromFileUrl(url)),
                        answerOf(() => NodeUrl.fileURLToPath(url, { windows: true })),
                        `${named(path)} read back`,
                    );
                }
            }
        },
    );

    Test.table(
        'reads a file URL as node:url.fileURLToPath does on Windows, refusing what it refuses',
        [
            { name: 'a drive', url: 'file:///C:/a/b' },
            { name: 'a drive in lowercase', url: 'file:///c:/a' },
            { name: "a drive written with '|'", url: 'file:///C|/a' },
            { name: "a drive's root", url: 'file:///C:/' },
            { name: 'localhost, which names this machine', url: 'file://localhost/C:/a' },
            { name: 'a share', url: 'file://server/share/a' },
            { name: 'a server in capitals, which the URL lowercases', url: 'file://SERVER/Share/a' },
            { name: 'a server alone', url: 'file://server/' },
            { name: 'a server by its IPv6 address', url: 'file://[::1]/share/a' },
            { name: 'a device path', url: 'file://./pipe/name' },
            { name: 'no drive', url: 'file:///a/b' },
            { name: 'the root', url: 'file:///' },
            { name: 'dots, which the URL works out', url: 'file:///C:/a/./b/../c' },
            { name: 'a query and a fragment, which name no part of the path', url: 'file:///C:/a?b#c' },
            { name: 'an escaped slash', url: 'file:///C:/a%2fb' },
            { name: 'an escaped backslash', url: 'file:///C:/a%5Cb' },
            { name: 'an escaped percent sign', url: 'file:///C:/100%25' },
            { name: 'a malformed escape', url: 'file:///C:/a%E0%A4' },
            { name: 'an escaped space and unicode', url: 'file:///C:/a%20b/%C3%A9' },
            { name: 'a backslash, which a file URL reads as a slash', url: 'file:///C:/a\\b' },
            { name: 'another protocol', url: 'https://example.com/a' },
            { name: 'no URL at all', url: 'not a url' },
        ],
        function(testContext, row) {
            Assert.equal(
                answerOf(() => WindowsPath.fromFileUrl(row.url)),
                answerOf(() => NodeUrl.fileURLToPath(row.url, { windows: true })),
            );
        },
    );
});

/*
 * The globs the house writes, from the suite manifests, the lint configurations' stated reasons, the GraphQL code
 * generator's metadata and the parity tests, each matched against every path below.
 */
const houseGlobs = [
    '**/*.test.ts',
    'libraries/**',
    'modules/tasks/data/attachments/**',
    'data/conversations/**',
    './libraries/structure/source/api/graphql/schemas/**/*.json',
    '**/next-env.d.ts',
    '**/*.test.{ts,tsx,mts,cts,js,jsx,mjs,cjs}',
    '**/eslint.config.{ts,mts,cts,js,mjs,cjs}',
    '**/*.{ts,tsx,mts,mjs}',
    '**/*.{js,mjs,cjs}',
    '**/*.js',
    '**/*.generated.*',
    '**/graphql/GraphQl*.generated.ts',
    '**/libraries/nexus/**',
    'modules/**',
    '**/package.json',
    'source/*.{ts,tsx}',
] as const;

/*
 * Globs in every supported form, the awkward ones most of all: '**' in every place, braces listed, nested, empty and
 * unclosed, classes with ranges, dots, and characters a glob might read as its own. Every letter is lowercase, since
 * Node ignores the case of a glob's magic on macOS and keeps it on Linux, so a row with no capitals is answered alike
 * on both.
 */
const awkwardGlobs = [
    '*',
    '**',
    '**/*',
    '**/*.ts',
    '**/x/**',
    'a/**',
    'a/**/b',
    'a/**/**/b',
    '**/..',
    '**/../b/c',
    'a/../b',
    'a/./b',
    './a',
    'a//b',
    '/a/*',
    '*/b',
    'a*',
    '*a*',
    '***',
    '*.*',
    '.*',
    '*.',
    '?',
    '??',
    '?.ts',
    'a?c',
    '[ab]',
    '[a-c]*',
    '[c-a]',
    '[]]',
    '[a-]',
    '[.]a',
    '[',
    'a]',
    '{a,b}',
    '{a,b}/c',
    '{,a}',
    '{,}',
    '{a}',
    '{}a',
    '{a,{b,c}}',
    '{{a,b}}',
    '{a,b',
    `\${a,b}`,
    '(a|b)',
    'a+b',
    '#a',
    'a\\b',
    'é*',
    'a b',
] as const;

const globPaths = [
    'a',
    'b',
    'c',
    'ab',
    'abc',
    'ba',
    'a/b',
    'a/b/c',
    'a/c',
    'a/x/b',
    'a/x/y/b',
    'b/c',
    'x/a/x/y',
    '.a',
    'a/.b',
    'a/.x/b',
    '.git/a',
    'a.ts',
    'b.ts',
    'a.b.ts',
    '.ts',
    'x/a.ts',
    'x/.y/a.ts',
    'a.',
    ']',
    '-',
    'a]',
    '#a',
    `\${a,b}`,
    '{}a',
    '{a}',
    '{a,b',
    '(a|b)',
    'a+b',
    'é',
    'éa',
    'a b',
    '/a/b',
    'a/',
    './a',
    '../a',
    'a/../b',
    '..',
    '.',
    'modules/os/positions/suites/RunSuites.test.ts',
    'modules/os/positions/suites/RunSuites.ts',
    'modules/tasks/data/attachments/x/photo.png',
    'data/conversations/2026/a.jsonl',
    'libraries/structure/source/api/graphql/schemas/Post.json',
    './libraries/structure/source/api/graphql/schemas/Post.json',
    'libraries/structure/source/api/graphql/GraphQlOperations.generated.ts',
    'libraries/structure/libraries/nexus/source/file-system/Path.ts',
    'app/next-env.d.ts',
    'eslint.config.mjs',
    'x/y.test.tsx',
    'package.json',
    'modules/os/package.json',
    'node_modules/.bin/package.json',
    'source/Path.tsx',
    'source/.cache/Path.ts',
] as const;

Test.group('matches a glob as Node does', function() {
    Test.case('answers every path as node:path.posix.matchesGlob does, for the globs the house writes', function() {
        for(const glob of houseGlobs) {
            for(const path of globPaths) {
                // PortablePath normalizes the path first, so './a' is 'a' and 'a/../b' is 'b', and drops the glob's
                // leading './' to match.
                const normalized = NodePath.posix.normalize(path);
                Assert.equal(
                    pathMatchesGlob(normalized, glob),
                    NodePath.posix.matchesGlob(normalized, glob),
                    `${named(path)} by ${glob}`,
                );
                Assert.equal(
                    PortablePath.matchesGlob(path, glob),
                    NodePath.posix.matchesGlob(normalized, withoutLeadingCurrentDirectory(glob)),
                    `${named(path)} as written by ${glob}`,
                );
            }
        }
    });

    Test.case('answers every path as node:path.posix.matchesGlob does, for every supported form', function() {
        for(const glob of awkwardGlobs) {
            for(const path of globPaths) {
                const normalized = NodePath.posix.normalize(path);
                Assert.equal(
                    pathMatchesGlob(normalized, glob),
                    NodePath.posix.matchesGlob(normalized, glob),
                    `${named(path)} by ${glob}`,
                );
                Assert.equal(
                    PortablePath.matchesGlob(path, glob),
                    NodePath.posix.matchesGlob(normalized, withoutLeadingCurrentDirectory(glob)),
                    `${named(path)} as written by ${glob}`,
                );
            }
        }
    });

    Test.case(
        "matches a path by the house's GraphQL metadata glob, a leading './' read the same on both sides",
        function() {
            // The path is normalized, so the glob's leading './' goes too: Structure writes its metadata globs as './...'.
            Assert.true(
                PortablePath.matchesGlob(
                    './libraries/structure/source/api/graphql/schemas/Post.json',
                    './libraries/structure/source/api/graphql/schemas/**/*.json',
                ),
            );
            Assert.true(PortablePath.matchesGlob('./x/a/b.json', './x/*/b.json'));
            Assert.true(PortablePath.matchesGlob('x/a/b.json', './x/*/b.json'));
            Assert.true(PortablePath.matchesGlob('./x/a/b.json', 'x/*/b.json'));
            Assert.false(PortablePath.matchesGlob('./y/a/b.json', './x/*/b.json'));
        },
    );

    Test.table(
        'refuses syntax past the supported set, naming it, rather than match in a way that might differ from Node',
        [
            { name: 'an extglob', glob: '+(a|b)', syntax: /extglob \+\(/u },
            { name: 'a negating extglob', glob: 'x/!(a).ts', syntax: /extglob !\(/u },
            { name: 'an extglob a brace writes', glob: '*{,a}(b)', syntax: /extglob \*\(/u },
            { name: 'a POSIX class', glob: '[[:alpha:]]*', syntax: /POSIX class/u },
            { name: 'a class negated by !', glob: '[!a]*', syntax: /negated/u },
            { name: 'a class negated by ^', glob: 'x/[^a]', syntax: /negated/u },
            { name: 'a numeric range', glob: 'v{1..3}', syntax: /range \{1\.\.3\}/u },
            { name: 'a letter range', glob: '{a..c}', syntax: /range/u },
            { name: 'a leading !', glob: '!**/*.ts', syntax: /starts with '!'/u },
        ],
        function(testContext, row) {
            Assert.throws(() => PortablePath.matchesGlob('a', row.glob), { name: 'RangeError', message: row.syntax });
        },
    );

    Test.case('reads a class of one character as that character, as Node does', function() {
        // A bracket holding one character is no class at all, so 'a/[b]' matches only 'a/b'.
        Assert.true(PortablePath.matchesGlob('a/b', 'a/[b]'));
        Assert.false(PortablePath.matchesGlob('a/c', 'a/[b]'));
    });

    Test.case('keeps letter case on every host, as Node keeps it on Linux', function() {
        // Node on macOS ignores the case of a glob's magic, so there 'x.TS' matches '*.ts'; a portable glob does not.
        Assert.false(PortablePath.matchesGlob('source/x.TS', 'source/*.ts'));
        Assert.false(PortablePath.matchesGlob('Source/x.ts', 'source/*.ts'));
        Assert.true(PortablePath.matchesGlob('Source/X.ts', 'Source/X.ts'));
    });

    Test.case('refuses an empty pattern', function() {
        Assert.throws(() => PortablePath.matchesGlob('a', ''), { name: 'RangeError', message: /pattern/u });
    });
});
