/*
 * The test's seal on the file system, as a file system: fileSystemScopedAdapter(inner, policy) answers every call from inner,
 * after holding each path the call names to the directories the policy allows. A path inside goes ahead. A path outside
 * is told to the policy's record as a line, "would refuse: read outside the project: ~/.gitconfig (File.readText,
 * modules/x/Y.ts:12)"; in report mode the call then goes ahead, and in refusal mode it answers a Refused failure without
 * reaching inner at all.
 *
 * Paths are compared by their real paths, which inner resolves, against the real paths of the roots, read again at each
 * check, so a directory the runner adds while a case runs counts from then on. A call naming two paths, a move or a
 * copy, holds both. A reader, writer, appender or descriptor is held once, at its open; what it does after is its own.
 *
 * It sees only calls made through the capabilities (File, Directory, FileStream, FilePipe, FileDescriptor, FileWatch).
 * A direct node:fs call, a child process and a native addon read what they like.
 */

// Dependencies - Nexus
import type { FileInterface } from '@nexus/source/file-system/File';
import type { FileDescriptorInterface } from '@nexus/source/file-system/FileDescriptor';
import type { FilePipeInterface } from '@nexus/source/file-system/FilePipe';
import type {
    FileSystemAdapterInterface,
    FileSystemDirectoryInterface,
    FileSystemStreamInterface,
} from '@nexus/source/file-system/FileSystem';
import type { FileSystemAccessType, FileSystemPolicyInterface } from '@nexus/source/file-system/FileSystemPolicy';
import type { FileSystemFailureInterface, FileSystemOperationType } from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailureOf } from '@nexus/source/file-system/FileSystemResult';
import type { FileWatchInterface } from '@nexus/source/file-system/FileWatch';
import { Path } from '@nexus/source/file-system/Path';
import { Machine } from '@nexus/source/system/Machine';
import { Process } from '@nexus/source/system/Process';

// Each scoped file system this module made, with the one it wraps, so the runner's own work can step outside the scope.
const innerFileSystems = new WeakMap<FileSystemAdapterInterface, FileSystemAdapterInterface>();

// The file system under every scope fileSystem wraps: fileSystem itself when it is no scoped one.
export function unscopedFileSystem(fileSystem: FileSystemAdapterInterface): FileSystemAdapterInterface {
    let unscoped = fileSystem;
    for(let inner = innerFileSystems.get(unscoped); inner !== undefined; inner = innerFileSystems.get(unscoped)) {
        unscoped = inner;
    }
    return unscoped;
}

/*
 * The real path of as much of path as exists in fileSystem, with the rest joined on after it, so a path not yet written
 * compares by the real directory it would land in. A symbolic link in the part that exists is followed, as the system
 * would.
 */
function realPathAsFarAsExists(fileSystem: FileSystemAdapterInterface, path: string): string {
    const resolved = fileSystem.file.realPath(path, { spelledAsOnDisk: true });
    if(resolved.outcome === 'Success') {
        return resolved.realPath;
    }
    const parent = Path.directory(path);
    if(parent === path) {
        return Path.absolute(path, Process.workingDirectory());
    }
    return Path.join(realPathAsFarAsExists(fileSystem, parent), Path.name(path));
}

// Whether a real path is a root or inside one, each root compared by its own real path.
function isUnderRoots(fileSystem: FileSystemAdapterInterface, realPath: string, roots: readonly string[]): boolean {
    return roots.some(function(root) {
        const realRoot = realPathAsFarAsExists(fileSystem, root);
        const prefix = realRoot.endsWith(Path.separator) ? realRoot : `${realRoot}${Path.separator}`;
        return realPath === realRoot || realPath.startsWith(prefix);
    });
}

// A path as a line says it: absolute, with the home directory written as ~, so a log names no one's home.
function displayPath(path: string): string {
    const absolute = Path.absolute(path, Process.workingDirectory());
    const home = Machine.homeDirectory();
    if(home.outcome === 'Failure') {
        return absolute;
    }
    if(absolute === home.path) {
        return '~';
    }
    return absolute.startsWith(`${home.path}${Path.separator}`) ? `~${absolute.slice(home.path.length)}` : absolute;
}

