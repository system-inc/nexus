/*
 * Paths as text: joining them, the parts of a name, absolute and relative, whether one is inside another, and the
 * module's own files. Pure, so nothing here touches the disk or asks the process where it stands. It is the proving
 * ground for Adamic's `adamic:file-system/Path`.
 *
 * Three forms, with the same calls:
 * - `Path` is a path on this machine, in its own separator, as File and Directory take it.
 * - `WindowsPath` is a path on a Windows machine wherever the code runs: a drive, 'C:\Users', a network share,
 *   '\\server\share', a device or long path, '\\.\pipe\name' or '\\?\C:\a', either separator read and '\' written.
 *   On Windows it is Path's form; anywhere else it names a path on a remote Windows machine.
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
 * - On Windows, wherever Node would read a working directory for the drive: a path that names a drive and no root,
 *   'C:a', is read against the directory Windows keeps for that drive in the process environment, and a path rooted on
 *   no drive, '\a', takes the drive the process stands on. Each is refused where Node would read that directory: made
 *   absolute against a base on another drive or on none, compared with a path that names a drive, or written as a
 *   file URL.
 *
 * Containment is answered once, by isWithin, rather than by each caller's own prefix test, which was written about
 * fifteen ways: a shared prefix (`/a/bc` against `/a/b`) read as inside, and a child named `..x` as outside. On
 * Windows letter case is ignored there, as Node's relative ignores it, and a path on another drive is outside.
 *
 * A const object rather than plain exports, though every call is pure, so that the forms answer to the same names:
 * `Path.directory(file)` and `PortablePath.directory(key)` read alike and differ only in what they hold.
 *
 * Written in plain TypeScript, each call answering as Node's path.posix, path.win32 and url answer (Path.test.ts holds
 * them to it on tables of cases), so a caller that only joins or compares paths reaches no node: module and loads in a
 * browser or a Worker. The house runs on macOS and Linux, whose separator is '/', so Path's form is the posix one
 * there, and WindowsPath's on Windows; PortablePath answers alike everywhere.
 */

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { pathMatchesGlob } from '@nexus/source/file-system/path/PathGlob';
import { decodeUrlComponent, parseUrl } from '@nexus/source/protocols/Url';

// The calls both forms answer, each in its own separator.
export interface PathFormInterface {
    // What separates one name from the next: this machine's for Path ('/' on macOS and Linux), always '\' for
    // WindowsPath, which reads '/' as one too, and always '/' for PortablePath.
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
     * shares root as a prefix is outside, and a child named `..x` is inside. On Windows letter case is ignored and a
     * path on another drive or share is outside. Takes the same pairs relative does. A link is not followed; to judge
     * where a link lands, compare the real paths File.realPath answers.
     */
    readonly isWithin: (path: string, root: string) => boolean;
}

// Where a module was loaded from, as its `import.meta` says: only its url is read.
export interface PathModuleInterface {
    readonly url: string;
}

export interface PathInterface extends PathFormInterface {
    // The separator between directories in the process search path: ':' on macOS and Linux, ';' on Windows.
    readonly listSeparator: string;
    // The path written with `/`, as a key or a glob reads it: 'C:/Users' for 'C:\Users'. On macOS and Linux, the path as
    // it is.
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
     * normalized first, so './source/x.ts' matches as 'source/x.ts' does, and a pattern's leading './' goes the same
     * way, so './source/*.ts' matches it too. An empty list matches nothing; an empty
     * pattern is refused.
     */
    readonly matchesGlob: (path: string, patterns: string | readonly string[]) => boolean;
}

// The path rules the calls are built on, each answering as Node's path.posix or path.win32 call of the same purpose.
interface PathPlatformInterface {
    readonly separator: string;
    // The segments, the empty ones skipped, joined and normalized; '.' when every one is empty.
    readonly join: (...paths: string[]) => string;
    readonly normalize: (path: string) => string;
    /*
     * path made absolute against base, which is absolute, so the process's working directory is never read. Where
     * Windows would still read a working directory for the drive, the pair is refused with a RangeError naming call.
     */
    readonly resolve: (base: string, path: string, call: string) => string;
    /*
     * The way from one absolute path to another, '' when they are the same, or undefined when only the drive the
     * process stands on could compare them, as on Windows for one path naming a drive and one rooted on none.
     */
    readonly relative: (from: string, to: string) => string | undefined;
    readonly directory: (path: string) => string;
    readonly name: (path: string) => string;
    readonly extension: (path: string) => string;
    readonly isAbsolute: (path: string) => boolean;
    /*
     * The drive a relative path names with no root, 'C:' for 'C:a', which Windows reads against that drive's own
     * working directory, or '' for none, as always with '/'.
     */
    readonly relativeDrive: (path: string) => string;
}

// The rules of a machine's own paths, which a portable path has no need of: a search path, and file URLs.
interface MachinePlatformInterface extends PathPlatformInterface {
    // The separator between directories in the process search path.
    readonly listSeparator: string;
    // An absolute path as a file URL, as Node's pathToFileURL writes it, refusing one it can't write with a RangeError
    // naming call.
    readonly fileUrlOf: (path: string, call: string) => string;
    // The path a file URL names, as Node's fileURLToPath reads it, refusing one it can't read with a RangeError naming
    // call.
    readonly pathOfFileUrl: (url: URL, call: string) => string;
}

