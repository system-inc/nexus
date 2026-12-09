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
 *
 * Written in plain TypeScript, each call answering as Node's path.posix and url answer (Path.test.ts holds them to it
 * on a table of cases), so a caller that only joins or compares paths reaches no node: module and loads in a browser
 * or a Worker. The house runs on macOS and Linux, whose separator is '/', so Path's form is the posix one there. A
 * Windows form, with drive letters, network share paths and letter case ignored, is not written yet, so on Windows
 * each call to Path throws a RangeError saying so rather than answer posix; PortablePath answers there as anywhere.
 */

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { pathMatchesGlob } from '@nexus/source/file-system/PathGlob';
import { decodeUrlComponent, parseUrl } from '@nexus/source/protocols/url/Url';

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
    /*
     * The path a file URL names, with its escapes decoded. A URL of another protocol, one naming a host, and one with
     * an escaped '/' are refused.
     */
    readonly fromFileUrl: (url: string | URL) => string;
}

export interface PortablePathInterface extends PathFormInterface {
    /*
     * Whether the path matches the pattern, or any of a list of them, as Node's matchesGlob reads a glob on Linux
     * (PathGlob.ts): `*` within a name, `**` across names, `{a,b}` for either, letter case kept on every host. A `**`
     * passes over a name that starts with a dot, so 'source/.cache/x.ts' doesn't match '**' + '/*.ts'. The path is
     * normalized first, so './source/x.ts' matches as 'source/x.ts' does. An empty list matches nothing; an empty
     * pattern is refused.
     */
    readonly matchesGlob: (path: string, patterns: string | readonly string[]) => boolean;
}

// The path rules the calls are built on, each answering as Node's path.posix call of the same purpose answers.
interface PathPlatformInterface {
    readonly separator: string;
    // The segments, the empty ones skipped, joined and normalized; '.' when every one is empty.
    readonly join: (...paths: string[]) => string;
    readonly normalize: (path: string) => string;
    // path made absolute against base, which is absolute, so the working directory is never read.
    readonly resolve: (base: string, path: string) => string;
    // The way from one absolute path to another, '' when they are the same.
    readonly relative: (from: string, to: string) => string;
    readonly directory: (path: string) => string;
    readonly name: (path: string) => string;
    readonly extension: (path: string) => string;
    readonly isAbsolute: (path: string) => boolean;
}

const slashCode = 0x2f;
const dotCode = 0x2e;

/*
 * The path with `.` and `..` worked out and doubled separators made one, without its leading or trailing separator,
 * as Node's normalizeString writes it. A `..` that climbs above the start is kept when aboveRoot allows it, as a
 * relative path keeps it, and dropped otherwise, as an absolute path drops it.
 */
function normalizeNames(path: string, aboveRoot: boolean): string {
    let result = '';
    let lastNameLength = 0;
    let lastSlash = -1;
    let dots = 0;
    let code = 0;
    for(let index = 0; index <= path.length; index++) {
        if(index < path.length) {
            code = path.charCodeAt(index);
        }
        else if(code === slashCode) {
            break;
        }
        else {
            code = slashCode;
        }
        if(code === slashCode) {
            if(lastSlash === index - 1 || dots === 1) {
                // A doubled separator or a `.`: nothing to write.
            }
            else if(dots === 2) {
                if(
                    result.length < 2 ||
                    lastNameLength !== 2 ||
                    result.charCodeAt(result.length - 1) !== dotCode ||
                    result.charCodeAt(result.length - 2) !== dotCode
                ) {
                    if(result.length > 2) {
                        const lastSlashIndex = result.lastIndexOf('/');
                        if(lastSlashIndex === -1) {
                            result = '';
                            lastNameLength = 0;
                        }
                        else {
                            result = result.slice(0, lastSlashIndex);
                            lastNameLength = result.length - 1 - result.lastIndexOf('/');
                        }
                        lastSlash = index;
                        dots = 0;
                        continue;
                    }
                    else if(result.length !== 0) {
                        result = '';
                        lastNameLength = 0;
                        lastSlash = index;
                        dots = 0;
                        continue;
                    }
                }
                if(aboveRoot) {
                    result += result.length > 0 ? '/..' : '..';
                    lastNameLength = 2;
                }
            }
            else {
                result += result.length > 0 ? `/${path.slice(lastSlash + 1, index)}` : path.slice(lastSlash + 1, index);
                lastNameLength = index - lastSlash - 1;
            }
            lastSlash = index;
            dots = 0;
        }
        else if(code === dotCode && dots !== -1) {
            dots++;
        }
        else {
            dots = -1;
        }
    }
    return result;
}

