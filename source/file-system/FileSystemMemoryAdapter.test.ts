/*
 * Holds the memory file system to the machine's own: each row sets up the same files under the same path in both, makes
 * the same calls through the capabilities, and the two answers must be equal, success for success and failure for
 * failure, kind, code and message alike. The machine's own runs in a case's temporary directory; the memory one at that
 * same path, so the messages that name it read the same.
 */

// Dependencies - Nexus
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import { FilePipe } from '@nexus/source/file-system/FilePipe';
import { FileStream } from '@nexus/source/file-system/FileStream';
import { runWithFileSystem } from '@nexus/source/file-system/FileSystem';
import { fileSystemMemoryAdapter } from '@nexus/source/file-system/FileSystemMemoryAdapter';
import { FileWatch } from '@nexus/source/file-system/FileWatch';
import { Path } from '@nexus/source/file-system/Path';
import { Test } from '@nexus/source/testing/Test';

// One call, or a few, made the same way against both file systems after the same setup.
interface ParityRowInterface {
    readonly name: string;
    // Text files to write first, by their paths under the root, with the directories above them.
    readonly files?: Readonly<Record<string, string>>;
    // Directories to make first, by their paths under the root.
    readonly directories?: readonly string[];
    // The calls, given the root; what they answer is compared.
    readonly act: (root: string) => unknown;
}

// What a status says that both file systems agree on: its kind, and a file's size.
function kindAndSize(status: unknown): unknown {
    if(typeof status !== 'object' || status === null || !('outcome' in status) || status.outcome !== 'Success') {
        return status;
    }
    const type = 'type' in status ? status.type : undefined;
    const size = type === 'File' && 'sizeInBytes' in status ? status.sizeInBytes : undefined;
    return { outcome: 'Success', type, size };
}

// An answer as the comparison reads it: bytes as their numbers, so a Buffer and a Uint8Array of the same bytes agree.
function comparable(value: unknown): unknown {
    if(value instanceof Uint8Array) {
        return [...value];
    }
    if(Array.isArray(value)) {
        return value.map(comparable);
    }
    if(typeof value === 'object' && value !== null) {
        return Object.fromEntries(
            Object.entries(value).map(function([key, entry]) {
                return [key, comparable(entry)];
            }),
        );
    }
    return value;
}

// Sets the row up under root and answers what its calls answered.
async function answerUnder(root: string, row: ParityRowInterface): Promise<unknown> {
    for(const directory of row.directories ?? []) {
        requireSuccessOutcome(Directory.create(Path.join(root, directory)));
    }
    for(const [path, text] of Object.entries(row.files ?? {})) {
        requireSuccessOutcome(File.write(Path.join(root, path), text, { createDirectories: true }));
    }
    return comparable(await row.act(root));
}

// The text a reader of pieces was handed, piece by piece.
async function piecesRead(path: string, pieceSizeInBytes: number): Promise<unknown> {
    const pieces: string[] = [];
    const read = await FileStream.readInPieces(
        path,
        function(bytes) {
            pieces.push(bytesToUtf8(bytes));
        },
        { pieceSizeInBytes },
    );
    return [read, pieces];
}

