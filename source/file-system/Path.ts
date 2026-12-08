/*
 * Paths as text: joining them, the parts of a name, absolute and relative, whether one is inside another, and the
 * module's own files. Pure, so nothing here touches the disk or asks the process where it stands. It is the proving
 * ground for Adamic's `adamic:file-system/Path`.
 *
 * Two forms, with the same calls:
 * - `Path` is a path on this machine, in its own separator, as File and Directory take it.
 * - `PortablePath` is a path written with `/` wherever the code runs: a storage key, a path on a remote Linux machine,
 *   a path relative to a root kept as a key, a glob. Keeping it apart from Path means code that builds a key for R2 or
 *   a path for a server reads as doing so, and never picks up this machine's separator.
 *
 * Where Node's path module is quietly wrong, these refuse instead, with a RangeError, since each is the caller's bug:
 * - An empty path. Node reads one as the working directory, so `process.env.HOME ?? ''` joined onto 'Library' became
 *   the relative path 'Library' and wrote wherever the process stood.
 * - A comparison of one absolute path and one relative, or of a relative path that climbs above where it starts. Node
 *   resolves those against the working directory without saying so, and the `ahra` launcher changes that directory
 *   before a command runs, so the answer named somewhere the caller never meant.
 * - A relative base for Path.absolute, for the same reason: the base is always named.
 *
 * Containment is answered once, by isWithin, rather than by each caller's own prefix test, which was written about
 * fifteen ways: a shared prefix (`/a/bc` against `/a/b`) read as inside, and a child named `..x` as outside.
 *
 * A const object rather than plain exports, though every call is pure, so that both forms answer to the same names:
 * `Path.directory(file)` and `PortablePath.directory(key)` read alike and differ only in what they hold.
 */

// Dependencies - Node
import * as NodePath from 'node:path';
import * as NodeUrl from 'node:url';

// Dependencies - Nexus
import { parseUrl } from '@nexus/source/protocols/url/Url';

// The calls both forms answer, each in its own separator.
export interface PathFormInterface {
    // What separates one name from the next: this machine's for Path ('/' on macOS and Linux), always '/' for
    // PortablePath.
    readonly separator: string;
    /*
     * The segments joined and normalized: `.` and `..` worked out, doubled separators made one. An empty segment after
     * the first is skipped. An empty first segment is refused, since it is most often a root that was missing.
     */
    readonly join: (first: string, ...rest: string[]) => string;
    // The path with `.` and `..` worked out and doubled separators made one, keeping a trailing separator as written.
    readonly normalize: (path: string) => string;
    // Everything before the last name: '/photos' for '/photos/Beach.JPG', '.' for a bare name.
    readonly directory: (path: string) => string;
    // The last name, extension and all: 'Beach.JPG'. A trailing separator is passed over.
    readonly name: (path: string) => string;
    /*
     * The last name without its extension: 'Beach' for 'Beach.JPG', 'day.tar' for 'day.tar.gz', '.bashrc' for
     * '.bashrc'. stem and extension together always spell name.
     */
    readonly stem: (path: string) => string;
    /*
     * The extension of the last name, from its last dot, as written: '.JPG', '.gz', or '' for none. A name that only
     * starts with a dot, '.bashrc', has none. Its case is kept, so stem and extension recompose the name; a caller that
     * asks what kind of file it is lowercases it there.
     */
    readonly extension: (path: string) => string;
    readonly isAbsolute: (path: string) => boolean;
    /*
     * The path made absolute: a relative one joined onto base, an absolute one kept where it points. Either is
     * normalized, with no trailing separator. base must be absolute, so the answer never depends on the working
     * directory; a command's argument is made absolute against the directory the command was run from.
     */
    readonly absolute: (path: string, base: string) => string;
    /*
     * The way from root to path: 'modules/os', '../phi', or '.' for the root itself, never Node's empty path. Both must
     * be absolute, or both relative with neither climbing above where it starts, so the answer is the same wherever
     * the process stands.
     */
    readonly relative: (path: string, root: string) => string;
    /*
     * Whether path is root or anywhere under it, judged by their text alone, with `.` and `..` worked out. A sibling that
     * shares root as a prefix is outside, and a child named `..x` is inside. Takes the same pairs relative does. A link
     * is not followed; to judge where a link lands, compare the real paths File.realPath answers.
     */
    readonly isWithin: (path: string, root: string) => boolean;
}