function isAbsolutePath(path: string): boolean {
    return path.charCodeAt(0) === slashCode;
}

function normalizePath(path: string): string {
    if(path.length === 0) {
        return '.';
    }
    const isAbsolute = isAbsolutePath(path);
    const trailingSeparator = path.charCodeAt(path.length - 1) === slashCode;
    const names = normalizeNames(path, !isAbsolute);
    if(names.length === 0) {
        if(isAbsolute) {
            return '/';
        }
        return trailingSeparator ? './' : '.';
    }
    const withTrailing = trailingSeparator ? `${names}/` : names;
    return isAbsolute ? `/${withTrailing}` : withTrailing;
}

// An absolute path normalized with no trailing separator, as Node's resolve answers one.
function resolveAbsolute(path: string): string {
    return `/${normalizeNames(path, false)}`;
}

/*
 * The way from one absolute path to another, as Node's relative answers it: up from `from` to the longest shared
 * directory, then down to `to`.
 */
function relativeBetweenAbsolute(fromPath: string, toPath: string): string {
    if(fromPath === toPath) {
        return '';
    }
    const from = resolveAbsolute(fromPath);
    const to = resolveAbsolute(toPath);
    if(from === to) {
        return '';
    }
    // Each starts after its leading '/'.
    const fromLength = from.length - 1;
    const toLength = to.length - 1;
    const length = fromLength < toLength ? fromLength : toLength;
    let lastCommonSeparator = -1;
    let index = 0;
    for(; index < length; index++) {
        const fromCode = from.charCodeAt(1 + index);
        if(fromCode !== to.charCodeAt(1 + index)) {
            break;
        }
        else if(fromCode === slashCode) {
            lastCommonSeparator = index;
        }
    }
    if(index === length) {
        if(toLength > length) {
            if(to.charCodeAt(1 + index) === slashCode) {
                // from is the whole of to's start: '/a/b' to '/a/b/c'.
                return to.slice(1 + index + 1);
            }
            if(index === 0) {
                // from is the root: '/' to '/a'.
                return to.slice(1 + index);
            }
        }
        else if(fromLength > length) {
            if(from.charCodeAt(1 + index) === slashCode) {
                // to is the whole of from's start: '/a/b/c' to '/a/b'.
                lastCommonSeparator = index;
            }
            else if(index === 0) {
                // to is the root: '/a/b' to '/'.
                lastCommonSeparator = 0;
            }
        }
    }
    let climb = '';
    for(index = 1 + lastCommonSeparator + 1; index <= from.length; index++) {
        if(index === from.length || from.charCodeAt(index) === slashCode) {
            climb += climb.length === 0 ? '..' : '/..';
        }
    }
    return `${climb}${to.slice(1 + lastCommonSeparator)}`;
}

function directoryOf(path: string): string {
    if(path.length === 0) {
        return '.';
    }
    const hasRoot = isAbsolutePath(path);
    let end = -1;
    let matchedSlash = true;
    for(let index = path.length - 1; index >= 1; index--) {
        if(path.charCodeAt(index) === slashCode) {
            if(!matchedSlash) {
                end = index;
                break;
            }
        }
        else {
            matchedSlash = false;
        }
    }
    if(end === -1) {
        return hasRoot ? '/' : '.';
    }
    if(hasRoot && end === 1) {
        // Node keeps a leading '//', which posix leaves to the system to read.
        return '//';
    }
    return path.slice(0, end);
}