const rows: readonly ParityRowInterface[] = [
    // Reading.
    { name: 'text of a file', files: { 'a.txt': 'text' }, act: (root) => File.readText(Path.join(root, 'a.txt')) },
    { name: 'text of nothing', act: (root) => File.readText(Path.join(root, 'none.txt')) },
    {
        name: 'text through a file',
        files: { 'a.txt': 'text' },
        act: (root) => File.readText(Path.join(root, 'a.txt', 'b.txt')),
    },
    { name: 'text of a directory', directories: ['d'], act: (root) => File.readText(Path.join(root, 'd')) },
    { name: 'bytes of a file', files: { 'a.txt': 'text' }, act: (root) => File.readBytes(Path.join(root, 'a.txt')) },
    {
        name: 'ranges of bytes inside and past the end',
        files: { 'a.txt': 'abcdef' },
        act: (root) => [
            File.readByteRange(Path.join(root, 'a.txt'), { fromByte: 1, length: 3 }),
            File.readByteRange(Path.join(root, 'a.txt'), { fromByte: 4, length: 10 }),
            File.readByteRange(Path.join(root, 'a.txt'), { fromByte: 9, length: 2 }),
        ],
    },
    {
        name: 'text and bytes read asynchronously',
        files: { 'a.txt': 'text' },
        act: async (root) => [
            await File.readTextAsynchronously(Path.join(root, 'a.txt')),
            await File.readBytesAsynchronously(Path.join(root, 'none.txt')),
        ],
    },

    // Writing.
    {
        name: 'a new file written and read back',
        act: (root) => [File.write(Path.join(root, 'a.txt'), 'text'), File.readText(Path.join(root, 'a.txt'))],
    },
    {
        name: 'a file written over',
        files: { 'a.txt': 'a longer text' },
        act: (root) => [File.write(Path.join(root, 'a.txt'), 'short'), File.readText(Path.join(root, 'a.txt'))],
    },
    {
        name: 'a write that makes its directories',
        act: (root) => [
            File.write(Path.join(root, 'one', 'two', 'a.txt'), utf8ToBytes('bytes'), { createDirectories: true }),
            File.readText(Path.join(root, 'one', 'two', 'a.txt')),
        ],
    },
    { name: 'a write under a missing directory', act: (root) => File.write(Path.join(root, 'none', 'a.txt'), 'text') },
    {
        name: 'a write only if missing over a file',
        files: { 'a.txt': 'theirs' },
        act: (root) => [
            File.write(Path.join(root, 'a.txt'), 'mine', { onlyIfMissing: true }),
            File.readText(Path.join(root, 'a.txt')),
        ],
    },
    { name: 'a write over a directory', directories: ['d'], act: (root) => File.write(Path.join(root, 'd'), 'text') },
    {
        name: 'a write that makes its directories through a file',
        files: { 'a.txt': 'text' },
        act: (root) => File.write(Path.join(root, 'a.txt', 'b', 'c.txt'), 'text', { createDirectories: true }),
    },
    {
        name: 'an atomic write over a file',
        files: { 'a.txt': 'old' },
        act: (root) => [
            File.write(Path.join(root, 'a.txt'), 'new', { atomic: true }),
            File.readText(Path.join(root, 'a.txt')),
            Directory.list(root),
        ],
    },
    {
        name: 'an atomic write only if missing over a file',
        files: { 'a.txt': 'old' },
        act: (root) => [
            File.write(Path.join(root, 'a.txt'), 'new', { atomic: true, onlyIfMissing: true }),
            Directory.list(root),
        ],
    },
    {
        name: 'appends to nothing and then to what they made',
        act: (root) => [
            File.append(Path.join(root, 'a.txt'), 'one'),
            File.append(Path.join(root, 'a.txt'), utf8ToBytes(' two')),
            File.readText(Path.join(root, 'a.txt')),
        ],
    },
    { name: 'an append to a directory', directories: ['d'], act: (root) => File.append(Path.join(root, 'd'), 'x') },
    { name: 'an append under a missing directory', act: (root) => File.append(Path.join(root, 'n', 'a.txt'), 'x') },
    {
        name: 'asynchronous writes, emptying and appending',
        files: { 'a.txt': 'old text' },
        act: async (root) => [
            await File.writeAsynchronously(Path.join(root, 'a.txt'), 'new'),
            await File.writeAsynchronously(Path.join(root, 'a.txt'), ' more', { append: true }),
            await File.writeAsynchronously(Path.join(root, 'a.txt'), 'x', { onlyIfMissing: true }),
            File.readText(Path.join(root, 'a.txt')),
        ],
    },

    // Asking about a path.
    {
        name: 'existence of a file, a directory and nothing',
        files: { 'a.txt': 'text' },
        directories: ['d'],
        act: (root) => [
            File.exists(Path.join(root, 'a.txt')),
            File.exists(Path.join(root, 'd')),
            File.exists(Path.join(root, 'none')),
            File.missing(Path.join(root, 'none')),
            File.missing(Path.join(root, 'a.txt')),
        ],
    },
    {
        name: 'status of a file, a directory and nothing',
        files: { 'a.txt': 'text' },
        directories: ['d'],
        act: (root) => [
            kindAndSize(File.status(Path.join(root, 'a.txt'))),
            kindAndSize(File.status(Path.join(root, 'd'))),
            File.status(Path.join(root, 'none')),
            File.status(Path.join(root, 'a.txt', 'b')),
        ],
    },
    {
        name: 'identified status, also asynchronously',
        files: { 'a.txt': 'text' },
        act: async (root) => [
            kindAndSize(File.identifiedStatus(Path.join(root, 'a.txt'))),
            kindAndSize(await File.statusAsynchronously(Path.join(root, 'a.txt'))),
            await File.statusAsynchronously(Path.join(root, 'none')),
            File.identity(Path.join(root, 'none')),
        ],
    },
    {
        name: 'real paths of a file and of nothing',
        directories: ['d'],
        files: { 'a.txt': 'text' },
        act: (root) => [File.realPath(`${root}/./d/../a.txt`), File.realPath(Path.join(root, 'none'))],
    },
    {
        // A .. steps back only from a directory that is there, as the system walks a path. A real path through a file
        // is left out, since macOS's realpath steps back from a file where Linux's answers `ENOTDIR`.
        name: 'paths that step back from nothing and from a file',
        files: { 'a.txt': 'text' },
        act: (root) => [
            File.realPath(`${root}/missing/../a.txt`),
            File.status(`${root}/missing/../a.txt`),
            File.readText(`${root}/a.txt/../a.txt`),
        ],
    },
    {
        name: 'permissions set exactly, and whether they let it run',
        files: { 'a.txt': 'text' },
        act: async function(root) {
            const path = Path.join(root, 'a.txt');
            const answers: unknown[] = [File.setPermissions(path, 0o755), File.isExecutable(path)];
            answers.push(await File.setPermissionsAsynchronously(path, 0o640), File.isExecutable(path));
            const status = File.status(path);
            answers.push(status.outcome === 'Success' ? status.permissions : status);
            answers.push(File.setPermissions(Path.join(root, 'none'), 0o600));
            return answers;
        },
    },
    {
        name: 'times set and read back',
        files: { 'a.txt': 'text' },
        act: function(root) {
            const path = Path.join(root, 'a.txt');
            const set = File.setTimes(path, {
                accessedAtInMilliseconds: 1_000_000,
                modifiedAtInMilliseconds: 2_000_000,
            });
            const status = File.status(path);
            return [set, status.outcome === 'Success' ? status.modifiedAtInMilliseconds : status];
        },
    },
    {
        name: 'a size cut and grown',
        files: { 'a.txt': 'abcdef' },
        act: function(root) {
            const path = Path.join(root, 'a.txt');
            return [
                File.setSize(path, 3),
                File.readBytes(path),
                File.setSize(path, 5),
                File.readBytes(path),
                File.setSize(Path.join(root, 'none'), 1),
            ];
        },
    },
    {
        name: 'flushes of a file, a directory and nothing',
        files: { 'a.txt': 'text' },
        act: async (root) => [
            File.flushToDisk(Path.join(root, 'a.txt')),
            File.flushToDisk(root),
            File.flushToDisk(Path.join(root, 'none')),
            await File.flushToDiskAsynchronously(Path.join(root, 'a.txt')),
        ],
    },
    {
        name: 'the link of a path that is no link, and of nothing',
        files: { 'a.txt': 'text' },
        act: (root) => [
            File.readSymbolicLink(Path.join(root, 'a.txt')),
            File.readSymbolicLink(Path.join(root, 'none')),
        ],
    },

    // Removing, moving, copying and linking.
    {
        name: 'a file removed, then removed again',
        files: { 'a.txt': 'text' },
        act: async (root) => [
            File.remove(Path.join(root, 'a.txt')),
            File.remove(Path.join(root, 'a.txt')),
            await File.removeAsynchronously(Path.join(root, 'a.txt')),
            File.remove(Path.join(root, 'a.txt', 'b')),
            File.exists(Path.join(root, 'a.txt')),
        ],
    },
    {
        name: 'a directory removed as a file',
        directories: ['d'],
        act: function(root) {
            // macOS says `EPERM` for a directory unlinked and Linux `EISDIR`, so the code is left out.
            const removed = File.remove(Path.join(root, 'd'));
            return removed.outcome === 'Failure' ? [removed.failure, removed.message] : removed;
        },
    },
    {
        name: 'a file moved',
        files: { 'a.txt': 'text' },
        act: (root) => [
            File.move(Path.join(root, 'a.txt'), Path.join(root, 'b.txt')),
            File.exists(Path.join(root, 'a.txt')),
            File.readText(Path.join(root, 'b.txt')),
        ],
    },
    {
        name: 'a file moved over another',
        files: { 'a.txt': 'mine', 'b.txt': 'theirs' },
        act: async (root) => [
            await File.moveAsynchronously(Path.join(root, 'a.txt'), Path.join(root, 'b.txt')),
            Directory.list(root),
            File.readText(Path.join(root, 'b.txt')),
        ],
    },
    { name: 'nothing moved', act: (root) => File.move(Path.join(root, 'none'), Path.join(root, 'b')) },
    {
        name: 'a file moved under a missing directory',
        files: { 'a.txt': 'text' },
        act: (root) => File.move(Path.join(root, 'a.txt'), Path.join(root, 'none', 'a.txt')),
    },
    {
        name: 'a file moved over a directory',
        files: { 'a.txt': 'text' },
        directories: ['d'],
        act: (root) => File.move(Path.join(root, 'a.txt'), Path.join(root, 'd')),
    },
    {
        name: 'a directory moved over a directory with entries',
        files: { 'full/a.txt': 'text' },
        directories: ['d'],
        act: (root) => File.move(Path.join(root, 'd'), Path.join(root, 'full')),
    },
    {
        name: 'a directory moved over an empty directory',
        files: { 'd/a.txt': 'text' },
        directories: ['empty'],
        act: (root) => [
            File.move(Path.join(root, 'd'), Path.join(root, 'empty')),
            Directory.list(root, { recursive: true }),
        ],
    },
    {
        name: 'a directory moved over a file',
        files: { 'a.txt': 'text' },
        directories: ['d'],
        act: (root) => File.move(Path.join(root, 'd'), Path.join(root, 'a.txt')),
    },
    {
        name: 'a file copied, and copied again only if missing',
        files: { 'a.txt': 'text', 'b.txt': 'theirs' },
        act: async (root) => [
            File.copy(Path.join(root, 'a.txt'), Path.join(root, 'c.txt')),
            File.readText(Path.join(root, 'c.txt')),
            File.copy(Path.join(root, 'a.txt'), Path.join(root, 'b.txt'), { onlyIfMissing: true }),
            await File.copyAsynchronously(Path.join(root, 'a.txt'), Path.join(root, 'b.txt')),
            File.readText(Path.join(root, 'b.txt')),
        ],
    },
    { name: 'nothing copied', act: (root) => File.copy(Path.join(root, 'none'), Path.join(root, 'b')) },
    {
        name: 'a file copied under a missing directory',
        files: { 'a.txt': 'text' },
        act: (root) => File.copy(Path.join(root, 'a.txt'), Path.join(root, 'none', 'b.txt')),
    },
    {
        name: 'a file given a second name',
        files: { 'a.txt': 'text' },
        act: async function(root) {
            const linked = File.createHardLink(Path.join(root, 'a.txt'), Path.join(root, 'b.txt'));
            requireSuccessOutcome(File.write(Path.join(root, 'b.txt'), 'through the second name'));
            const status = File.status(Path.join(root, 'a.txt'));
            return [
                linked,
                File.readText(Path.join(root, 'a.txt')),
                status.outcome === 'Success' ? status.hardLinkCount : status,
                await File.createHardLinkAsynchronously(Path.join(root, 'a.txt'), Path.join(root, 'b.txt')),
                File.createHardLink(Path.join(root, 'none'), Path.join(root, 'c.txt')),
            ];
        },
    },

    // Directories.
    {
        name: 'a directory listed, at once and recursively',
        files: { 'b.txt': 'b', 'A/c.txt': 'c', 'A/node_modules/x.txt': 'x' },
        directories: ['Empty'],
        act: async (root) => [
            Directory.list(root),
            Directory.list(root, { recursive: true }),
            Directory.list(root, { recursive: true, skipDirectoriesNamed: ['node_modules'] }),
            await Directory.listAsynchronously(Path.join(root, 'A')),
        ],
    },
    {
        name: 'listings of nothing, a file and a path through a file',
        files: { 'a.txt': 'text' },
        act: async (root) => [
            Directory.list(Path.join(root, 'none')),
            Directory.list(Path.join(root, 'a.txt')),
            Directory.list(Path.join(root, 'a.txt', 'b')),
            await Directory.listAsynchronously(Path.join(root, 'a.txt')),
        ],
    },
    {
        name: 'directories created, with and without their parents',
        act: (root) => [
            Directory.create(Path.join(root, 'one', 'two')),
            Directory.create(Path.join(root, 'one', 'two')),
            Directory.create(Path.join(root, 'one', 'two'), { onlyIfMissing: true }),
            Directory.create(Path.join(root, 'one', 'three'), { onlyIfMissing: true }),
            Directory.create(Path.join(root, 'none', 'four'), { createParents: false }),
            Directory.create(Path.join(root, 'one', 'two'), { createParents: false }),
            Directory.list(root, { recursive: true }),
        ],
    },
    {
        name: 'directories created where a file is',
        files: { 'a.txt': 'text' },
        act: (root) => [
            Directory.create(Path.join(root, 'a.txt')),
            Directory.create(Path.join(root, 'a.txt'), { onlyIfMissing: true }),
            Directory.create(Path.join(root, 'a.txt', 'b')),
        ],
    },
    {
        name: 'directories created asynchronously',
        directories: ['one'],
        act: async (root) => [
            await Directory.createAsynchronously(Path.join(root, 'one', 'two', 'three')),
            await Directory.createAsynchronously(Path.join(root, 'one', 'two')),
        ],
    },
    {
        name: 'directories removed, with entries, empty only and through a file',
        files: { 'full/a.txt': 'text', 'gone/b/c.txt': 'text', 'a.txt': 'text' },
        directories: ['empty'],
        act: async (root) => [
            Directory.remove(Path.join(root, 'full'), { onlyIfEmpty: true }),
            Directory.remove(Path.join(root, 'empty'), { onlyIfEmpty: true }),
            Directory.remove(Path.join(root, 'gone')),
            Directory.remove(Path.join(root, 'gone')),
            Directory.remove(Path.join(root, 'a.txt')),
            Directory.remove(Path.join(root, 'a.txt', 'b')),
            await Directory.removeAsynchronously(Path.join(root, 'a.txt', 'b')),
            await Directory.removeAsynchronously(Path.join(root, 'a.txt')),
            await Directory.removeAsynchronously(Path.join(root, 'none')),
            await Directory.removeAsynchronously(Path.join(root, 'full')),
            Directory.list(root),
        ],
    },
    {
        name: 'a directory copied into another, merging',
        files: { 'from/a.txt': 'a', 'from/inner/b.txt': 'b', 'to/a.txt': 'old', 'to/keep.txt': 'kept' },
        act: (root) => [
            Directory.copy(Path.join(root, 'from'), Path.join(root, 'to')),
            Directory.list(Path.join(root, 'to'), { recursive: true }),
            File.readText(Path.join(root, 'to', 'a.txt')),
            Directory.copy(Path.join(root, 'from'), Path.join(root, 'new', 'place')),
            Directory.list(Path.join(root, 'new'), { recursive: true }),
        ],
    },
    {
        name: 'directory copies of a file and of nothing',
        files: { 'a.txt': 'text' },
        act: (root) => [
            Directory.copy(Path.join(root, 'a.txt'), Path.join(root, 'b')),
            Directory.copy(Path.join(root, 'none'), Path.join(root, 'b')),
        ],
    },
    {
        name: 'a temporary directory made under a prefix',
        act: async function(root) {
            const made = requireSuccessOutcome(Directory.createTemporary(Path.join(root, 'run-'))).path;
            const madeAsynchronously = requireSuccessOutcome(
                await Directory.createTemporaryAsynchronously(Path.join(root, 'run-')),
            ).path;
            return [
                made.startsWith(Path.join(root, 'run-')),
                made.length - Path.join(root, 'run-').length,
                kindAndSize(File.status(made)),
                madeAsynchronously === made,
                Directory.createTemporary(Path.join(root, 'none', 'run-')),
            ];
        },
    },
    {
        name: 'the nearest ancestor holding a file',
        files: { 'a/marker': 'here', 'a/b/c/d.txt': 'text' },
        act: (root) => [
            Directory.findNearestAncestorFile(Path.join(root, 'a', 'b', 'c'), 'marker'),
            Directory.findNearestAncestorFileOfAny(Path.join(root, 'a', 'b'), ['none', 'marker']),
        ],
    },

    // Streams.
    {
        name: 'a file written in pieces',
        files: { 'a.txt': 'old' },
        act: async function(root) {
            const opened = requireSuccessOutcome(FileStream.openWriter(Path.join(root, 'a.txt')));
            opened.writer.write('one ');
            opened.writer.write(utf8ToBytes('two'));
            const closed = await opened.writer.close();
            const appended = requireSuccessOutcome(FileStream.openWriter(Path.join(root, 'a.txt'), { append: true }));
            appended.writer.write(' three');
            return [closed, await appended.writer.close(), File.readText(Path.join(root, 'a.txt'))];
        },
    },
    {
        name: 'writers opened where they cannot be',
        files: { 'a.txt': 'text' },
        directories: ['d'],
        act: async (root) => [
            FileStream.openWriter(Path.join(root, 'none', 'a.txt')),
            FileStream.openWriter(Path.join(root, 'a.txt'), { onlyIfMissing: true }),
            FileStream.openWriter(Path.join(root, 'd')),
            FileStream.openAppender(Path.join(root, 'd'), { append: true }),
            await FileStream.openWriterAsynchronously(Path.join(root, 'none', 'a.txt')),
        ],
    },
    {
        name: 'a file read in pieces and in lines',
        files: { 'a.txt': 'one\r\ntwo\nthree' },
        act: async function(root) {
            const lines: string[] = [];
            const read = await FileStream.readLines(
                Path.join(root, 'a.txt'),
                function(line) {
                    lines.push(line);
                },
                { pieceSizeInBytes: 4 },
            );
            return [await piecesRead(Path.join(root, 'a.txt'), 5), read, lines];
        },
    },
    {
        name: 'pieces of nothing and of a directory',
        directories: ['d'],
        act: async (root) => [await piecesRead(Path.join(root, 'none'), 4), await piecesRead(Path.join(root, 'd'), 4)],
    },
    {
        name: 'a readable stream of a file, of nothing and of a directory',
        files: { 'a.txt': 'one\ntwo\nthree' },
        directories: ['d'],
        act: async function(root) {
            const opened = requireSuccessOutcome(
                await FileStream.openReadableStream(Path.join(root, 'a.txt'), { pieceSizeInBytes: 5 }),
            );
            const reader = opened.stream.getReader();
            const pieces: string[] = [];
            for(let read = await reader.read(); !read.done; read = await reader.read()) {
                pieces.push(bytesToUtf8(read.value));
            }
            return [
                pieces,
                await FileStream.openReadableStream(Path.join(root, 'none')),
                await FileStream.openReadableStream(Path.join(root, 'd')),
            ];
        },
    },
    {
        name: 'an appender adding, cutting back and adding again',
        files: { 'a.txt': 'start' },
        act: function(root) {
            const opened = requireSuccessOutcome(FileStream.openAppender(Path.join(root, 'a.txt'), { append: true }));
            const answers: unknown[] = [opened.appender.lengthInBytes(), opened.appender.append(' more')];
            answers.push(opened.appender.cutBackTo(7), opened.appender.lengthInBytes(), opened.appender.append('!'));
            answers.push(opened.appender.close(), opened.appender.close(), File.readText(Path.join(root, 'a.txt')));
            const emptied = requireSuccessOutcome(FileStream.openAppender(Path.join(root, 'a.txt')));
            answers.push(emptied.appender.lengthInBytes(), emptied.appender.close());
            return answers;
        },
    },
    {
        name: 'a reader of ranges, its size and its kind',
        files: { 'a.txt': 'abcdef' },
        act: function(root) {
            const opened = requireSuccessOutcome(FileStream.openReader(Path.join(root, 'a.txt')));
            const answers: unknown[] = [
                opened.reader.readRange({ fromByte: 2, length: 3 }),
                opened.reader.readRange({ fromByte: 5, length: 3 }),
                opened.reader.sizeInBytes(),
                kindAndSize(opened.reader.status()),
            ];
            opened.reader.close();
            answers.push(FileStream.openReader(Path.join(root, 'none')));
            return answers;
        },
    },
    {
        name: 'an asynchronous reader of text and of bytes into place',
        files: { 'a.txt': 'abcdef' },
        act: async function(root) {
            const opened = requireSuccessOutcome(await FileStream.openReaderAsynchronously(Path.join(root, 'a.txt')));
            const bytes = new Uint8Array(4);
            const answers: unknown[] = [
                await opened.reader.readText(),
                await opened.reader.readInto(bytes, 3),
                bytes,
                kindAndSize(await opened.reader.status()),
                await opened.reader.close(),
            ];
            answers.push(await FileStream.openReaderAsynchronously(Path.join(root, 'none')));
            return answers;
        },
    },
    {
        name: 'an asynchronous writer, its size and its close',
        act: async function(root) {
            const opened = requireSuccessOutcome(await FileStream.openWriterAsynchronously(Path.join(root, 'a.txt')));
            const answers: unknown[] = [
                await opened.writer.write(utf8ToBytes('abc')),
                await opened.writer.write(utf8ToBytes('de')),
                await opened.writer.sizeInBytes(),
                await opened.writer.flushToDisk(),
                await opened.writer.close(),
            ];
            answers.push(File.readText(Path.join(root, 'a.txt')));
            return answers;
        },
    },
];