// Where a module was loaded from, as its `import.meta` says: only its url is read.
export interface PathModuleInterface {
    readonly url: string;
}

export interface PathInterface extends PathFormInterface {
    // The separator between directories in the process search path.
    readonly listSeparator: string;
    // The path written with `/`, as a key or a glob reads it. On macOS and Linux, the path as it is.
    readonly toPortable: (path: string) => string;
    /*
     * The path under root, written with `/`, as a portable key: 'photos/2026/beach.jpg', or '.' for the root itself.
     * Undefined when path is outside root, so a key never starts with '..'. Takes the same pairs relative does.
     */
    readonly portableRelative: (path: string, root: string) => string | undefined;
    /*
     * The path with a leading `~` read as homeDirectory: '~' alone, or '~/' and what follows. '~other/x', another
     * user's home, and a `~` anywhere else are left as written, since only the shell knows those. homeDirectory must be
     * absolute, so a home read from an unset variable, '' or 'undefined', is refused rather than built into a path.
     */
    readonly expandHome: (path: string, homeDirectory: string) => string;
    /*
     * An absolute path under homeDirectory written from `~`, '~/Drive/notes.md', so a line can show a path without
     * naming whose home it is. Any other path is answered as written.
     */
    readonly abbreviateHome: (path: string, homeDirectory: string) => string;
    /*
     * The file of the module whose `import.meta` is given, read from its url. The url is read rather than
     * `import.meta.dirname` or `import.meta.filename` because Turbopack hands a module an `import.meta` with only `url`
     * on it, so those are undefined in a Next server while url names the file correctly.
     */
    readonly moduleFile: (module: PathModuleInterface) => string;
    // The directory of the module whose `import.meta` is given, read from its url as moduleFile reads it.
    readonly moduleDirectory: (module: PathModuleInterface) => string;
    // A path beside the module whose `import.meta` is given: Path.besideModule(import.meta, 'tests', 'Sample.json').
    readonly besideModule: (module: PathModuleInterface, first: string, ...rest: string[]) => string;
    /*
     * An absolute path as a file URL, with what a URL reads as its own escaped ('#', '?', '%', a space), as a dynamic
     * import() takes it. A relative path is refused, since Node would resolve it against the working directory.
     */
    readonly toFileUrl: (path: string) => string;
    // The path a file URL names, with its escapes decoded. A URL of another protocol is refused.
    readonly fromFileUrl: (url: string | URL) => string;
}

export interface PortablePathInterface extends PathFormInterface {
    /*
     * Whether the path matches the pattern, or any of a list of them, as Node's matchesGlob reads a glob: `*` within
     * a name, `**` across names, `{a,b}` for either, letter case kept. A `**` passes over a name that starts with a dot,
     * so 'source/.cache/x.ts' doesn't match '**' + '/*.ts'. The path is normalized first, so './source/x.ts' matches
     * as 'source/x.ts' does. An empty list matches nothing; an empty pattern is refused.
     */
    readonly matchesGlob: (path: string, patterns: string | readonly string[]) => boolean;
}

// What the calls use of a path module, in the house's words, for this machine's separator or for '/'.
interface PathPlatformInterface {
    readonly separator: string;
    readonly join: (...paths: string[]) => string;
    readonly normalize: (path: string) => string;
    readonly resolve: (...paths: string[]) => string;
    readonly relative: (from: string, to: string) => string;
    readonly directory: (path: string) => string;
    readonly name: (path: string) => string;
    readonly extension: (path: string) => string;
    readonly isAbsolute: (path: string) => boolean;
    readonly matchesGlob: (path: string, pattern: string) => boolean;
}

/*
 * Node's path module in the house's words. This is the one place its shortened names (sep, dirname, basename, extname)
 * are read, so everything below says separator, directory, name and extension.
 */
function pathPlatformOf(nodePath: typeof NodePath.posix): PathPlatformInterface {
    return {
        separator: nodePath.sep,
        join: function(...paths) {
            return nodePath.join(...paths);
        },
        normalize: function(path) {
            return nodePath.normalize(path);
        },
        resolve: function(...paths) {
            return nodePath.resolve(...paths);
        },
        relative: function(from, to) {
            return nodePath.relative(from, to);
        },
        directory: function(path) {
            return nodePath.dirname(path);
        },
        name: function(path) {
            return nodePath.basename(path);
        },
        extension: function(path) {
            return nodePath.extname(path);
        },
        isAbsolute: function(path) {
            return nodePath.isAbsolute(path);
        },
        matchesGlob: function(path, pattern) {
            return nodePath.matchesGlob(path, pattern);
        },
    };
}