// The most frames a call site is looked for in: a call that reaches a capability through a climb or a helper of its own
// stands several frames below the scope, past the ten a stack holds by default.
const callSiteFrameLimit = 40;

/*
 * Where the call into the file system came from, as a file and line relative to the working directory: the first frame
 * of the stack outside the file-system module's own files, or 'an unknown call site' when the stack names none. A test
 * beside the module's files is a caller like any other. Taken only when a path is outside, since a stack costs more than
 * the check.
 */
function callSiteText(): string {
    const moduleDirectory = import.meta.dirname;
    const frameLimit = Error.stackTraceLimit;
    Error.stackTraceLimit = callSiteFrameLimit;
    const stack = new Error().stack ?? '';
    Error.stackTraceLimit = frameLimit;
    for(const frame of stack.split('\n').slice(1)) {
        const location = /\(?((?:file:\/\/)?\/[^():]+):(\d+):\d+\)?\s*$/u.exec(frame);
        const path = location?.[1]?.replace(/^file:\/\//u, '');
        const line = location?.[2];
        if(path === undefined || line === undefined) {
            continue;
        }
        if(Path.directory(path) === moduleDirectory && !path.endsWith('.test.ts')) {
            continue;
        }
        const relative = Path.relative(path, Process.workingDirectory());
        return `${relative.startsWith('..') ? path : relative}:${line}`;
    }
    return 'an unknown call site';
}

// What a path is outside of, in the seal's words.
const outsideWords: Readonly<Record<FileSystemAccessType, string>> = {
    Read: 'outside the project',
    Write: "outside the case's temporary directories",
};

/*
 * The check a scoped file system makes before it hands a call on. A Read compares the path's real path against the read
 * roots, and a Write the real path of the deepest directory of it that exists, with the rest joined on, against the
 * write roots. A path inside answers undefined. A path outside is told to the policy; in report mode the call goes ahead
 * (undefined), and in refusal mode it answers the Refused failure the call returns. functionName names the capability's
 * function for the line, as 'File.readText'; operation is what the call does, as Read, which the failure's message says
 * as 'read'.
 */
function scopeRefusal(
    inner: FileSystemAdapterInterface,
    policy: FileSystemPolicyInterface,
    access: FileSystemAccessType,
    functionName: string,
    operation: FileSystemOperationType,
    path: string,
): FileSystemFailureInterface | undefined {
    const requestedPath = path || '.';
    const realPath =
        access === 'Read'
            ? realPathAsFarAsExists(inner, requestedPath)
            : Path.join(realPathAsFarAsExists(inner, Path.directory(requestedPath)), Path.name(requestedPath));
    if(isUnderRoots(inner, realPath, access === 'Read' ? policy.readRoots : policy.writeRoots)) {
        return undefined;
    }
    const where = `${displayPath(requestedPath)} (${functionName}, ${callSiteText()})`;
    const accessWord = access === 'Read' ? 'read' : 'write';
    if(policy.mode === 'Report') {
        policy.record(`would refuse: ${accessWord} ${outsideWords[access]}: ${where}`);
        return undefined;
    }
    policy.record(`refused: ${accessWord} ${outsideWords[access]}: ${where}`);
    return fileSystemFailureOf({
        failure: 'Refused',
        code: undefined,
        operation,
        path,
        words: `${outsideWords[access]}, refused by the test's seal in '${policy.caseName}'`,
    });
}

// A file system that answers from inner every call whose paths policy allows, and tells policy of the rest.
export function fileSystemScopedAdapter(
    inner: FileSystemAdapterInterface,
    policy: FileSystemPolicyInterface,
): FileSystemAdapterInterface {
    const judge = function(
        access: FileSystemAccessType,
        functionName: string,
        operation: FileSystemOperationType,
        path: string,
    ): FileSystemFailureInterface | undefined {
        return scopeRefusal(inner, policy, access, functionName, operation, path);
    };

    const file: FileInterface = {
        readText: function(path) {
            return judge('Read', 'File.readText', 'Read', path) ?? inner.file.readText(path);
        },
        readBytes: function(path) {
            return judge('Read', 'File.readBytes', 'Read', path) ?? inner.file.readBytes(path);
        },
        readByteRange: function(path, range) {
            return judge('Read', 'File.readByteRange', 'Read', path) ?? inner.file.readByteRange(path, range);
        },
        write: function(path, content, options) {
            return judge('Write', 'File.write', 'Write', path) ?? inner.file.write(path, content, options);
        },
        append: function(path, content) {
            return judge('Write', 'File.append', 'Append', path) ?? inner.file.append(path, content);
        },
        // A path the seal refuses reads as nothing there, as one the process may not read does.
        exists: function(path) {
            return judge('Read', 'File.exists', 'LookFor', path) === undefined && inner.file.exists(path);
        },
        missing: function(path) {
            return judge('Read', 'File.missing', 'LookFor', path) !== undefined || inner.file.missing(path);
        },
        isExecutable: function(path) {
            return judge('Read', 'File.isExecutable', 'LookFor', path) === undefined && inner.file.isExecutable(path);
        },
        status: function(path, options) {
            return judge('Read', 'File.status', 'ReadStatus', path) ?? inner.file.status(path, options);
        },
        statusAsynchronously: async function(path, options) {
            return (
                judge('Read', 'File.statusAsynchronously', 'ReadStatus', path) ??
                (await inner.file.statusAsynchronously(path, options))
            );
        },
        identifiedStatus: function(path, options) {
            return (
                judge('Read', 'File.identifiedStatus', 'ReadStatus', path) ?? inner.file.identifiedStatus(path, options)
            );
        },
        realPath: function(path, options) {
            return judge('Read', 'File.realPath', 'Resolve', path) ?? inner.file.realPath(path, options);
        },
        remove: function(path) {
            return judge('Write', 'File.remove', 'Remove', path) ?? inner.file.remove(path);
        },
        move: function(from, to) {
            return (
                judge('Write', 'File.move', 'Move', from) ??
                judge('Write', 'File.move', 'Move', to) ??
                inner.file.move(from, to)
            );
        },
        copy: function(from, to, options) {
            return (
                judge('Read', 'File.copy', 'Copy', from) ??
                judge('Write', 'File.copy', 'Copy', to) ??
                inner.file.copy(from, to, options)
            );
        },
        setPermissions: function(path, permissions) {
            return (
                judge('Write', 'File.setPermissions', 'SetPermissions', path) ??
                inner.file.setPermissions(path, permissions)
            );
        },
        setOwnership: function(path, ownerUserId, ownerGroupId) {
            return (
                judge('Write', 'File.setOwnership', 'SetOwnership', path) ??
                inner.file.setOwnership(path, ownerUserId, ownerGroupId)
            );
        },
        setTimes: function(path, times, options) {
            return judge('Write', 'File.setTimes', 'SetTimes', path) ?? inner.file.setTimes(path, times, options);
        },
        createSymbolicLink: function(target, path) {
            return (
                judge('Write', 'File.createSymbolicLink', 'Link', path) ?? inner.file.createSymbolicLink(target, path)
            );
        },
        // Both ends are judged as writes, since a write through the new name changes the file the existing one names.
        createHardLink: function(existing, path) {
            return (
                judge('Write', 'File.createHardLink', 'Link', existing) ??
                judge('Write', 'File.createHardLink', 'Link', path) ??
                inner.file.createHardLink(existing, path)
            );
        },
        readSymbolicLink: function(path) {
            return judge('Read', 'File.readSymbolicLink', 'ReadLink', path) ?? inner.file.readSymbolicLink(path);
        },
        flushToDisk: function(path) {
            return judge('Write', 'File.flushToDisk', 'Flush', path) ?? inner.file.flushToDisk(path);
        },
        setSize: function(path, lengthInBytes) {
            return judge('Write', 'File.setSize', 'Write', path) ?? inner.file.setSize(path, lengthInBytes);
        },
        freeBytes: function(path) {
            return judge('Read', 'File.freeBytes', 'ReadFreeSpace', path) ?? inner.file.freeBytes(path);
        },
        identity: function(path, options) {
            return judge('Read', 'File.identity', 'ReadStatus', path) ?? inner.file.identity(path, options);
        },
        readTextAsynchronously: async function(path) {
            return (
                judge('Read', 'File.readTextAsynchronously', 'Read', path) ??
                (await inner.file.readTextAsynchronously(path))
            );
        },
        readBytesAsynchronously: async function(path) {
            return (
                judge('Read', 'File.readBytesAsynchronously', 'Read', path) ??
                (await inner.file.readBytesAsynchronously(path))
            );
        },
        moveAsynchronously: async function(from, to) {
            return (
                judge('Write', 'File.moveAsynchronously', 'Move', from) ??
                judge('Write', 'File.moveAsynchronously', 'Move', to) ??
                (await inner.file.moveAsynchronously(from, to))
            );
        },
        createHardLinkAsynchronously: async function(existing, path) {
            return (
                judge('Write', 'File.createHardLinkAsynchronously', 'Link', existing) ??
                judge('Write', 'File.createHardLinkAsynchronously', 'Link', path) ??
                (await inner.file.createHardLinkAsynchronously(existing, path))
            );
        },
        removeAsynchronously: async function(path) {
            return (
                judge('Write', 'File.removeAsynchronously', 'Remove', path) ??
                (await inner.file.removeAsynchronously(path))
            );
        },
        volumeSpaceAsynchronously: async function(path) {
            return (
                judge('Read', 'File.volumeSpaceAsynchronously', 'ReadFreeSpace', path) ??
                (await inner.file.volumeSpaceAsynchronously(path))
            );
        },
        setPermissionsAsynchronously: async function(path, permissions) {
            return (
                judge('Write', 'File.setPermissionsAsynchronously', 'SetPermissions', path) ??
                (await inner.file.setPermissionsAsynchronously(path, permissions))
            );
        },
        flushToDiskAsynchronously: async function(path) {
            return (
                judge('Write', 'File.flushToDiskAsynchronously', 'Flush', path) ??
                (await inner.file.flushToDiskAsynchronously(path))
            );
        },
        copyAsynchronously: async function(from, to, options) {
            return (
                judge('Read', 'File.copyAsynchronously', 'Copy', from) ??
                judge('Write', 'File.copyAsynchronously', 'Copy', to) ??
                (await inner.file.copyAsynchronously(from, to, options))
            );
        },
        writeAsynchronously: async function(path, content, options) {
            return (
                judge('Write', 'File.writeAsynchronously', options?.append === true ? 'Append' : 'Write', path) ??
                (await inner.file.writeAsynchronously(path, content, options))
            );
        },
    };

    const directory: FileSystemDirectoryInterface = {
        placeTemporaryPrefix: function(prefix) {
            return inner.directory.placeTemporaryPrefix(prefix);
        },
        // A temporary directory is judged where it will be made, a bare prefix under the temporary directory.
        createTemporary: function(prefix) {
            const placed = inner.directory.placeTemporaryPrefix(prefix);
            if(placed.outcome === 'Failure') {
                return placed;
            }
            return (
                judge('Write', 'Directory.createTemporary', 'CreateTemporary', placed.prefix) ??
                inner.directory.createTemporary(placed.prefix)
            );
        },
        createTemporaryAsynchronously: async function(prefix) {
            const placed = inner.directory.placeTemporaryPrefix(prefix);
            if(placed.outcome === 'Failure') {
                return placed;
            }
            return (
                judge('Write', 'Directory.createTemporaryAsynchronously', 'CreateTemporary', placed.prefix) ??
                (await inner.directory.createTemporaryAsynchronously(placed.prefix))
            );
        },
        list: function(path, options) {
            return judge('Read', 'Directory.list', 'List', path) ?? inner.directory.list(path, options);
        },
        listAsynchronously: async function(path) {
            return (
                judge('Read', 'Directory.listAsynchronously', 'List', path) ??
                (await inner.directory.listAsynchronously(path))
            );
        },
        create: function(path, options) {
            return judge('Write', 'Directory.create', 'Create', path) ?? inner.directory.create(path, options);
        },
        createAsynchronously: async function(path, options) {
            return (
                judge('Write', 'Directory.createAsynchronously', 'Create', path) ??
                (await inner.directory.createAsynchronously(path, options))
            );
        },
        copy: function(from, to) {
            return (
                judge('Read', 'Directory.copy', 'Copy', from) ??
                judge('Write', 'Directory.copy', 'Copy', to) ??
                inner.directory.copy(from, to)
            );
        },
        remove: function(path, options) {
            return judge('Write', 'Directory.remove', 'Remove', path) ?? inner.directory.remove(path, options);
        },
        removeAsynchronously: async function(path, options) {
            return (
                judge('Write', 'Directory.removeAsynchronously', 'Remove', path) ??
                (await inner.directory.removeAsynchronously(path, options))
            );
        },
    };

    const stream: FileSystemStreamInterface = {
        openWriter: function(path, options) {
            return (
                judge('Write', 'FileStream.openWriter', options?.append === true ? 'Append' : 'Write', path) ??
                inner.stream.openWriter(path, options)
            );
        },
        readInPieces: async function(path, eachPiece, options) {
            return (
                judge('Read', 'FileStream.readInPieces', 'Read', path) ??
                (await inner.stream.readInPieces(path, eachPiece, options))
            );
        },
        openAppender: function(path, options) {
            return (
                judge('Write', 'FileStream.openAppender', options?.append === true ? 'Append' : 'Write', path) ??
                inner.stream.openAppender(path, options)
            );
        },
        openWriterAsynchronously: async function(path, options) {
            return (
                judge(
                    'Write',
                    'FileStream.openWriterAsynchronously',
                    options?.append === true ? 'Append' : 'Write',
                    path,
                ) ?? (await inner.stream.openWriterAsynchronously(path, options))
            );
        },
        openReaderAsynchronously: async function(path, options) {
            return (
                judge('Read', 'FileStream.openReaderAsynchronously', 'Read', path) ??
                (await inner.stream.openReaderAsynchronously(path, options))
            );
        },
        openReader: function(path, options) {
            return judge('Read', 'FileStream.openReader', 'Read', path) ?? inner.stream.openReader(path, options);
        },
    };

    const pipe: FilePipeInterface = {
        create: function(path, options) {
            return judge('Write', 'FilePipe.create', 'Create', path) ?? inner.pipe.create(path, options);
        },
        openForWriting: function(path, options) {
            return judge('Write', 'FilePipe.openForWriting', 'Write', path) ?? inner.pipe.openForWriting(path, options);
        },
        openForReading: function(path) {
            return judge('Read', 'FilePipe.openForReading', 'Read', path) ?? inner.pipe.openForReading(path);
        },
    };

    // A descriptor names no path, so only the opens are judged.
    const descriptor: FileDescriptorInterface = {
        open: function(path, options) {
            const operation = options.access === 'Read' ? 'Read' : 'Write';
            // Opened to read and write, a file is judged as both.
            const readRefusal =
                options.access === 'ReadWrite' ? judge('Read', 'FileDescriptor.open', 'Read', path) : undefined;
            return (
                readRefusal ??
                judge(operation, 'FileDescriptor.open', operation, path) ??
                inner.descriptor.open(path, options)
            );
        },
        openForChild: function(path, start, options) {
            return (
                judge('Write', 'FileDescriptor.openForChild', options?.append === true ? 'Append' : 'Write', path) ??
                inner.descriptor.openForChild(path, start, options)
            );
        },
        status: function(openDescriptor) {
            return inner.descriptor.status(openDescriptor);
        },
        readInto: function(openDescriptor, bytes) {
            return inner.descriptor.readInto(openDescriptor, bytes);
        },
        readBytes: function(openDescriptor) {
            return inner.descriptor.readBytes(openDescriptor);
        },
        write: function(openDescriptor, content) {
            return inner.descriptor.write(openDescriptor, content);
        },
        setPermissions: function(openDescriptor, permissions) {
            return inner.descriptor.setPermissions(openDescriptor, permissions);
        },
        close: function(openDescriptor) {
            return inner.descriptor.close(openDescriptor);
        },
        isTerminal: function(openDescriptor) {
            return inner.descriptor.isTerminal(openDescriptor);
        },
    };

    const watch: FileWatchInterface = {
        watch: function(path, handlers, options) {
            return judge('Read', 'FileWatch.watch', 'Watch', path) ?? inner.watch.watch(path, handlers, options);
        },
    };

    const scoped: FileSystemAdapterInterface = { file, directory, stream, pipe, descriptor, watch };
    innerFileSystems.set(scoped, inner);
    return scoped;
}