const slashCode = 0x2f;
const dotCode = 0x2e;
const backslashCode = 0x5c;
const colonCode = 0x3a;

function isSlash(code: number): boolean {
    return code === slashCode;
}

/*
 * The path with `.` and `..` worked out and doubled separators made one, without its leading or trailing separator,
 * as Node's normalizeString writes it: each character isSeparator accepts read as a separator, and separator written
 * between names. A `..` that climbs above the start is kept when aboveRoot allows it, as a relative path keeps it, and
 * dropped otherwise, as an absolute path drops it.
 */
function normalizeNames(
    path: string,
    aboveRoot: boolean,
    separator: string,
    isSeparator: (code: number) => boolean,
): string {
    let result = '';
    let lastNameLength = 0;
    let lastSlash = -1;
    let dots = 0;
    let code = 0;
    for(let index = 0; index <= path.length; index++) {
        if(index < path.length) {
            code = path.charCodeAt(index);
        }
        else if(isSeparator(code)) {
            break;
        }
        else {
            code = slashCode;
        }
        if(isSeparator(code)) {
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
                        const lastSlashIndex = result.lastIndexOf(separator);
                        if(lastSlashIndex === -1) {
                            result = '';
                            lastNameLength = 0;
                        }
                        else {
                            result = result.slice(0, lastSlashIndex);
                            lastNameLength = result.length - 1 - result.lastIndexOf(separator);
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
                    result += result.length > 0 ? `${separator}..` : '..';
                    lastNameLength = 2;
                }
            }
            else {
                const name = path.slice(lastSlash + 1, index);
                result += result.length > 0 ? `${separator}${name}` : name;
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
    const names = normalizeNames(path, !isAbsolute, '/', isSlash);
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
    return `/${normalizeNames(path, false, '/', isSlash)}`;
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

/*
 * The last name, each character isSeparator accepts read as a separator. Nothing before first is read, so a Windows
 * drive, 'C:', is passed over.
 */
function nameOf(path: string, isSeparator: (code: number) => boolean, first: number): string {
    let start = first;
    let end = -1;
    let matchedSlash = true;
    for(let index = path.length - 1; index >= first; index--) {
        if(isSeparator(path.charCodeAt(index))) {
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

// The extension of the last name, read as nameOf reads it.
function extensionOf(path: string, isSeparator: (code: number) => boolean, first: number): string {
    let startDot = -1;
    let startPart = first;
    let end = -1;
    let matchedSlash = true;
    // Whether a character other than a dot came before the last dot of the last name: 0 for none seen yet, 1 for only
    // dots, -1 for another character.
    let beforeDotState = 0;
    for(let index = path.length - 1; index >= first; index--) {
        const code = path.charCodeAt(index);
        if(isSeparator(code)) {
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
    name: function(path) {
        return nameOf(path, isSlash, 0);
    },
    extension: function(path) {
        return extensionOf(path, isSlash, 0);
    },
    isAbsolute: isAbsolutePath,
    relativeDrive: function() {
        return '';
    },
};

/*
 * Paths on Windows, each call answering as Node's path.win32 call of the same purpose answers, quirks and all. Either
 * separator is read and '\' is written. A path's root is a drive, 'C:\', a network share, '\\server\share', a device
 * or long path, '\\.\' or '\\?\' and what follows, or a lone separator, '\', the root of whichever drive the process
 * stands on.
 */

// The devices Windows reserves a name for in every directory, as Node lists them.
const windowsReservedNames = new Set([
    'CON',
    'PRN',
    'AUX',
    'NUL',
    'COM1',
    'COM2',
    'COM3',
    'COM4',
    'COM5',
    'COM6',
    'COM7',
    'COM8',
    'COM9',
    'LPT1',
    'LPT2',
    'LPT3',
    'LPT4',
    'LPT5',
    'LPT6',
    'LPT7',
    'LPT8',
    'LPT9',
    'COM\u00b9',
    'COM\u00b2',
    'COM\u00b3',
    'LPT\u00b9',
    'LPT\u00b2',
    'LPT\u00b3',
]);

function isWindowsSeparator(code: number): boolean {
    return code === slashCode || code === backslashCode;
}

function isDriveLetter(code: number): boolean {
    return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

/*
 * Whether the text before colonIndex names a reserved device, 'CON' or 'com1', as Node reads it. Node also asks with
 * -1 when there is no colon, which reads the text without its last character; this keeps that.
 */
function isWindowsReservedName(path: string, colonIndex: number): boolean {
    return windowsReservedNames.has(path.slice(0, colonIndex).toUpperCase());
}

// Where the name after a drive starts: 2 for a path that starts with a drive, 'C:', and 0 for any other.
function windowsDriveEnd(path: string): number {
    return path.length >= 2 && isDriveLetter(path.charCodeAt(0)) && path.charCodeAt(1) === colonCode ? 2 : 0;
}

// The server and share a path starting with two separators names, and where the share ends.
interface WindowsShareInterface {
    readonly server: string;
    readonly share: string;
    readonly end: number;
}

/*
 * The share of a path starting with two separators, '\\server\share', as Node's win32 calls find it, or undefined when
 * no share follows the server. A device or long path, '\\.\pipe' or '\\?\C:', is found as one whose server is '.' or
 * '?'.
 */
function windowsShareOf(path: string): WindowsShareInterface | undefined {
    let index = 2;
    while(index < path.length && !isWindowsSeparator(path.charCodeAt(index))) {
        index++;
    }
    if(index === path.length || index === 2) {
        return undefined;
    }
    const server = path.slice(2, index);
    while(index < path.length && isWindowsSeparator(path.charCodeAt(index))) {
        index++;
    }
    if(index === path.length) {
        return undefined;
    }
    const shareStart = index;
    while(index < path.length && !isWindowsSeparator(path.charCodeAt(index))) {
        index++;
    }
    return { server, share: path.slice(shareStart, index), end: index };
}

// Whether a share's server is a device or long path's '.' or '?', which Node reads as the whole root, '\\.' or '\\?'.
function isWindowsDeviceServer(share: WindowsShareInterface): boolean {
    return share.server === '.' || share.server === '?';
}

// A path's root as Node's win32.resolve reads it: the drive or share it names, '' for none, where the rest of the path
// starts, and whether the root is absolute.
interface WindowsRootInterface {
    readonly device: string;
    readonly end: number;
    readonly isAbsolute: boolean;
}

function windowsRootOf(path: string): WindowsRootInterface {
    const code = path.charCodeAt(0);
    if(isWindowsSeparator(code)) {
        if(path.length === 1 || !isWindowsSeparator(path.charCodeAt(1))) {
            return { device: '', end: 1, isAbsolute: true };
        }
        const share = windowsShareOf(path);
        if(share === undefined) {
            // Two separators and no share, '\\server', are rooted on no drive, and their names are kept as names.
            return { device: '', end: 0, isAbsolute: true };
        }
        if(isWindowsDeviceServer(share)) {
            return { device: `\\\\${share.server}`, end: 4, isAbsolute: true };
        }
        return { device: `\\\\${share.server}\\${share.share}`, end: share.end, isAbsolute: true };
    }
    if(path.length > 1 && isDriveLetter(code) && path.charCodeAt(1) === colonCode) {
        const isAbsolute = path.length > 2 && isWindowsSeparator(path.charCodeAt(2));
        return { device: path.slice(0, 2), end: isAbsolute ? 3 : 2, isAbsolute };
    }
    return { device: '', end: 0, isAbsolute: false };
}

/*
 * Paths resolved one onto the next as Node's win32.resolve resolves them, or, where Node would go on to read a working
 * directory, which: the process's own when device is '', or the one Windows keeps for device.
 */
type WindowsResolutionType =
    | { readonly outcome: 'Resolved'; readonly path: string }
    | { readonly outcome: 'NeedsWorkingDirectory'; readonly device: string };

function resolveWindowsPaths(paths: readonly string[]): WindowsResolutionType {
    let resolvedDevice = '';
    let resolvedTail = '';
    let resolvedAbsolute = false;
    for(let index = paths.length - 1; index >= 0; index--) {
        const path = paths[index] ?? '';
        if(path.length === 0) {
            continue;
        }
        const root = windowsRootOf(path);
        if(root.device.length > 0) {
            if(resolvedDevice.length === 0) {
                resolvedDevice = root.device;
            }
            else if(root.device.toLowerCase() !== resolvedDevice.toLowerCase()) {
                // A path on another drive or share has no bearing on this one.
                continue;
            }
        }
        if(resolvedAbsolute) {
            if(resolvedDevice.length > 0) {
                break;
            }
        }
        else {
            resolvedTail = `${path.slice(root.end)}\\${resolvedTail}`;
            resolvedAbsolute = root.isAbsolute;
            if(root.isAbsolute && resolvedDevice.length > 0) {
                break;
            }
        }
    }
    if(!resolvedAbsolute || resolvedDevice.length === 0) {
        return { outcome: 'NeedsWorkingDirectory', device: resolvedDevice };
    }
    return {
        outcome: 'Resolved',
        path: `${resolvedDevice}\\${normalizeNames(resolvedTail, false, '\\', isWindowsSeparator)}`,
    };
}

// The refusal of a path Windows would place by a working directory, naming which.
function windowsWorkingDirectoryRefusal(call: string, given: string, device: string): RangeError {
    if(device === '') {
        return new RangeError(
            `${call} was given ${given}, with no drive or share, so Windows would place it on whichever drive the ` +
                'process stands on; name the drive',
        );
    }
    return new RangeError(
        `${call} was given ${given}, on the drive ${device} with no root, so Windows would read it against the ` +
            `working directory it keeps for ${device}; make it absolute first`,
    );
}

function resolveWindows(base: string, path: string, call: string): string {
    const resolution = resolveWindowsPaths([base, path]);
    if(resolution.outcome === 'NeedsWorkingDirectory') {
        throw windowsWorkingDirectoryRefusal(call, `${path} against ${base}`, resolution.device);
    }
    return resolution.path;
}

function normalizeWindowsPath(path: string): string {
    if(path.length === 0) {
        return '.';
    }
    const code = path.charCodeAt(0);
    if(path.length === 1) {
        return code === slashCode ? '\\' : path;
    }
    let rootEnd = 0;
    let device: string | undefined;
    let isAbsolute = false;
    if(isWindowsSeparator(code)) {
        isAbsolute = true;
        // Two separators with no share after them, '\\server', are read as a lone root and the names after it.
        const share = isWindowsSeparator(path.charCodeAt(1)) ? windowsShareOf(path) : undefined;
        if(!isWindowsSeparator(path.charCodeAt(1))) {
            rootEnd = 1;
        }
        else if(share !== undefined) {
            if(isWindowsDeviceServer(share)) {
                device = `\\\\${share.server}`;
                rootEnd = 4;
                // A reserved device after the prefix, '\\?\COM1:', is part of the root.
                const possibleDevice = path.slice(4, path.indexOf(':') + 1);
                if(isWindowsReservedName(possibleDevice, possibleDevice.length - 1)) {
                    device = `\\\\?\\${possibleDevice}`;
                    rootEnd = 4 + possibleDevice.length;
                }
            }
            else if(share.end === path.length) {
                // A share and nothing after it is written as its root.
                return `\\\\${share.server}\\${share.share}\\`;
            }
            else {
                device = `\\\\${share.server}\\${share.share}`;
                rootEnd = share.end;
            }
        }
    }
    else {
        const colonIndex = path.indexOf(':');
        if(colonIndex === 1 && isDriveLetter(code)) {
            device = path.slice(0, 2);
            rootEnd = 2;
            if(path.length > 2 && isWindowsSeparator(path.charCodeAt(2))) {
                isAbsolute = true;
                rootEnd = 3;
            }
        }
        else if(colonIndex > 0 && isWindowsReservedName(path, colonIndex)) {
            device = path.slice(0, colonIndex + 1);
            rootEnd = colonIndex + 1;
        }
    }
    let tail = rootEnd < path.length ? normalizeNames(path.slice(rootEnd), !isAbsolute, '\\', isWindowsSeparator) : '';
    if(tail.length === 0 && !isAbsolute) {
        tail = '.';
    }
    if(tail.length > 0 && isWindowsSeparator(path.charCodeAt(path.length - 1))) {
        tail += '\\';
    }
    if(!isAbsolute && device === undefined && path.includes(':')) {
        /*
         * A relative path whose normalized names would read as a drive, 'C:a' from 'a\..\C:a', or that holds a name
         * ending in a colon, which Windows may read as a device, keeps a leading '.\', as Node keeps it against
         * CVE-2024-36139, so it stays relative.
         */
        if(tail.length >= 2 && isDriveLetter(tail.charCodeAt(0)) && tail.charCodeAt(1) === colonCode) {
            return `.\\${tail}`;
        }
        let index = path.indexOf(':');
        while(index !== -1) {
            if(index === path.length - 1 || isWindowsSeparator(path.charCodeAt(index + 1))) {
                return `.\\${tail}`;
            }
            index = path.indexOf(':', index + 1);
        }
    }
    if(isWindowsReservedName(path, path.indexOf(':'))) {
        return `.\\${device ?? ''}${tail}`;
    }
    if(device === undefined) {
        return isAbsolute ? `\\${tail}` : tail;
    }
    return isAbsolute ? `${device}\\${tail}` : `${device}${tail}`;
}

function joinWindowsPaths(...paths: string[]): string {
    const nonEmpty = paths.filter(function(path) {
        return path.length > 0;
    });
    const firstPart = nonEmpty[0];
    if(firstPart === undefined) {
        return '.';
    }
    let joined = nonEmpty.join('\\');
    /*
     * A joined path that starts with two or more separators would read as a share, so they are made one, unless the
     * first segment itself starts with exactly two and a name, '\\server', which names a share as join builds it.
     */
    let namesShare = false;
    let separatorCount = 0;
    if(isWindowsSeparator(firstPart.charCodeAt(0))) {
        separatorCount++;
        if(firstPart.length > 1 && isWindowsSeparator(firstPart.charCodeAt(1))) {
            separatorCount++;
            if(firstPart.length > 2) {
                if(isWindowsSeparator(firstPart.charCodeAt(2))) {
                    separatorCount++;
                }
                else {
                    namesShare = true;
                }
            }
        }
    }
    if(!namesShare) {
        while(separatorCount < joined.length && isWindowsSeparator(joined.charCodeAt(separatorCount))) {
            separatorCount++;
        }
        if(separatorCount >= 2) {
            joined = `\\${joined.slice(separatorCount)}`;
        }
    }
    // A name holding a reserved device, `CON:`, leaves the path as joined, each '/' written as '\', as Node leaves it.
    const holdsReservedName = joined.split('\\').some(function(name) {
        const colonIndex = name.indexOf(':');
        return colonIndex !== -1 && isWindowsReservedName(name, colonIndex);
    });
    if(holdsReservedName) {
        return joined.replaceAll('/', '\\');
    }
    return normalizeWindowsPath(joined);
}

function isWindowsAbsolutePath(path: string): boolean {
    return (
        isWindowsSeparator(path.charCodeAt(0)) ||
        (path.length > 2 &&
            isDriveLetter(path.charCodeAt(0)) &&
            path.charCodeAt(1) === colonCode &&
            isWindowsSeparator(path.charCodeAt(2)))
    );
}

function windowsDirectoryOf(path: string): string {
    if(path.length === 0) {
        return '.';
    }
    const code = path.charCodeAt(0);
    if(path.length === 1) {
        return isWindowsSeparator(code) ? path : '.';
    }
    // Where the root ends, kept whole by the answer, -1 for none.
    let rootEnd = -1;
    if(isWindowsSeparator(code)) {
        rootEnd = 1;
        const share = isWindowsSeparator(path.charCodeAt(1)) ? windowsShareOf(path) : undefined;
        if(share !== undefined) {
            if(share.end === path.length) {
                // A share alone is its own directory.
                return path;
            }
            rootEnd = share.end + 1;
        }
    }
    else if(isDriveLetter(code) && path.charCodeAt(1) === colonCode) {
        rootEnd = path.length > 2 && isWindowsSeparator(path.charCodeAt(2)) ? 3 : 2;
    }
    let end = -1;
    let matchedSlash = true;
    for(let index = path.length - 1; index >= Math.max(rootEnd, 0); index--) {
        if(isWindowsSeparator(path.charCodeAt(index))) {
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
        return rootEnd === -1 ? '.' : path.slice(0, rootEnd);
    }
    return path.slice(0, end);
}

// A drive no path names, on which two paths rooted on no drive are placed to compare them.
const standInDrive = 'C:\\';

/*
 * The way from one resolved path to another as Node's win32.relative answers it, letter case ignored: up from `from`
 * to the longest shared directory, then down to `to`, or `to` whole when they share no root.
 */
function relativeBetweenResolvedWindows(fromOriginal: string, toOriginal: string): string {
    if(fromOriginal === toOriginal) {
        return '';
    }
    const from = fromOriginal.toLowerCase();
    const to = toOriginal.toLowerCase();
    if(from === to) {
        return '';
    }
    if(fromOriginal.length !== from.length || toOriginal.length !== to.length) {
        // Lowercasing changed a length, as 'İ' becomes two characters, so the paths are compared name by name.
        const fromNames = fromOriginal.split('\\');
        const toNames = toOriginal.split('\\');
        if(fromNames[fromNames.length - 1] === '') {
            fromNames.pop();
        }
        if(toNames[toNames.length - 1] === '') {
            toNames.pop();
        }
        const length = Math.min(fromNames.length, toNames.length);
        let index = 0;
        for(; index < length; index++) {
            if((fromNames[index] ?? '').toLowerCase() !== (toNames[index] ?? '').toLowerCase()) {
                break;
            }
        }
        if(index === 0) {
            return toOriginal;
        }
        if(index === length) {
            if(toNames.length > length) {
                return toNames.slice(index).join('\\');
            }
            if(fromNames.length > length) {
                return `${'..\\'.repeat(fromNames.length - 1 - index)}..`;
            }
            return '';
        }
        return `${'..\\'.repeat(fromNames.length - index)}${toNames.slice(index).join('\\')}`;
    }
    // Each is read without its leading separators, and without trailing ones, which only a share's root keeps.
    let fromStart = 0;
    while(fromStart < from.length && from.charCodeAt(fromStart) === backslashCode) {
        fromStart++;
    }
    let fromEnd = from.length;
    while(fromEnd - 1 > fromStart && from.charCodeAt(fromEnd - 1) === backslashCode) {
        fromEnd--;
    }
    const fromLength = fromEnd - fromStart;
    let toStart = 0;
    while(toStart < to.length && to.charCodeAt(toStart) === backslashCode) {
        toStart++;
    }
    let toEnd = to.length;
    while(toEnd - 1 > toStart && to.charCodeAt(toEnd - 1) === backslashCode) {
        toEnd--;
    }
    const toLength = toEnd - toStart;
    const length = fromLength < toLength ? fromLength : toLength;
    let lastCommonSeparator = -1;
    let index = 0;
    for(; index < length; index++) {
        const fromCode = from.charCodeAt(fromStart + index);
        if(fromCode !== to.charCodeAt(toStart + index)) {
            break;
        }
        else if(fromCode === backslashCode) {
            lastCommonSeparator = index;
        }
    }
    if(index !== length) {
        if(lastCommonSeparator === -1) {
            // They differ before their first separator, so on another drive or share.
            return toOriginal;
        }
    }
    else {
        if(toLength > length) {
            if(to.charCodeAt(toStart + index) === backslashCode) {
                // from is the whole of to's start: 'C:\a' to 'C:\a\b'.
                return toOriginal.slice(toStart + index + 1);
            }
            if(index === 2) {
                // from is the drive's root: 'C:\' to 'C:\a'.
                return toOriginal.slice(toStart + index);
            }
        }
        if(fromLength > length) {
            if(from.charCodeAt(fromStart + index) === backslashCode) {
                // to is the whole of from's start: 'C:\a\b' to 'C:\a'.
                lastCommonSeparator = index;
            }
            else if(index === 2) {
                // to is the drive's root: 'C:\a\b' to 'C:\'.
                lastCommonSeparator = 3;
            }
        }
        if(lastCommonSeparator === -1) {
            lastCommonSeparator = 0;
        }
    }
    let climb = '';
    for(index = fromStart + lastCommonSeparator + 1; index <= fromEnd; index++) {
        if(index === fromEnd || from.charCodeAt(index) === backslashCode) {
            climb += climb.length === 0 ? '..' : '\\..';
        }
    }
    const rest = toStart + lastCommonSeparator;
    if(climb.length > 0) {
        return `${climb}${toOriginal.slice(rest, toEnd)}`;
    }
    return toOriginal.slice(toOriginal.charCodeAt(rest) === backslashCode ? rest + 1 : rest, toEnd);
}

/*
 * The way from one absolute path to another. Node resolves each against the working directory first, which only
 * matters to a path rooted on no drive, '\a': two such paths are on the same drive, whichever the process stands on,
 * so they are compared on a stand-in drive, and one beside a path that names its drive or share can't be compared.
 */
function relativeBetweenWindows(fromPath: string, toPath: string): string | undefined {
    if(fromPath === toPath) {
        return '';
    }
    const fromNamesDevice = windowsRootOf(fromPath).device !== '';
    if(fromNamesDevice !== (windowsRootOf(toPath).device !== '')) {
        return undefined;
    }
    const from = resolveWindowsPaths(fromNamesDevice ? [fromPath] : [standInDrive, fromPath]);
    const to = resolveWindowsPaths(fromNamesDevice ? [toPath] : [standInDrive, toPath]);
    if(from.outcome === 'NeedsWorkingDirectory' || to.outcome === 'NeedsWorkingDirectory') {
        return undefined;
    }
    return relativeBetweenResolvedWindows(from.path, to.path);
}

// Paths on a Windows machine: Path's on Windows, and WindowsPath's everywhere.
const windowsPlatform: PathPlatformInterface = {
    separator: '\\',
    join: joinWindowsPaths,
    normalize: normalizeWindowsPath,
    resolve: resolveWindows,
    relative: relativeBetweenWindows,
    directory: windowsDirectoryOf,
    name: function(path) {
        return nameOf(path, isWindowsSeparator, windowsDriveEnd(path));
    },
    extension: function(path) {
        return extensionOf(path, isWindowsSeparator, windowsDriveEnd(path));
    },
    isAbsolute: isWindowsAbsolutePath,
    relativeDrive: function(path) {
        return windowsDriveEnd(path) === 2 && !isWindowsSeparator(path.charCodeAt(2)) ? path.slice(0, 2) : '';
    },
};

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
        const relative = platform.relative(root, path);
        if(relative === undefined) {
            throw new RangeError(
                `${call} was given ${path} and ${root}, one naming its drive and one rooted on no drive, which only ` +
                    'the drive the process stands on could compare; name the drive of both',
            );
        }
        return relative;
    }
    /*
     * On Windows two paths on one drive with no root, 'C:a' and 'C:b', are both read against the working directory
     * Windows keeps for that drive, which cancels out as the process's does, so each is compared without its drive. One
     * beside a path on another drive, or beside a plain relative path, is refused.
     */
    const pathDrive = platform.relativeDrive(path);
    const rootDrive = platform.relativeDrive(root);
    if(pathDrive.toLowerCase() !== rootDrive.toLowerCase()) {
        const onDrive = pathDrive === '' ? root : path;
        throw windowsWorkingDirectoryRefusal(call, onDrive, platform.relativeDrive(onDrive));
    }
    const pathOnDrive = path.slice(pathDrive.length);
    const rootOnDrive = root.slice(rootDrive.length);
    for(const [given, onDrive] of [
        [path, pathOnDrive],
        [root, rootOnDrive],
    ] as const) {
        if(climbs(platform, platform.normalize(onDrive))) {
            throw new RangeError(
                `${call} was given ${given}, which climbs above where it starts, so only the working directory ` +
                    'could place it; make both absolute first',
            );
        }
    }
    const relative = platform.relative(
        platform.join(platform.separator, rootOnDrive),
        platform.join(platform.separator, pathOnDrive),
    );
    if(relative === undefined) {
        // Both are placed under the same lone root, so every platform compares them; reaching here is a defect.
        throw new RangeError(`${call} could not compare ${path} and ${root} under one root`);
    }
    return relative;
}

/*
 * Whether a way from relativeBetween stays at or under its root: it doesn't climb, and isn't an absolute path, as
 * Windows answers for a path on another drive or share.
 */
function staysWithin(platform: PathPlatformInterface, relative: string): boolean {
    return !climbs(platform, relative) && !platform.isAbsolute(relative);
}

// The calls every form answers, over the path rules of the form's separator, each refusal naming the form.
function pathForm(
    platform: PathPlatformInterface,
    formName: 'Path' | 'WindowsPath' | 'PortablePath',
): PathFormInterface {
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
            return platform.resolve(base, path, `${formName}.absolute`);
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
function refuseRelativeHome(platform: PathPlatformInterface, homeDirectory: string, call: string): void {
    if(!platform.isAbsolute(homeDirectory)) {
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

// Text as a file URL's path holds it: each character Node's pathToFileURL escapes, and every one past ASCII, written
// as the percent escapes of its UTF-8.
function fileUrlEscaped(text: string): string {
    let escaped = '';
    for(const byte of utf8ToBytes(text)) {
        if(byte < 0x20 || byte >= 0x80 || fileUrlEscapedCodes.has(byte)) {
            escaped += `%${hexadecimalDigits.charAt(byte >>> 4)}${hexadecimalDigits.charAt(byte & 0x0f)}`;
        }
        else {
            escaped += String.fromCharCode(byte);
        }
    }
    return escaped;
}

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
    return `file://${fileUrlEscaped(resolved)}`;
}

// A server name a file URL holds as written, but for letter case: letters, digits, '-', '.' and '_', or an IPv6
// address in brackets.
const fileUrlServerExpression = /^(?:[A-Za-z0-9._-]+|\[[0-9A-Fa-f:.]+\])$/u;

/*
 * The file URL of a Windows path on a server, or on this machine when server is '', its separators written as '/' and
 * its characters escaped as Node escapes them, then read by the URL parser as Node's is, which works out `.` and `..`
 * in a share's path and moves a drive, 'file://C:/a', into the path, 'file:///C:/a'. A server name the URL would cut
 * short or read as another, which Node writes wrongly or stops the process over, is refused, and so is 'localhost',
 * which a URL reads as this machine rather than a server.
 */
function windowsFileUrlOnServer(path: string, server: string, rest: string, call: string): string {
    if(server !== '' && !fileUrlServerExpression.test(server)) {
        throw new RangeError(
            `${call} was given ${path}, on the server ${server}, a name a file URL can't hold as written; name the ` +
                "server by letters, digits, '-', '.' and '_'",
        );
    }
    const parsed = parseUrl(`file://${server}${fileUrlEscaped(rest.replaceAll('\\', '/'))}`);
    if(parsed.outcome === 'Failure') {
        throw new RangeError(`${call} was given ${path}, whose file URL ${parsed.message}`);
    }
    if(server !== '' && parsed.url.hostname === '') {
        throw new RangeError(
            `${call} was given ${path}, on the server ${server}, which a file URL reads as this machine, not a share`,
        );
    }
    return parsed.url.href;
}

/*
 * An absolute Windows path as a file URL, as Node's pathToFileURL writes it on Windows: a drive's path normalized, a
 * trailing separator kept, 'file:///C:/a/', and a share's path as written, its server the URL's host,
 * 'file://server/share/a'. A long path's '\\?\' is passed over, so '\\?\C:\a' is 'file:///C:/a', and a device path's
 * '.' is kept as the host, 'file://./pipe/name', as Node keeps it. A path rooted on no drive is refused, since Node
 * would take the drive the process stands on.
 */
function windowsFileUrlOfPath(path: string, call: string): string {
    let resolved = path;
    if(!path.startsWith('\\\\')) {
        const resolution = resolveWindowsPaths([path]);
        if(resolution.outcome === 'NeedsWorkingDirectory') {
            throw windowsWorkingDirectoryRefusal(call, path, resolution.device);
        }
        resolved = resolution.path;
    }
    if(resolved.startsWith('\\\\')) {
        // A share's path, `\\server\share\a`, or the same written long, `\\?\UNC\server\share\a`.
        const serverStart = resolved.startsWith('\\\\?\\UNC\\') ? 8 : 2;
        const serverEnd = resolved.indexOf('\\', serverStart);
        if(serverEnd === -1) {
            throw new RangeError(`${call} was given ${path}, which names a server and no share`);
        }
        const server = resolved.slice(serverStart, serverEnd);
        if(server === '') {
            throw new RangeError(`${call} was given ${path}, which names no server`);
        }
        // The URL reads a long path's '?' as no host at all, as Node's does.
        return windowsFileUrlOnServer(path, server === '?' ? '' : server, resolved.slice(serverEnd), call);
    }
    if(
        isWindowsSeparator(path.charCodeAt(path.length - 1)) &&
        resolved.charCodeAt(resolved.length - 1) !== backslashCode
    ) {
        resolved += '/';
    }
    return windowsFileUrlOnServer(path, '', resolved, call);
}

/*
 * The Windows path a file URL names, as Node's fileURLToPath reads it on Windows: a URL naming a host is a share's
 * path, 'file://server/share/a' as '\\server\share\a', and any other must name a drive, 'file:///C:/a' as 'C:\a'. An
 * escaped separator, '%2F' or '%5C', is refused, as Node refuses it. So are a drive with no root after it,
 * 'file:///C:', which Windows would read against that drive's working directory, and a server name written in
 * punycode, 'xn--', which Node writes back in unicode by tables this doesn't hold.
 */
function windowsPathOfFileUrl(url: URL, call: string): string {
    if(url.protocol !== 'file:') {
        throw new RangeError(`${call} reads a file URL, and was given a ${url.protocol} URL`);
    }
    if(/%(?:2f|5c)/iu.test(url.pathname)) {
        throw new RangeError(`${call} was given a file URL with an escaped separator, which no Windows path holds`);
    }
    let path = url.pathname.replaceAll('/', '\\');
    if(path.includes('%')) {
        const decoded = decodeUrlComponent(path);
        if(decoded.outcome === 'Failure') {
            throw new RangeError(`${call} was given a file URL that ${decoded.message}`);
        }
        path = decoded.text;
    }
    if(url.hostname !== '') {
        if(/(?:^|\.)xn--/iu.test(url.hostname)) {
            throw new RangeError(
                `${call} was given a file URL on ${url.hostname}, a server name in punycode, which this can't write ` +
                    'back in unicode',
            );
        }
        return `\\\\${url.hostname}${path}`;
    }
    if(!isDriveLetter(path.charCodeAt(1)) || path.charCodeAt(2) !== colonCode) {
        throw new RangeError(
            `${call} was given ${url.href}, which names no drive, and every Windows path starts at one`,
        );
    }
    if(path.length === 3) {
        throw windowsWorkingDirectoryRefusal(call, url.href, path.slice(1));
    }
    return path.slice(1);
}

// The path the text of a file URL names, refusing text that is no URL as the platform refuses another protocol.
function pathOfFileUrlText(platform: MachinePlatformInterface, text: string, call: string): string {
    const parsed = parseUrl(text);
    if(parsed.outcome === 'Failure') {
        throw new RangeError(`${call} was given text that ${parsed.message}`);
    }
    return platform.pathOfFileUrl(parsed.url, call);
}

// Paths on macOS and Linux, where the house runs.
const posixMachinePlatform: MachinePlatformInterface = {
    ...posixPlatform,
    listSeparator: ':',
    fileUrlOf: fileUrlOfPath,
    pathOfFileUrl,
};

// Paths on a Windows machine.
const windowsMachinePlatform: MachinePlatformInterface = {
    ...windowsPlatform,
    listSeparator: ';',
    fileUrlOf: windowsFileUrlOfPath,
    pathOfFileUrl: windowsPathOfFileUrl,
};

// Whether this machine runs Windows, read once from the process where there is one; a browser or a Worker has none.
const hostIsWindows = typeof process === 'object' && process.platform === 'win32';

// The calls of a machine's paths, Path's on this one and WindowsPath's on any Windows machine, each refusal naming the
// form.
function machinePathForm(platform: MachinePlatformInterface, formName: 'Path' | 'WindowsPath'): PathInterface {
    return {
        ...pathForm(platform, formName),
        listSeparator: platform.listSeparator,
        toPortable: function(path) {
            refuseEmpty(path, `${formName}.toPortable`, 'path');
            return path.split(platform.separator).join('/');
        },
        portableRelative: function(path, root) {
            const relative = relativeBetween(platform, path, root, `${formName}.portableRelative`);
            if(!staysWithin(platform, relative)) {
                return undefined;
            }
            return relative === '' ? '.' : relative.split(platform.separator).join('/');
        },
        expandHome: function(path, homeDirectory) {
            refuseRelativeHome(platform, homeDirectory, `${formName}.expandHome`);
            refuseEmpty(path, `${formName}.expandHome`, 'path');
            if(path === '~') {
                return platform.normalize(homeDirectory);
            }
            if(path.startsWith(`~${platform.separator}`) || path.startsWith('~/')) {
                return platform.join(homeDirectory, path.slice(2));
            }
            return path;
        },
        abbreviateHome: function(path, homeDirectory) {
            refuseRelativeHome(platform, homeDirectory, `${formName}.abbreviateHome`);
            refuseEmpty(path, `${formName}.abbreviateHome`, 'path');
            if(!platform.isAbsolute(path)) {
                return path;
            }
            // A path the home can't be compared with, on Windows one rooted on no drive, is shown as written.
            const relative = platform.relative(homeDirectory, path);
            if(relative === undefined || !staysWithin(platform, relative)) {
                return path;
            }
            return relative === '' ? '~' : `~${platform.separator}${relative}`;
        },
        moduleFile: function(module) {
            return pathOfFileUrlText(platform, module.url, `${formName}.moduleFile`);
        },
        moduleDirectory: function(module) {
            return platform.directory(pathOfFileUrlText(platform, module.url, `${formName}.moduleDirectory`));
        },
        besideModule: function(module, first, ...rest) {
            refuseEmpty(first, `${formName}.besideModule`, 'first segment');
            return platform.join(
                platform.directory(pathOfFileUrlText(platform, module.url, `${formName}.besideModule`)),
                first,
                ...rest,
            );
        },
        toFileUrl: function(path) {
            refuseEmpty(path, `${formName}.toFileUrl`, 'path');
            if(!platform.isAbsolute(path)) {
                throw new RangeError(
                    `${formName}.toFileUrl was given ${path}, which is not absolute; make it absolute first, since a ` +
                        "URL can't be relative to the working directory",
                );
            }
            return platform.fileUrlOf(path, `${formName}.toFileUrl`);
        },
        fromFileUrl: function(url) {
            return typeof url === 'string'
                ? pathOfFileUrlText(platform, url, `${formName}.fromFileUrl`)
                : platform.pathOfFileUrl(url, `${formName}.fromFileUrl`);
        },
    };
}

export const Path: PathInterface = machinePathForm(
    hostIsWindows ? windowsMachinePlatform : posixMachinePlatform,
    'Path',
);

export const WindowsPath: PathInterface = machinePathForm(windowsMachinePlatform, 'WindowsPath');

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
            // The path lost its leading './' to normalizing, so the pattern loses its own, and './x/*' matches './x/a'.
            let unprefixed = pattern;
            while(unprefixed.startsWith('./') && unprefixed.length > 2) {
                unprefixed = unprefixed.slice(2);
            }
            return pathMatchesGlob(normalized, unprefixed);
        });
    },
};