// This machine's paths, in its own separator.
const localPlatform = pathPlatformOf(NodePath);

// Paths written with '/' wherever the code runs.
const portablePlatform = pathPlatformOf(NodePath.posix);

// Refuses an empty path, which names nothing and which Node would read as the working directory.
function refuseEmpty(path: string, call: string, what: string): void {
    if(path === '') {
        throw new RangeError(
            `${call} was given an empty ${what}, which names nothing; it is most often a value that was missing`,
        );
    }
}

// Whether a relative path climbs above where it starts: '..' itself, or '..' as its first name. A name that only
// starts with two dots, '..x', is a child like any other.
function climbs(platform: PathPlatformInterface, relative: string): boolean {
    return relative === '..' || relative.startsWith(`..${platform.separator}`);
}

/*
 * The way from root to path in Node's own terms, '' for the root itself, refusing a pair whose answer would depend on
 * the working directory. Two relative paths that don't climb are placed under the platform's root, where Node compares
 * them without reading the working directory, and the way between them is the same as under any other directory.
 */
function relativeBetween(platform: PathPlatformInterface, path: string, root: string, call: string): string {
    refuseEmpty(path, call, 'path');
    refuseEmpty(root, call, 'root');
    const pathIsAbsolute = platform.isAbsolute(path);
    if(pathIsAbsolute !== platform.isAbsolute(root)) {
        throw new RangeError(
            `${call} was given one absolute and one relative path (${path} and ${root}), which only the working ` +
                'directory could compare; make both absolute first',
        );
    }
    if(pathIsAbsolute) {
        return platform.relative(root, path);
    }
    for(const each of [path, root]) {
        if(climbs(platform, platform.normalize(each))) {
            throw new RangeError(
                `${call} was given ${each}, which climbs above where it starts, so only the working directory could ` +
                    'place it; make both absolute first',
            );
        }
    }
    return platform.relative(platform.join(platform.separator, root), platform.join(platform.separator, path));
}

// Whether a way from relativeBetween stays at or under its root. An absolute way is Windows's answer for two drives.
function staysWithin(platform: PathPlatformInterface, relative: string): boolean {
    return !climbs(platform, relative) && !platform.isAbsolute(relative);
}

// The calls both forms answer, over the Node path module of the form's separator, each refusal naming the form.
function pathForm(platform: PathPlatformInterface, formName: 'Path' | 'PortablePath'): PathFormInterface {
    return {
        separator: platform.separator,
        join: function(first, ...rest) {
            refuseEmpty(first, `${formName}.join`, 'first segment');
            return platform.join(first, ...rest);
        },
        normalize: function(path) {
            refuseEmpty(path, `${formName}.normalize`, 'path');
            return platform.normalize(path);
        },
        directory: function(path) {
            refuseEmpty(path, `${formName}.directory`, 'path');
            return platform.directory(path);
        },
        name: function(path) {
            refuseEmpty(path, `${formName}.name`, 'path');
            return platform.name(path);
        },
        stem: function(path) {
            refuseEmpty(path, `${formName}.stem`, 'path');
            const name = platform.name(path);
            return name.slice(0, name.length - platform.extension(name).length);
        },
        extension: function(path) {
            refuseEmpty(path, `${formName}.extension`, 'path');
            return platform.extension(path);
        },
        isAbsolute: function(path) {
            refuseEmpty(path, `${formName}.isAbsolute`, 'path');
            return platform.isAbsolute(path);
        },
        absolute: function(path, base) {
            refuseEmpty(path, `${formName}.absolute`, 'path');
            refuseEmpty(base, `${formName}.absolute`, 'base');
            if(!platform.isAbsolute(base)) {
                throw new RangeError(
                    `${formName}.absolute was given the base ${base}, which is not absolute, so the answer would ` +
                        'depend on the working directory',
                );
            }
            // resolve reads the working directory only when no segment is absolute, and base always is.
            return platform.resolve(base, path);
        },
        relative: function(path, root) {
            const relative = relativeBetween(platform, path, root, `${formName}.relative`);
            return relative === '' ? '.' : relative;
        },
        isWithin: function(path, root) {
            return staysWithin(platform, relativeBetween(platform, path, root, `${formName}.isWithin`));
        },
    };
}