Test.group('fileSystemMemoryAdapter', function() {
    Test.table("answers each call as the machine's own file system does", rows, async function(testContext, row) {
        const root = testContext.temporaryDirectory();
        const native = await answerUnder(root, row);
        const memory = await runWithFileSystem(fileSystemMemoryAdapter(), function() {
            Assert.true(File.missing(root), 'the memory file system starts without the case directory the disk holds');
            requireSuccessOutcome(Directory.create(root));
            return answerUnder(root, row);
        });

        Assert.equal(memory, native);
    });

    Test.case('starts with the files its seed names, and the directories above them', function() {
        const files = fileSystemMemoryAdapter({ '/work/a.txt': 'text', '/work/inner/b.bin': utf8ToBytes('bytes') });

        Assert.equal(files.file.readText('/work/a.txt'), { outcome: 'Success', text: 'text' });
        Assert.equal(files.directory.list('/work', { recursive: true }), {
            outcome: 'Success',
            entries: [
                { name: 'a.txt', type: 'File' },
                { name: 'inner', type: 'Directory' },
                { name: 'inner/b.bin', type: 'File' },
            ],
        });
    });

    Test.case('takes a relative path from its root', function() {
        const files = fileSystemMemoryAdapter({ '/a.txt': 'text', '/inner/b.txt': 'text' });

        Assert.equal(files.file.readText('a.txt'), { outcome: 'Success', text: 'text' });
        Assert.equal(files.file.realPath('./inner/../a.txt'), { outcome: 'Success', realPath: '/a.txt' });
    });

    Test.case('makes a bare temporary prefix under its own /tmp', function() {
        const files = fileSystemMemoryAdapter();

        const made = requireSuccessOutcome(files.directory.createTemporary('run-')).path;

        Assert.matches(made, /^\/tmp\/run-[A-Za-z0-9]{6}$/u);
        Assert.true(files.file.exists(made));
    });

    Test.case('touches no disk, so what it writes is nowhere on the machine', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'a.txt');

        runWithFileSystem(fileSystemMemoryAdapter(), function() {
            Assert.succeeded(File.write(path, 'text', { createDirectories: true }));
            Assert.true(File.exists(path));
        });

        Assert.false(File.exists(path));
    });

    Test.case('answers each operation it has no part for with a failure naming it', function() {
        const answers = runWithFileSystem(fileSystemMemoryAdapter({ '/a.txt': 'text' }), function() {
            return [
                FilePipe.create('/inbox.pipe'),
                FilePipe.openForReading('/a.txt'),
                FileDescriptor.open('/a.txt', { access: 'Read' }),
                FileDescriptor.close(1),
                FileWatch.watch('/a.txt', {
                    changed: function() {
                        // No watch starts, so nothing is ever told.
                    },
                }),
                File.createSymbolicLink('/a.txt', '/link'),
                File.setOwnership('/a.txt', 0, 0),
                File.freeBytes('/a.txt'),
            ];
        });

        Assert.equal(
            answers.map(function(answer) {
                return answer.outcome === 'Failure' ? `${answer.failure}: ${answer.message}` : answer.outcome;
            }),
            [
                'Other: cannot create /inbox.pipe: not supported by the memory file system (FilePipe.create)',
                'Other: cannot read /a.txt: not supported by the memory file system (FilePipe.openForReading)',
                'Other: cannot read /a.txt: not supported by the memory file system (FileDescriptor.open)',
                'Other: cannot close descriptor 1: not supported by the memory file system (FileDescriptor.close)',
                'Other: cannot watch /a.txt: not supported by the memory file system (FileWatch.watch)',
                'Other: cannot link /link: not supported by the memory file system (File.createSymbolicLink)',
                'Other: cannot set the ownership of /a.txt: not supported by the memory file system (File.setOwnership)',
                'Other: cannot read the free space of the volume holding /a.txt: not supported by the memory file system (File.freeBytes)',
            ],
        );
    });

    Test.case('keeps a held reader on the file it opened, after the name moves on', function() {
        const files = fileSystemMemoryAdapter({ '/a.txt': 'first' });
        const opened = requireSuccessOutcome(files.stream.openReader('/a.txt'));

        Assert.succeeded(files.file.move('/a.txt', '/b.txt'));
        Assert.succeeded(files.file.write('/a.txt', 'second'));

        Assert.equal(opened.reader.readRange({ fromByte: 0, length: 5 }), {
            outcome: 'Success',
            bytes: utf8ToBytes('first'),
        });
        opened.reader.close();
    });
});