function nameOf(path: string): string {
    let start = 0;
    let end = -1;
    let matchedSlash = true;
    for(let index = path.length - 1; index >= 0; index--) {
        if(path.charCodeAt(index) === slashCode) {
            if(!matchedSlash) {
                start = index + 1;
                break;
            }
        }
        else if(end === -1) {
            matchedSlash = false;
            end = index + 1;
        }
    }
    if(end === -1) {
        return '';
    }
    return path.slice(start, end);
}

function extensionOf(path: string): string {
    let startDot = -1;
    let startPart = 0;
    let end = -1;
    let matchedSlash = true;
    // Whether a character other than a dot came before the last dot of the last name: 0 for none seen yet, 1 for only
    // dots, -1 for another character.
    let beforeDotState = 0;
    for(let index = path.length - 1; index >= 0; index--) {
        const code = path.charCodeAt(index);
        if(code === slashCode) {
            if(!matchedSlash) {
                startPart = index + 1;
                break;
            }
            continue;
        }
        if(end === -1) {
            matchedSlash = false;
            end = index + 1;
        }
        if(code === dotCode) {
            if(startDot === -1) {
                startDot = index;
            }
            else if(beforeDotState !== 1) {
                beforeDotState = 1;
            }
        }
        else if(startDot !== -1) {
            beforeDotState = -1;
        }
    }
    if(
        startDot === -1 ||
        end === -1 ||
        beforeDotState === 0 ||
        (beforeDotState === 1 && startDot === end - 1 && startDot === startPart + 1)
    ) {
        // No dot, a dot that starts the name, or a name that is '..'.
        return '';
    }
    return path.slice(startDot, end);
}

// Paths written with '/': PortablePath's everywhere, and Path's on macOS and Linux, where the house runs.
const posixPlatform: PathPlatformInterface = {
    separator: '/',
    join: function(...paths) {
        const nonEmpty = paths.filter(function(path) {
            return path.length > 0;
        });
        return nonEmpty.length === 0 ? '.' : normalizePath(nonEmpty.join('/'));
    },
    normalize: normalizePath,
    resolve: function(base, path) {
        return resolveAbsolute(isAbsolutePath(path) ? path : `${base}/${path}`);
    },
    relative: relativeBetweenAbsolute,
    directory: directoryOf,
    name: nameOf,
    extension: extensionOf,
    isAbsolute: isAbsolutePath,
};

// Whether this machine runs Windows, read once from the process where there is one; a browser or a Worker has none.
const hostIsWindows = typeof process === 'object' && process.platform === 'win32';

/*
 * The refusal of a call to Path on Windows, whose form isn't written: answering posix there would write paths Windows
 * reads wrongly, without anyone noticing. A bug of where the code runs, not an ordinary failure, so it throws.
 */
function windowsRefusal(call: string): never {
    throw new RangeError(
        `${call} was called on Windows, where Path has no form yet; it writes posix paths, which Windows would read ` +
            "wrongly. Use PortablePath for paths written with '/'",
    );
}

function refuseWindowsHost(call: string): void {
    if(hostIsWindows) {
        windowsRefusal(call);
    }
}

// Path's rules on Windows: each call refused, so the first use says so rather than answering posix.
const windowsRefusingPlatform: PathPlatformInterface = {
    separator: '/',
    join: function() {
        return windowsRefusal('Path.join');
    },
    normalize: function() {
        return windowsRefusal('Path.normalize');
    },
    resolve: function() {
        return windowsRefusal('Path.absolute');
    },
    relative: function() {
        return windowsRefusal('Path.relative');
    },
    directory: function() {
        return windowsRefusal('Path.directory');
    },
    name: function() {
        return windowsRefusal('Path.name');
    },
    extension: function() {
        return windowsRefusal('Path.extension');
    },
    isAbsolute: function() {
        return windowsRefusal('Path.isAbsolute');
    },
};