// Refuses a home directory that is not absolute: '' or 'undefined' from an unset variable, or a relative one.
function refuseRelativeHome(homeDirectory: string, call: string): void {
    if(!localPlatform.isAbsolute(homeDirectory)) {
        throw new RangeError(
            `${call} was given '${homeDirectory}' as the home directory, which is not absolute; a home read from an ` +
                'unset variable is the usual cause',
        );
    }
}

// The path a file URL names, refusing a URL of another protocol.
function pathOfFileUrl(url: URL, call: string): string {
    if(url.protocol !== 'file:') {
        throw new RangeError(`${call} reads a file URL, and was given a ${url.protocol} URL`);
    }
    return NodeUrl.fileURLToPath(url);
}

// The path the text of a file URL names, refusing text that is no URL as pathOfFileUrl refuses another protocol.
function pathOfFileUrlText(text: string, call: string): string {
    const parsed = parseUrl(text);
    if(parsed.outcome === 'Failure') {
        throw new RangeError(`${call} was given text that ${parsed.message}`);
    }
    return pathOfFileUrl(parsed.url, call);
}

export const Path: PathInterface = {
    ...pathForm(localPlatform, 'Path'),
    listSeparator: NodePath.delimiter,
    toPortable: function(path) {
        refuseEmpty(path, 'Path.toPortable', 'path');
        return path.split(localPlatform.separator).join('/');
    },
    portableRelative: function(path, root) {
        const relative = relativeBetween(localPlatform, path, root, 'Path.portableRelative');
        if(!staysWithin(localPlatform, relative)) {
            return undefined;
        }
        return relative === '' ? '.' : relative.split(localPlatform.separator).join('/');
    },
    expandHome: function(path, homeDirectory) {
        refuseRelativeHome(homeDirectory, 'Path.expandHome');
        refuseEmpty(path, 'Path.expandHome', 'path');
        if(path === '~') {
            return localPlatform.normalize(homeDirectory);
        }
        if(path.startsWith(`~${localPlatform.separator}`) || path.startsWith('~/')) {
            return localPlatform.join(homeDirectory, path.slice(2));
        }
        return path;
    },
    abbreviateHome: function(path, homeDirectory) {
        refuseRelativeHome(homeDirectory, 'Path.abbreviateHome');
        refuseEmpty(path, 'Path.abbreviateHome', 'path');
        if(!localPlatform.isAbsolute(path)) {
            return path;
        }
        const relative = localPlatform.relative(homeDirectory, path);
        if(!staysWithin(localPlatform, relative)) {
            return path;
        }
        return relative === '' ? '~' : `~${localPlatform.separator}${relative}`;
    },
    moduleFile: function(module) {
        return pathOfFileUrlText(module.url, 'Path.moduleFile');
    },
    moduleDirectory: function(module) {
        return localPlatform.directory(pathOfFileUrlText(module.url, 'Path.moduleDirectory'));
    },
    besideModule: function(module, first, ...rest) {
        refuseEmpty(first, 'Path.besideModule', 'first segment');
        return localPlatform.join(
            localPlatform.directory(pathOfFileUrlText(module.url, 'Path.besideModule')),
            first,
            ...rest,
        );
    },
    toFileUrl: function(path) {
        refuseEmpty(path, 'Path.toFileUrl', 'path');
        if(!localPlatform.isAbsolute(path)) {
            throw new RangeError(
                `Path.toFileUrl was given ${path}, which is not absolute; make it absolute first, since a URL can't ` +
                    'be relative to the working directory',
            );
        }
        return NodeUrl.pathToFileURL(path).href;
    },
    fromFileUrl: function(url) {
        return typeof url === 'string'
            ? pathOfFileUrlText(url, 'Path.fromFileUrl')
            : pathOfFileUrl(url, 'Path.fromFileUrl');
    },
};

export const PortablePath: PortablePathInterface = {
    ...pathForm(portablePlatform, 'PortablePath'),
    matchesGlob: function(path, patterns) {
        refuseEmpty(path, 'PortablePath.matchesGlob', 'path');
        const patternList = typeof patterns === 'string' ? [patterns] : patterns;
        for(const pattern of patternList) {
            refuseEmpty(pattern, 'PortablePath.matchesGlob', 'pattern');
        }
        const normalized = portablePlatform.normalize(path);
        return patternList.some(function(pattern) {
            return portablePlatform.matchesGlob(normalized, pattern);
        });
    },
};