// This machine's paths: the posix rules on macOS and Linux, and a refusal on Windows.
const localPlatform = hostIsWindows ? windowsRefusingPlatform : posixPlatform;

// Paths written with '/' wherever the code runs.
const portablePlatform = posixPlatform;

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
 * The way from root to path as the platform's relative answers it, '' for the root itself, refusing a pair whose answer
 * would depend on the working directory. Two relative paths that don't climb are placed under the root '/', where the
 * way between them is the same as under any other directory.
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

// Whether a way from relativeBetween stays at or under its root.
function staysWithin(platform: PathPlatformInterface, relative: string): boolean {
    return !climbs(platform, relative);
}

// The calls both forms answer, over the path rules of the form's separator, each refusal naming the form.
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

/*
 * The path a file URL names, its escapes decoded, as Node's fileURLToPath reads it, refusing a URL of another protocol,
 * one that names a host, and one with an escaped '/', which would read as a separator the URL never had.
 */
function pathOfFileUrl(url: URL, call: string): string {
    if(url.protocol !== 'file:') {
        throw new RangeError(`${call} reads a file URL, and was given a ${url.protocol} URL`);
    }
    if(url.hostname !== '') {
        throw new RangeError(`${call} reads a file URL on this machine, and was given one on ${url.hostname}`);
    }
    if(!url.pathname.includes('%')) {
        return url.pathname;
    }
    if(/%2f/iu.test(url.pathname)) {
        throw new RangeError(`${call} was given a file URL with an escaped '/', which no path on this machine holds`);
    }
    const decoded = decodeUrlComponent(url.pathname);
    if(decoded.outcome === 'Failure') {
        throw new RangeError(`${call} was given a file URL that ${decoded.message}`);
    }
    return decoded.text;
}

// Each character Node's pathToFileURL escapes in a path, by its code: the controls, the space, '"', '#', '%', '<',
// '>', '?', '[', '\', ']', '^', '`', '{', '|', '}', '~' and delete. Every character past ASCII is escaped as its UTF-8.
const fileUrlEscapedCodes = new Set([
    0x20, 0x22, 0x23, 0x25, 0x3c, 0x3e, 0x3f, 0x5b, 0x5c, 0x5d, 0x5e, 0x60, 0x7b, 0x7c, 0x7d, 0x7e, 0x7f,
]);

const hexadecimalDigits = '0123456789ABCDEF';

/*
 * An absolute path as a file URL, as Node's pathToFileURL writes it: normalized, a trailing separator kept, and every
 * character a URL would read as its own, or that isn't ASCII, percent-escaped. Node escapes '~' and the brackets too,
 * where a URL needn't; this matches it.
 */
function fileUrlOfPath(path: string): string {
    let resolved = resolveAbsolute(path);
    if(path.charCodeAt(path.length - 1) === slashCode && resolved.charCodeAt(resolved.length - 1) !== slashCode) {
        resolved += '/';
    }
    let url = 'file://';
    for(const byte of utf8ToBytes(resolved)) {
        if(byte < 0x20 || byte >= 0x80 || fileUrlEscapedCodes.has(byte)) {
            url += `%${hexadecimalDigits.charAt(byte >>> 4)}${hexadecimalDigits.charAt(byte & 0x0f)}`;
        }
        else {
            url += String.fromCharCode(byte);
        }
    }
    return url;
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
    // ':' on macOS and Linux, where the house runs.
    listSeparator: ':',
    toPortable: function(path) {
        refuseWindowsHost('Path.toPortable');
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
        refuseWindowsHost('Path.moduleFile');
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
        return fileUrlOfPath(path);
    },
    fromFileUrl: function(url) {
        refuseWindowsHost('Path.fromFileUrl');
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
            return pathMatchesGlob(normalized, pattern);
        });
    },
};
