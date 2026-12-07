// Reads a commit's first parent, and the entry its tree holds at a path, from git's own object files, loose or packed,
// in a history's own store or the alternates it names, with no git on the machine, as a sealed runner has, and copies a
// commit's whole tree from them, read-only and bounded. Git.ts reaches the same history through the git binary.

// Dependencies - Node
import * as NodeCrypto from 'node:crypto';
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';
import * as NodeZlib from 'node:zlib';

// Dependencies - Nexus
import {
    bytesAreEqual,
    bytesToAscii,
    bytesToHex,
    bytesToUtf8,
    byteView,
    hexToBytes,
    latin1ToBytes,
    utf8ByteLength,
} from '@nexus/source/encoding/ByteEncoding';
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import {
    errorCauseWithoutPath,
    isErrorNumberException,
    isFileNotFoundError,
} from '@nexus/source/errors/ErrorNumberException';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { isLowercaseHex } from '@nexus/source/validation/StringForm';
import { commonDirectoryOf } from '@nexus/source/version-control/GitDirectory';
import { GitTreeCopyWriteFailed } from '@nexus/source/version-control/GitTreeCopyWriteFailed';
import { PackEntryLead } from '@nexus/source/version-control/PackEntryLead';

// How many deltas a read follows to reach an object's whole content. Git writes no chain deeper than 4095,
// pack.depth's ceiling, and a chain that loops, such as a reference delta whose base is itself, would otherwise hold
// the read forever.
const deltaChainDeepest = 4095;

// The most bytes an object's content and each delta's may take, so a history naming a huge object can't take the
// reader's memory. A commit, and any object git keeps a commit as a delta of, is far smaller.
const objectBytesMost = 64 * 1024 * 1024;

// The four bytes that open a pack index of version 2 or later, which version 1 never does.
const packIndexMagic = new Uint8Array([0xff, 0x74, 0x4f, 0x63]);

// A version 2 pack index's magic, version and fan-out table: what comes before its names.
const packIndexHeaderBytes = 8 + 256 * 4;

// The most bytes a pack entry's type, size and base take before its deflated content: a size of nine bytes at most
// and a base's name of twenty, or a distance shorter than that.
const entryLeadBytesMost = 64;

// What an object holds, as git's own types say it.
type ObjectKindType = 'Commit' | 'Tree' | 'Blob' | 'Tag';

// Every kind an object may be.
const objectKinds: readonly ObjectKindType[] = ['Commit', 'Tree', 'Blob', 'Tag'];

// Each kind as a loose object's header spells it, which is also what its name is hashed over.
const objectKindWords: Readonly<Record<ObjectKindType, string>> = {
    Commit: 'commit',
    Tree: 'tree',
    Blob: 'blob',
    Tag: 'tag',
};

// Each whole object's kind by the type number a pack entry carries. 6 and 7 are deltas, read apart, and 5 is held by
// no object.
const packedKinds: ReadonlyMap<number, ObjectKindType> = new Map([
    [1, 'Commit'],
    [2, 'Tree'],
    [3, 'Blob'],
    [4, 'Tag'],
]);

// The type number of a pack entry that is a delta of a base at an earlier offset in the same pack.
const packedOffsetDelta = 6;

// The type number of a pack entry that is a delta of a base named by its object name, anywhere in the store.
const packedReferenceDelta = 7;

interface PackedPlaceInterface {
    readonly type: 'Packed';
    readonly packPath: string;
    readonly offset: number;
}

// Where an object's entry is read from: by its name, loose or in whichever pack holds it, or at an offset in one pack,
// as an offset delta names its base.
type ObjectPlaceType = { readonly type: 'Named'; readonly name: string } | PackedPlaceInterface;

// A whole object as the store keeps it: its kind and its content.
interface WholeEntryInterface {
    readonly type: 'Whole';
    readonly kind: ObjectKindType;
    readonly content: Uint8Array;
}

// One entry as the store keeps it: a whole object, or a delta of the object at its base.
type StoredEntryType =
    WholeEntryInterface | { readonly type: 'Delta'; readonly delta: Uint8Array; readonly base: ObjectPlaceType };

// Runs read and answers what it answers, or throws what it threw with context said before its message, as each layer
// of a read names where it was. A bug goes on up as it is.
function explained<Value>(context: string, read: () => Value): Value {
    try {
        return read();
    }
    catch(error) {
        rethrowIfBug(error);
        throw new Error(`${context}: ${errorMessage(error)}`, { cause: error });
    }
}

// The kind a loose object's header spells, or undefined for a word no kind has.
function kindOfWord(word: string): ObjectKindType | undefined {
    return objectKinds.find((kind) => objectKindWords[kind] === word);
}

// The name git gives an object: the sha1 of its kind, its size and its content.
function objectName(kind: ObjectKindType, content: Uint8Array): string {
    const hash = NodeCrypto.createHash('sha1');
    hash.update(`${objectKindWords[kind]} ${String(content.length)}\0`);
    hash.update(content);
    return hash.digest('hex');
}

// Opens a file to read, throwing its cause without its path, which is the machine's own.
function openToRead(path: string): number {
    try {
        return NodeFileSystem.openSync(path, 'r');
    }
    catch(error) {
        rethrowIfBug(error);
        throw new Error(errorCauseWithoutPath(error), { cause: error });
    }
}

// Reads length bytes of an open file at position, throwing when the file ends first.
function readAt(descriptor: number, length: number, position: number): Uint8Array {
    const bytes = new Uint8Array(length);
    let filled = 0;
    while(filled < length) {
        const read = NodeFileSystem.readSync(descriptor, bytes, filled, length - filled, position + filled);
        if(read === 0) {
            throw new Error(`the file ends ${String(length - filled)} bytes early`);
        }
        filled += read;
    }
    return bytes;
}

// Reads the offset of the index's entry at position, among count entries.
function readPackOffset(descriptor: number, count: number, position: number): number {
    // After the header come count names of 20 bytes and count checksums of 4, then the offsets.
    const small = byteView(
        explained("an offset can't be read", () =>
            readAt(descriptor, 4, packIndexHeaderBytes + count * 24 + position * 4),
        ),
    ).getUint32(0);
    if(small < 0x80000000) {
        return small;
    }
    const large = byteView(
        explained("a large offset can't be read", () =>
            readAt(descriptor, 8, packIndexHeaderBytes + count * 28 + (small - 0x80000000) * 8),
        ),
    ).getBigUint64(0);
    // An offset past what a number holds whole is past the end of any file this machine can read, and is refused
    // here rather than read as a nearby offset.
    if(large > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new Error(`the large offset ${String(large)} is past the end of any pack`);
    }
    return Number(large);
}

// Reads how far back an offset delta's base starts: seven bits a byte, most significant first, each byte after the
// first adding one before it shifts, so no distance has two spellings.
function readOffsetDistance(lead: PackEntryLead): number {
    let next = lead.readByte();
    if(next === undefined) {
        throw new Error("its base's distance is cut off");
    }
    let distance = next & 0x7f;
    while((next & 0x80) !== 0) {
        if(distance >= 2 ** 56) {
            throw new Error("its base's distance is too long to hold");
        }
        next = lead.readByte();
        if(next === undefined) {
            throw new Error("its base's distance is cut off");
        }
        distance = (distance + 1) * 128 + (next & 0x7f);
    }
    return distance;
}

// Whether bytes open with a zlib header naming deflate, a window zlib allows and no preset dictionary, which git
// never writes, so a file that isn't deflated at all says so rather than failing somewhere inside the stream.
function isZlibHeader(bytes: Uint8Array): boolean {
    const method = bytes[0];
    const flags = bytes[1];
    if(method === undefined || flags === undefined) {
        return false;
    }
    return (method & 0x0f) === 8 && method >> 4 <= 7 && (method * 256 + flags) % 31 === 0 && (flags & 0x20) === 0;
}

// Whether a thrown value is zlib's own word on a stream it can't inflate, its code one of zlib's, as `Z_DATA_ERROR`.
function isZlibError(error: unknown): boolean {
    return isErrorNumberException(error) && typeof error.code === 'string' && error.code.startsWith('Z_');
}

// The most deflated bytes read for a stream that may inflate to most bytes. Deflate grows content it can't shrink by
// a fraction of a percent, so a stream twice that long is none a deflater wrote, and the bound keeps a pack entry's
// read from taking the rest of a pack into memory.
function deflatedBytesMost(most: number): number {
    return most * 2 + 1024;
}

// Inflates the zlib stream that starts at start in an open file whole, at most most bytes of it, to its end, where
// zlib checks its checksum. Bytes after the stream's end are not read as part of it, as a pack's next entry follows.
function inflateAt(descriptor: number, start: number, most: number): Uint8Array {
    const available = NodeFileSystem.fstatSync(descriptor).size - start;
    const window = Math.min(available, deflatedBytesMost(most));
    const deflated = readAt(descriptor, Math.max(window, 0), start);
    if(!isZlibHeader(deflated)) {
        throw new Error("it isn't deflated: it doesn't open with a zlib header");
    }
    let content: Uint8Array;
    try {
        // Node takes no bound below one byte, and a stream past most is refused below either way.
        content = NodeZlib.inflateSync(deflated, { maxOutputLength: Math.max(most, 1) });
    }
    catch(error) {
        // Node says an inflate past maxOutputLength with a RangeError of its own code, which is this bound, not a bug.
        if(isErrorNumberException(error) && error.code === 'ERR_BUFFER_TOO_LARGE') {
            throw new Error(`it inflates past the ${String(most)} bytes it may take`, { cause: error });
        }
        if(isErrorNumberException(error) && error.code === 'Z_BUF_ERROR' && window < available) {
            throw new Error(`it doesn't inflate within the ${String(window)} deflated bytes it may take`, {
                cause: error,
            });
        }
        if(isZlibError(error)) {
            throw new Error(`it doesn't inflate: ${errorMessage(error)}`, { cause: error });
        }
        throw error;
    }
    if(content.length > most) {
        throw new Error(`it inflates past the ${String(most)} bytes it may take`);
    }
    return content;
}

// Inflates what a pack entry says is size bytes, and holds it to that size.
function inflateExactly(descriptor: number, start: number, size: number): Uint8Array {
    const content = inflateAt(descriptor, start, size);
    if(content.length !== size) {
        throw new Error(`it says ${String(size)} bytes and inflates to ${String(content.length)}`);
    }
    return content;
}

// Reads the entry at offset in a pack of version 2 or 3: its type and size, then its content deflated, or for a delta
// where its base is and the delta deflated.
function readPackEntry(packPath: string, offset: number): StoredEntryType {
    const descriptor = openToRead(packPath);
    try {
        const packBytes = NodeFileSystem.fstatSync(descriptor).size;
        const header = explained("its header can't be read", () => readAt(descriptor, 12, 0));
        const version = byteView(header).getUint32(4);
        if(bytesToAscii(header.subarray(0, 4)) !== 'PACK' || (version !== 2 && version !== 3)) {
            throw new Error("it isn't a pack of version 2 or 3");
        }
        if(offset < 12 || offset >= packBytes) {
            throw new Error(`the offset ${String(offset)} is outside its entries`);
        }
        const lead = new PackEntryLead(readAt(descriptor, Math.min(entryLeadBytesMost, packBytes - offset), offset));
        let next = lead.readByte();
        if(next === undefined) {
            throw new Error(`the entry at ${String(offset)} can't be read`);
        }
        const typeNumber = (next >> 4) & 7;
        // Sizes are summed by multiplying rather than shifting, since a shift holds only 32 bits.
        let size = next & 0x0f;
        for(let shift = 4; (next & 0x80) !== 0; shift += 7) {
            if(shift > 57) {
                throw new Error(`the entry at ${String(offset)} says a size too long to hold`);
            }
            next = lead.readByte();
            if(next === undefined) {
                throw new Error(`the entry at ${String(offset)} is cut off`);
            }
            size += (next & 0x7f) * 2 ** shift;
        }
        if(size > objectBytesMost) {
            throw new Error(
                `the entry at ${String(offset)} says ${String(size)} bytes, past the ${String(objectBytesMost)} an object may take`,
            );
        }
        let base: ObjectPlaceType | undefined;
        let kind: ObjectKindType | undefined;
        if(typeNumber === packedOffsetDelta) {
            const distance = explained(`the delta at ${String(offset)}`, () => readOffsetDistance(lead));
            // A distance of zero would name the delta itself, and one past the start names no entry.
            if(distance === 0 || distance > offset) {
                throw new Error(
                    `the delta at ${String(offset)} names its base ${String(distance)} bytes back, which is no earlier entry`,
                );
            }
            base = { type: 'Packed', packPath, offset: offset - distance };
        }
        else if(typeNumber === packedReferenceDelta) {
            const baseName = lead.readBytes(20);
            if(baseName === undefined) {
                throw new Error(`the delta at ${String(offset)} is cut off before its base's name`);
            }
            base = { type: 'Named', name: bytesToHex(baseName) };
        }
        else {
            kind = packedKinds.get(typeNumber);
            if(kind === undefined) {
                throw new Error(
                    `the entry at ${String(offset)} has the type ${String(typeNumber)}, which no entry has`,
                );
            }
        }
        const content = explained(`the entry at ${String(offset)}`, () =>
            inflateExactly(descriptor, offset + lead.position, size),
        );
        if(kind !== undefined) {
            return { type: 'Whole', kind, content };
        }
        if(base === undefined) {
            // Every type number either names a kind or names a base above, so this is never reached.
            throw new Error(`the entry at ${String(offset)} is neither whole nor a delta`);
        }
        return { type: 'Delta', delta: content, base };
    }
    finally {
        NodeFileSystem.closeSync(descriptor);
    }
}

// Builds an object from its base and a delta: the base's size and the result's, then instructions that either copy a
// run of the base or insert bytes the delta holds.
function applyDelta(base: Uint8Array, delta: Uint8Array): Uint8Array {
    let position = 0;
    const readSize = function(): number {
        let size = 0;
        for(let shift = 0; ; shift += 7) {
            const next = delta[position];
            if(next === undefined || shift > 57) {
                throw new Error('its sizes are cut off');
            }
            position++;
            size += (next & 0x7f) * 2 ** shift;
            if((next & 0x80) === 0) {
                return size;
            }
        }
    };
    const baseSize = readSize();
    const resultSize = readSize();
    if(baseSize !== base.length) {
        throw new Error(`it is of a base of ${String(baseSize)} bytes, and its base holds ${String(base.length)}`);
    }
    if(resultSize > objectBytesMost) {
        throw new Error(
            `it builds ${String(resultSize)} bytes, past the ${String(objectBytesMost)} an object may take`,
        );
    }
    const result = new Uint8Array(resultSize);
    let built = 0;
    for(let instruction = delta[position]; instruction !== undefined; instruction = delta[position]) {
        position++;
        if((instruction & 0x80) !== 0) {
            // The low four bits say which bytes of the copy's offset follow, the next three which of its size.
            let copyOffset = 0;
            let copySize = 0;
            for(let bit = 0; bit < 7; bit++) {
                if((instruction & (1 << bit)) === 0) {
                    continue;
                }
                const next = delta[position];
                if(next === undefined) {
                    throw new Error('a copy is cut off');
                }
                if(bit < 4) {
                    copyOffset += next * 2 ** (8 * bit);
                }
                else {
                    copySize += next * 2 ** (8 * (bit - 4));
                }
                position++;
            }
            if(copySize === 0) {
                copySize = 0x10000;
            }
            if(copyOffset + copySize > base.length) {
                throw new Error('a copy reaches past its base');
            }
            if(built + copySize > resultSize) {
                throw new Error('a copy builds past the size it says');
            }
            result.set(base.subarray(copyOffset, copyOffset + copySize), built);
            built += copySize;
        }
        else if(instruction !== 0) {
            if(position + instruction > delta.length) {
                throw new Error('an insert is cut off');
            }
            if(built + instruction > resultSize) {
                throw new Error('an insert builds past the size it says');
            }
            result.set(delta.subarray(position, position + instruction), built);
            built += instruction;
            position += instruction;
        }
        else {
            throw new Error('it holds the instruction zero, which git reserves');
        }
    }
    if(built !== resultSize) {
        throw new Error(`it says ${String(resultSize)} bytes and builds ${String(built)}`);
    }
    return result;
}

// Orders two byte strings as git orders names: byte by byte, a shorter one first when it is the other's start.
function compareBytes(left: Uint8Array, right: Uint8Array): number {
    const length = Math.min(left.length, right.length);
    for(let index = 0; index < length; index++) {
        const difference = (left[index] ?? 0) - (right[index] ?? 0);
        if(difference !== 0) {
            return difference;
        }
    }
    return left.length - right.length;
}

// Finds an object's offset in its pack through a version 2 pack index: a fan-out table of how many names start at or
// below each first byte, the names sorted, their checksums, then each offset in four bytes, or, with the top bit set,
// the place of its eight bytes in a table of large offsets. It reads only the bytes it needs, and answers undefined
// when the index doesn't hold the name.
function findInPackIndex(indexPath: string, name: Uint8Array): number | undefined {
    const descriptor = openToRead(indexPath);
    try {
        const header = explained("its header can't be read", () => readAt(descriptor, packIndexHeaderBytes, 0));
        if(!bytesAreEqual(header.subarray(0, 4), packIndexMagic) || byteView(header).getUint32(4) !== 2) {
            throw new Error("it isn't a pack index of version 2");
        }
        const fanOut = (index: number): number => byteView(header).getUint32(8 + index * 4);
        const count = fanOut(255);
        const firstByte = name[0] ?? 0;
        let low = firstByte > 0 ? fanOut(firstByte - 1) : 0;
        let high = fanOut(firstByte);
        if(low > high || high > count) {
            throw new Error("its fan-out table doesn't count up");
        }
        while(low < high) {
            const middle = low + Math.floor((high - low) / 2);
            const entry = explained("a name can't be read", () =>
                readAt(descriptor, 20, packIndexHeaderBytes + middle * 20),
            );
            const comparison = compareBytes(entry, name);
            if(comparison === 0) {
                return readPackOffset(descriptor, count, middle);
            }
            if(comparison < 0) {
                low = middle + 1;
            }
            else {
                high = middle;
            }
        }
        return undefined;
    }
    finally {
        NodeFileSystem.closeSync(descriptor);
    }
}

// The deepest alternates file whose alternates are read, the store's own at 0, as git bounds them. Git passes over a
// deeper file's alternates with an error; this refuses them, since a store read without them may lack what it holds.
const alternatesDeepest = 5;

// How many alternates one store reads, so a history can't name more stores than a look through them all can bear.
const alternatesMost = 64;

// The most bytes an alternates file may take, far past what any list of directories takes.
const alternatesFileBytesMost = 64 * 1024;

// Where an objects directory names its alternates, from that directory.
const alternatesFile = NodePath.join('info', 'alternates');

// A line git's C quoting wrote, read a byte a character: a double quote at each end, and between them any byte but a
// double quote or a backslash, or a backslash before one of a, b, f, n, r, t and v, a backslash, a double quote, or
// three octal digits spelling a byte.
const cQuotedLine = /^"(?:[^"\\]|\\[abfnrtv\\"]|\\[0-3][0-7]{2})*"$/u;

// One escape of a line cQuotedLine holds, the part after its backslash captured.
const cQuotedEscape = /\\([abfnrtv\\"]|[0-3][0-7]{2})/gu;

// The byte each letter after a backslash stands for in git's C quoting.
const cQuotedLetters: Readonly<Record<string, number>> = {
    a: 0x07,
    b: 0x08,
    f: 0x0c,
    n: 0x0a,
    r: 0x0d,
    t: 0x09,
    v: 0x0b,
};

// A line, read a byte a character, unquoted as git's C quoting wrote it, or undefined when it isn't quoted so, as a
// line git can't unquote it reads as it stands.
function unquotedLine(line: string): string | undefined {
    if(!cQuotedLine.test(line)) {
        return undefined;
    }
    return line.slice(1, -1).replace(cQuotedEscape, function(_, escape: string): string {
        const letter = cQuotedLetters[escape];
        if(letter !== undefined) {
            return String.fromCharCode(letter);
        }
        return escape.length === 3 ? String.fromCharCode(Number.parseInt(escape, 8)) : escape;
    });
}

// Reads at most most bytes of an open file from where it stands, fewer when it ends first.
function readUpTo(descriptor: number, most: number): Uint8Array {
    const bytes = new Uint8Array(most);
    let filled = 0;
    while(filled < most) {
        const read = NodeFileSystem.readSync(descriptor, bytes, filled, most - filled, null);
        if(read === 0) {
            break;
        }
        filled += read;
    }
    return bytes.subarray(0, filled);
}

// The objects directories an alternates file names, as it spells them, none when there is no file. A line holding a
// path that isn't UTF-8 throws, since Node opens a path only by its text.
function readAlternatesFile(path: string): string[] {
    let descriptor: number;
    try {
        descriptor = NodeFileSystem.openSync(path, 'r');
    }
    catch(error) {
        rethrowIfBug(error);
        if(isFileNotFoundError(error)) {
            return [];
        }
        throw new Error(errorCauseWithoutPath(error), { cause: error });
    }
    let content: Uint8Array;
    try {
        content = readUpTo(descriptor, alternatesFileBytesMost + 1);
    }
    catch(error) {
        rethrowIfBug(error);
        throw new Error(errorCauseWithoutPath(error), { cause: error });
    }
    finally {
        NodeFileSystem.closeSync(descriptor);
    }
    if(content.length > alternatesFileBytesMost) {
        throw new Error(`it holds more than the ${String(alternatesFileBytesMost)} bytes it may take`);
    }
    const written: string[] = [];
    for(const line of bytesToAscii(content).split('\n')) {
        if(line === '' || line.startsWith('#')) {
            continue;
        }
        const alternate = bytesToUtf8(latin1ToBytes(unquotedLine(line) ?? line), {
            invalidBytes: 'Refuse',
            byteOrderMark: 'Keep',
        });
        if(alternate === undefined) {
            throw new Error("it names a path that isn't UTF-8, which can't be opened by its text");
        }
        // Node refuses a path holding a zero byte as a defect in its caller, so the file's own words are refused here.
        if(alternate.includes('\0')) {
            throw new Error("it names a path holding a zero byte, which can't be opened");
        }
        written.push(alternate);
    }
    return written;
}

// The path made absolute with every link resolved, as git compares alternates. It throws the system's own error.
function resolvedPath(path: string): string {
    return NodeFileSystem.realpathSync(NodePath.resolve(path));
}

// The directory at path, resolved as resolvedPath says, throwing its cause without its path when it is missing, isn't
// a directory, or can't be opened. It is asked whether it is a directory before it is opened, so a named pipe is never
// opened and waited on.
function realDirectory(path: string): string {
    let real: string;
    let isDirectory: boolean;
    try {
        real = resolvedPath(path);
        isDirectory = NodeFileSystem.statSync(real).isDirectory();
    }
    catch(error) {
        rethrowIfBug(error);
        throw new Error(errorCauseWithoutPath(error), { cause: error });
    }
    if(!isDirectory) {
        throw new Error("it isn't a directory");
    }
    try {
        NodeFileSystem.closeSync(NodeFileSystem.openSync(real, 'r'));
    }
    catch(error) {
        rethrowIfBug(error);
        throw new Error(errorCauseWithoutPath(error), { cause: error });
    }
    return real;
}

/*
 * The objects directories an objects directory's `info/alternates` names, as real paths, each followed by its own
 * alternates before the next, as git reads them, so a history cloned with `--reference` or `--shared` holds its
 * objects. A file holds one objects directory a line, blank lines and lines starting `#` passed over, a line git's C
 * quoting wrote unquoted, and a relative path read from the objects directory whose file names it. An alternate named
 * twice is read once, as git does. One that is missing, isn't a directory or can't be opened throws, as does one that
 * names a store it is reached through, a loop, one past alternatesDeepest, and one past alternatesMost; each says the
 * alternate as its file spells it, never a path of the machine's. An objects directory that isn't there names none.
 */
function readAlternates(objectsDirectory: string): string[] {
    let own: string;
    try {
        own = resolvedPath(objectsDirectory);
    }
    catch(error) {
        rethrowIfBug(error);
        if(isFileNotFoundError(error)) {
            return [];
        }
        throw new Error(`the objects directory can't be read: ${errorCauseWithoutPath(error)}`, { cause: error });
    }
    const found: string[] = [];
    const seen = new Set([own]);
    const follow = function(directory: string, reached: readonly string[], depth: number, naming: string): void {
        const written = explained(`${naming} can't be read`, () =>
            readAlternatesFile(NodePath.join(directory, alternatesFile)),
        );
        for(const alternate of written) {
            const spelled = JSON.stringify(alternate);
            if(depth > alternatesDeepest) {
                throw new Error(
                    `${naming} names the alternate ${spelled}, past the ${String(alternatesDeepest + 1)} alternates deep git reads`,
                );
            }
            const real = explained(`${naming} names the alternate ${spelled}, which can't be read`, () =>
                realDirectory(NodePath.resolve(directory, alternate)),
            );
            if(reached.includes(real)) {
                throw new Error(
                    `${naming} names the alternate ${spelled}, a store it is reached through, so its alternates loop`,
                );
            }
            if(seen.has(real)) {
                continue;
            }
            if(found.length === alternatesMost) {
                throw new Error(
                    `${naming} names the alternate ${spelled}, past the ${String(alternatesMost)} alternates a history may hold`,
                );
            }
            seen.add(real);
            found.push(real);
            follow(real, [...reached, real], depth + 1, `the alternate ${spelled}'s info/alternates`);
        }
    };
    follow(own, [own], 0, 'objects/info/alternates');
    return found;
}

// Reads the pack entry at a packed place, naming the pack it is in.
function readPackedPlace(packed: PackedPlaceInterface): StoredEntryType {
    return explained(`the pack ${NodePath.basename(packed.packPath)}`, () =>
        readPackEntry(packed.packPath, packed.offset),
    );
}

// Reads objects from a store, loose or packed, in its own objects directory and then in each of its alternates'.
class ObjectStore {
    // The objects directory.
    readonly directory: string;

    // The stores its alternates name, in the order git reads them, read on the first look its own directory doesn't
    // answer and kept for every look after, since a store lives for one read of a history.
    alternateStores: ObjectStore[] | undefined = undefined;

    constructor(directory: string) {
        this.directory = directory;
    }

    // The stores its alternates name, read once. An alternate that can't be read throws, naming it.
    alternates(): ObjectStore[] {
        this.alternateStores ??= readAlternates(this.directory).map((directory) => new ObjectStore(directory));
        return this.alternateStores;
    }

    // Reads an object by its name and holds its content to its name, so a store that answers another object's content
    // for a name fails closed. A delta's chain is followed one entry at a time, each file closed before the next is
    // opened, then the deltas are applied from the whole object up, so a deep or looping chain holds no file open and
    // stops at deltaChainDeepest.
    read(name: string): WholeEntryInterface {
        if(!isLowercaseHex(name, 40)) {
            throw new Error(`${JSON.stringify(name)} isn't an object's name, 40 lowercase hex digits`);
        }
        const deltas: Uint8Array[] = [];
        let place: ObjectPlaceType = { type: 'Named', name };
        let whole: WholeEntryInterface;
        for(;;) {
            if(deltas.length > deltaChainDeepest) {
                throw new Error(
                    `the object ${name} can't be read: its chain of deltas is deeper than ${String(deltaChainDeepest)}`,
                );
            }
            let entry: StoredEntryType;
            try {
                entry = this.readPlace(place);
            }
            catch(error) {
                rethrowIfBug(error);
                let message = errorMessage(error);
                if(deltas.length > 0 && place.type === 'Named') {
                    message = `the base ${place.name} of a delta: ${message}`;
                }
                throw new Error(`the object ${name} can't be read: ${message}`, { cause: error });
            }
            if(entry.type === 'Whole') {
                whole = entry;
                break;
            }
            deltas.push(entry.delta);
            place = entry.base;
        }
        let content = whole.content;
        for(const delta of deltas.toReversed()) {
            content = explained(`the object ${name} can't be read: a delta of its chain`, () =>
                applyDelta(content, delta),
            );
        }
        const hashed = objectName(whole.kind, content);
        if(hashed !== name) {
            throw new Error(`the object ${name} holds content whose name is ${hashed}`);
        }
        return { type: 'Whole', kind: whole.kind, content };
    }

    // Reads the one entry at place: a loose object or a pack entry by its name, in the store's own directory and then
    // its alternates', or a pack entry by its offset.
    readPlace(place: ObjectPlaceType): StoredEntryType {
        if(place.type === 'Packed') {
            return readPackedPlace(place);
        }
        const own = this.readNamedHere(place.name);
        if(own !== undefined) {
            return own;
        }
        for(const alternate of this.alternates()) {
            const entry = alternate.readNamedHere(place.name);
            if(entry !== undefined) {
                return entry;
            }
        }
        throw new Error('no loose object and no pack holds it');
    }

    // Reads the entry named from the store's own directory, loose or packed, leaving its alternates unread, or
    // undefined when neither holds it.
    readNamedHere(name: string): StoredEntryType | undefined {
        const loose = this.readLoose(name);
        if(loose !== undefined) {
            return loose;
        }
        const packed = this.findPackedOrNone(name);
        return packed === undefined ? undefined : readPackedPlace(packed);
    }

    // Reads a loose object: its kind, its size and its content, after a zero byte, deflated together in a file named
    // by its name. A name with no file answers undefined, so the packs are read next.
    readLoose(name: string): WholeEntryInterface | undefined {
        let descriptor: number;
        try {
            descriptor = NodeFileSystem.openSync(NodePath.join(this.directory, name.slice(0, 2), name.slice(2)), 'r');
        }
        catch(error) {
            rethrowIfBug(error);
            if(isFileNotFoundError(error)) {
                return undefined;
            }
            // The path is the machine's, and the object's name says which file it was.
            throw new Error(errorCauseWithoutPath(error), { cause: error });
        }
        let inflated: Uint8Array;
        try {
            inflated = explained('its loose file', () => inflateAt(descriptor, 0, objectBytesMost + 64));
        }
        finally {
            NodeFileSystem.closeSync(descriptor);
        }
        const zero = inflated.indexOf(0);
        const header = bytesToAscii(inflated.subarray(0, zero < 0 ? inflated.length : zero));
        const content = inflated.subarray(zero + 1);
        const space = header.indexOf(' ');
        const word = header.slice(0, space);
        const sizeText = header.slice(space + 1);
        if(zero < 0 || space < 0 || !/^[0-9]+$/u.test(sizeText)) {
            throw new Error("its loose file doesn't open with a kind and a size");
        }
        const kind = kindOfWord(word);
        if(kind === undefined) {
            throw new Error(`its loose file names the kind ${JSON.stringify(word)}, which no object has`);
        }
        const size = Number(sizeText);
        if(size !== content.length) {
            throw new Error(`its loose file says ${sizeText} bytes and holds ${String(content.length)}`);
        }
        return { type: 'Whole', kind, content };
    }

    // Whether the store holds an object, loose or packed, in its own directory or an alternate's, without reading it.
    // Anything but the object's absence that stops the look throws, an alternate that can't be read among them.
    holds(name: string): boolean {
        if(!isLowercaseHex(name, 40)) {
            return false;
        }
        return this.holdsHere(name) || this.alternates().some((alternate) => alternate.holdsHere(name));
    }

    // Whether the store's own directory holds an object, loose or packed, leaving its alternates unread.
    holdsHere(name: string): boolean {
        try {
            NodeFileSystem.lstatSync(NodePath.join(this.directory, name.slice(0, 2), name.slice(2)));
            return true;
        }
        catch(error) {
            rethrowIfBug(error);
            if(!isFileNotFoundError(error)) {
                throw new Error(`the object ${name} can't be looked for: ${errorCauseWithoutPath(error)}`, {
                    cause: error,
                });
            }
        }
        return this.findPackedOrNone(name) !== undefined;
    }

    // Finds the pack that holds an object and its offset there, through the pack indexes of the store's own directory,
    // or undefined when no pack of it holds the object.
    findPackedOrNone(name: string): PackedPlaceInterface | undefined {
        const packDirectory = NodePath.join(this.directory, 'pack');
        let files: string[];
        try {
            files = NodeFileSystem.readdirSync(packDirectory);
        }
        catch(error) {
            rethrowIfBug(error);
            // A store with no pack directory holds no pack to read, as git's own glob of the indexes answers. One whose
            // pack directory can't be listed throws, never an object missing, since what it holds can't be known.
            if(!isFileNotFoundError(error)) {
                throw new Error(`the pack directory can't be read: ${errorCauseWithoutPath(error)}`, { cause: error });
            }
            files = [];
        }
        const indexes = files.filter((file) => file.startsWith('pack-') && file.endsWith('.idx')).sort();
        const raw = hexToBytes(name);
        for(const index of indexes) {
            const indexPath = NodePath.join(packDirectory, index);
            const offset = explained(`the pack index ${index}`, () => findInPackIndex(indexPath, raw));
            if(offset !== undefined) {
                return { type: 'Packed', packPath: `${indexPath.slice(0, -'.idx'.length)}.pack`, offset };
            }
        }
        return undefined;
    }
}

// The store of a git directory: a linked worktree's is its repository's, which commondir names. Node refuses a path
// holding a zero byte as a defect in its caller, so one a commondir names is refused here, in words.
function gitDirectoryStore(gitDirectory: string): ObjectStore {
    const directory = NodePath.join(commonDirectoryOf(gitDirectory), 'objects');
    if(directory.includes('\0')) {
        throw new Error(
            "the history's objects directory is named by a path holding a zero byte, which can't be opened",
        );
    }
    return new ObjectStore(directory);
}

// One entry of a tree as git keeps it: its mode as git writes it, its name, and the name of the object it holds.
export interface TreeEntryInterface {
    readonly mode: string;
    readonly name: string;
    readonly object: string;
}

// The mode of a gitlink, the entry a submodule leaves in its parent's tree: the commit it pins, whose objects live in
// the submodule's own repository.
export const GitlinkMode = '160000';

// The mode of an entry that is itself a tree, as git writes it, with no leading zero.
const treeMode = '40000';

// Where the first blank line starts, two newlines in a row, or -1 when there is none.
function blankLineAt(content: Uint8Array): number {
    for(
        let index = content.indexOf(0x0a);
        index >= 0 && index + 1 < content.length;
        index = content.indexOf(0x0a, index + 1)
    ) {
        if(content[index + 1] === 0x0a) {
            return index;
        }
    }
    return -1;
}

// A commit's header lines, up to the blank line before its message. Latin-1 keeps one character a byte, so no byte
// that isn't text can pass as a hex digit.
function commitHeaderLines(content: Uint8Array): string[] {
    const headerEnd = blankLineAt(content);
    return bytesToAscii(content.subarray(0, headerEnd < 0 ? content.length : headerEnd)).split('\n');
}

// Reads the tree a commit names from its content, its first header.
function treeOf(commit: string, content: Uint8Array): string {
    const treeLine = commitHeaderLines(content)[0] ?? '';
    const tree = treeLine.slice('tree '.length);
    if(!treeLine.startsWith('tree ') || !isLowercaseHex(tree, 40)) {
        throw new Error(`the commit ${commit} doesn't start with its tree`);
    }
    return tree;
}

// Reads a commit's first parent from its content: the parents follow its tree, before any other header, and the
// first of them is the first parent.
function firstParentOf(commit: string, content: Uint8Array): string | undefined {
    treeOf(commit, content);
    const parentLine = commitHeaderLines(content)[1];
    if(parentLine === undefined || !parentLine.startsWith('parent ')) {
        return undefined;
    }
    const parent = parentLine.slice('parent '.length);
    if(!isLowercaseHex(parent, 40)) {
        throw new Error(`the commit ${commit} names a parent that isn't 40 lowercase hex digits`);
    }
    return parent;
}

// One entry of a tree with its name as the bytes git keeps, which a copy decodes itself.
interface TreeEntryBytesInterface {
    readonly mode: string;
    readonly name: Uint8Array;
    readonly object: string;
}

// Reads a tree's entries from its content: each a mode in octal digits, a space, a name, a zero byte, then the twenty
// bytes of the object it names. A tree that doesn't read whole throws, naming it.
function treeEntryBytes(tree: string, content: Uint8Array): TreeEntryBytesInterface[] {
    const entries: TreeEntryBytesInterface[] = [];
    let position = 0;
    while(position < content.length) {
        const space = content.indexOf(0x20, position);
        const zero = space < 0 ? -1 : content.indexOf(0, space + 1);
        if(space < 0 || zero < 0 || zero + 21 > content.length) {
            throw new Error(`the tree ${tree} is cut off in an entry`);
        }
        const mode = bytesToAscii(content.subarray(position, space));
        if(!/^[0-7]{1,6}$/u.test(mode)) {
            throw new Error(`the tree ${tree} holds an entry whose mode isn't octal digits`);
        }
        entries.push({
            mode,
            name: content.subarray(space + 1, zero),
            object: bytesToHex(content.subarray(zero + 1, zero + 21)),
        });
        position = zero + 21;
    }
    return entries;
}

// Reads a tree's entries from its content, each name read a byte a character, as readPathEntry matches it. A tree that doesn't read whole
// throws, naming it.
function treeEntries(tree: string, content: Uint8Array): TreeEntryInterface[] {
    return treeEntryBytes(tree, content).map(function(entry) {
        return { mode: entry.mode, name: bytesToAscii(entry.name), object: entry.object };
    });
}

// Reads the object named from a store, holding it to the kind asked for.
function readKind(store: ObjectStore, name: string, kind: ObjectKindType): Uint8Array {
    const object = store.read(name);
    if(object.kind !== kind) {
        throw new Error(`${name} is a ${objectKindWords[object.kind]}, and a ${objectKindWords[kind]} was asked for`);
    }
    return object.content;
}

// Reads the entry the commit named holds at path, its parts split on `/`, from the objects of the git directory, with
// no git on the machine: a submodule's gitlink, a file or a tree. Undefined when its tree holds nothing at path, or
// holds something other than a tree where path goes on. It throws for anything it can't read whole, never a guess.
export function readPathEntry(gitDirectory: string, commit: string, path: string): TreeEntryInterface | undefined {
    const store = gitDirectoryStore(gitDirectory);
    let tree = treeOf(commit, readKind(store, commit, 'Commit'));
    const parts = path.split('/');
    for(const [index, part] of parts.entries()) {
        const entry = treeEntries(tree, readKind(store, tree, 'Tree')).find((candidate) => candidate.name === part);
        if(entry === undefined) {
            return undefined;
        }
        if(index === parts.length - 1) {
            return entry;
        }
        if(entry.mode !== treeMode) {
            return undefined;
        }
        tree = entry.object;
    }
    return undefined;
}

// Reads the blob named from the objects of the git directory, with no git on the machine, and answers its bytes. It
// throws for anything it can't read whole, never a guess: an object that isn't there, isn't a blob, or whose content
// isn't what its name says.
export function readBlob(gitDirectory: string, blob: string): Uint8Array {
    return readKind(gitDirectoryStore(gitDirectory), blob, 'Blob');
}

// Whether the objects of the git directory hold the object named, loose or in a pack, in its own store or an alternate,
// read without reading the object itself, or undefined when the directory holds no objects directory and so is no
// repository at all. A name that isn't 40 lowercase hex digits is held by no store. A part of the store or an alternate
// that can't be read throws, naming why, never an object missing, since what the history holds can't be known.
export function repositoryHoldsObject(gitDirectory: string, name: string): boolean | undefined {
    const store = gitDirectoryStore(gitDirectory);
    try {
        if(!NodeFileSystem.statSync(store.directory).isDirectory()) {
            return undefined;
        }
    }
    catch(error) {
        rethrowIfBug(error);
        if(isFileNotFoundError(error)) {
            return undefined;
        }
        throw new Error(`the history's objects can't be looked for: ${errorCauseWithoutPath(error)}`, { cause: error });
    }
    return store.holds(name);
}

// Reads the commit named from the objects of the git directory, with no git on the machine, and answers its first
// parent, undefined for a commit with none. It throws for anything it can't read whole, never a guess: an object that
// isn't there, isn't a commit, or whose content isn't what its name says.
export function readFirstParent(gitDirectory: string, commit: string): string | undefined {
    const object = gitDirectoryStore(gitDirectory).read(commit);
    if(object.kind !== 'Commit') {
        throw new Error(`${commit} is a ${objectKindWords[object.kind]}, and a commit was asked for`);
    }
    return firstParentOf(commit, object.content);
}

// The bounds a copy holds a tree to, each refused in words past it: how many entries it copies, a file, a link and a
// directory each counting one, how many bytes the files' contents and the links' targets take together, how many
// bytes a path takes, and how many directories deep a directory sits, one for each at the tree's root.
export interface TreeCopyBoundsInterface {
    readonly files: number;
    readonly bytes: number;
    readonly pathBytes: number;
    readonly depth: number;
}

export interface TreeCopyOptionsInterface {
    readonly bounds: TreeCopyBoundsInterface;
    // Whether the disk the tree is copied on folds case, so two names that differ only in case would land on one path.
    // On such a disk the copy refuses them, naming both.
    readonly foldsCase: boolean;
}

// The modes of a file, an executable file and a link, as git writes them, and the mode git once wrote for a file its
// group could write, which git reads as a plain file and a copy does too.
const fileMode = '100644';
const executableMode = '100755';
const groupWritableFileMode = '100664';
const linkMode = '120000';

// What a copied file, a copied executable and a copied directory may do once the copy is done: be read, run and listed,
// never written. A link's own mode means nothing to the system, so a link is left as it is made.
const copiedFilePermissions = 0o444;
const copiedExecutablePermissions = 0o555;
const copiedDirectoryPermissions = 0o555;

// How deep the walk for submodules' repositories goes under a modules directory. A submodule named with slashes nests
// a directory a part, and no history nests anywhere near this deep.
const submoduleWalkDeepest = 64;

// Whether a directory is a git directory: it holds an objects directory and a `HEAD`, as git's own repositories under
// modules do. Links are never followed, so the walk stays where git keeps them.
function holdsGitDirectory(directory: string): boolean {
    const objects = File.status(NodePath.join(directory, 'objects'), { followSymbolicLinks: false });
    if(objects.outcome === 'Failure' || objects.type !== 'Directory') {
        return false;
    }
    const head = File.status(NodePath.join(directory, 'HEAD'), { followSymbolicLinks: false });
    return head.outcome === 'Success' && head.type === 'File';
}

/*
 * The git directories where a repository keeps its submodules' own repositories: under the git directory's own
 * modules first, where a linked worktree keeps its submodules, then under the common directory's, each by submodule
 * name, a nested submodule's under its parent's own modules, in name order. A directory that can't be listed holds
 * none for this walk, so a commit only it holds is refused as one the history doesn't hold, never fetched.
 */
function submoduleGitDirectories(gitDirectory: string): string[] {
    const found: string[] = [];
    const visit = function(directory: string, depth: number): void {
        if(depth > submoduleWalkDeepest) {
            return;
        }
        // The listing names each entry's kind as the system keeps it, a link never followed, in name order.
        const listing = Directory.list(directory);
        if(listing.outcome === 'Failure') {
            return;
        }
        for(const entry of listing.entries) {
            if(entry.type !== 'Directory') {
                continue;
            }
            const path = NodePath.join(directory, entry.name);
            if(holdsGitDirectory(path)) {
                found.push(path);
                visit(NodePath.join(path, 'modules'), depth + 1);
            }
            else {
                visit(path, depth + 1);
            }
        }
    };
    visit(NodePath.join(gitDirectory, 'modules'), 0);
    // For a repository's own git directory the common directory is the same one, walked once.
    const commonDirectory = commonDirectoryOf(gitDirectory);
    if(NodePath.resolve(commonDirectory) !== NodePath.resolve(gitDirectory)) {
        visit(NodePath.join(commonDirectory, 'modules'), 0);
    }
    return found;
}

// Where a path sits in words: the tree's root, or the path itself.
function placeOf(path: string): string {
    return path === '' ? "the tree's root" : JSON.stringify(path);
}

// A path in a message: the tree's own, quoted so a space or an odd character in it reads as part of it.
function quoted(path: string): string {
    return JSON.stringify(path);
}

// Refuses a name that would reach out of the tree or isn't one part of a path: empty, `.` or `..`, an absolute path,
// one holding a `..` part or any slash, or `.git`, which git itself never checks out.
function checkCopiedName(name: string, path: string, prefix: string): void {
    if(name === '') {
        throw new Error(`the tree holds an entry with no name under ${placeOf(prefix)}`);
    }
    if(name.startsWith('/')) {
        throw new Error(`the path ${quoted(path)} is absolute, and a copy holds every path inside its tree`);
    }
    if(name.split('/').includes('..')) {
        throw new Error(`the path ${quoted(path)} has a .. part, which would reach out of the tree`);
    }
    if(name === '.' || name.includes('/')) {
        throw new Error(`the path ${quoted(path)} holds a name that isn't one part of a path`);
    }
    if(name.toLowerCase() === '.git') {
        throw new Error(`the path ${quoted(path)} names .git, which git itself never checks out`);
    }
}

// Something already at a path the copy makes new is another path of the tree, landing on it on a disk that doesn't
// tell their names apart, and is refused; any other failure to write is the machine's.
function copyWriteError(error: unknown, path: string): Error {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    if(code === 'EEXIST') {
        return new Error(
            `the path ${quoted(path)} lands where another path of the tree was copied, on a disk that doesn't tell their names apart`,
            { cause: error },
        );
    }
    return new GitTreeCopyWriteFailed(`${placeOf(path)} can't be copied: ${errorCauseWithoutPath(error)}`, {
        cause: error,
    });
}

// Makes a directory only the run can write until the copy is done, refusing one already there.
function makeCopiedDirectory(full: string, path: string): void {
    try {
        NodeFileSystem.mkdirSync(full, { mode: 0o700 });
    }
    catch(error) {
        rethrowIfBug(error);
        throw copyWriteError(error, path);
    }
}

// Copies a file new with content, refusing anything already at its path and never writing through a link, then takes
// its write permission away.
function writeCopiedFile(content: Uint8Array, full: string, path: string, permissions: number): void {
    let descriptor: number;
    try {
        descriptor = NodeFileSystem.openSync(
            full,
            NodeFileSystem.constants.O_WRONLY |
                NodeFileSystem.constants.O_CREAT |
                NodeFileSystem.constants.O_EXCL |
                NodeFileSystem.constants.O_NOFOLLOW,
            0o600,
        );
    }
    catch(error) {
        rethrowIfBug(error);
        throw copyWriteError(error, path);
    }
    try {
        let written = 0;
        while(written < content.length) {
            written += NodeFileSystem.writeSync(descriptor, content, written);
        }
        NodeFileSystem.fchmodSync(descriptor, permissions);
    }
    catch(error) {
        rethrowIfBug(error);
        throw copyWriteError(error, path);
    }
    finally {
        NodeFileSystem.closeSync(descriptor);
    }
}

// Copies a link as a link, pointing wherever targetBytes say, which may be out of the tree: the copy itself never
// follows it, since every file it makes is made new and never through a link.
function writeCopiedLink(targetBytes: Uint8Array, full: string, path: string): void {
    const target = bytesToUtf8(targetBytes, { invalidBytes: 'Refuse', byteOrderMark: 'Keep' });
    if(target === undefined || target === '' || target.includes('\0')) {
        throw new Error(`the link ${quoted(path)} points at a target that isn't a path`);
    }
    try {
        NodeFileSystem.symlinkSync(target, full);
    }
    catch(error) {
        rethrowIfBug(error);
        throw copyWriteError(error, path);
    }
}

// The path an entry named name copies at under prefix, the tree's root when prefix is empty.
function pathUnder(prefix: string, name: string): string {
    return prefix === '' ? name : `${prefix}/${name}`;
}

/*
 * Copies the tree the commit named holds into destination, a directory that isn't there yet, from the objects of the
 * git directory, with no git on the machine and no network, and leaves no file or directory in it writable, an
 * executable file still executable. Links are copied as links and never followed. Each submodule is copied at its gitlink
 * from objects the history already holds: the commit is read from the history's own store, and every other object
 * from the history's own store first and then from each of its submodules' repositories, under the git directory's
 * own modules and then the common directory's, where git keeps a submodule's objects, each store with the alternates
 * it names after it. Every object is held to its name as it is read, so whichever store answers, the bytes are the
 * ones the tree names.
 *
 * It refuses, throwing words that name the path or the bound, a tree that would reach out of destination (an absolute
 * path, a `..` part, a name holding a slash), a name twice, two names differing only in case on a disk that folds case,
 * `.git`, a gitlink whose commit the history doesn't hold, and a tree past any of the bounds, counted as it is copied so
 * a tree that names one subtree many times is refused at the bound rather than walked whole. A commit the history
 * doesn't hold, an object that doesn't read whole, or a part of a store or an alternate that can't be read, throws
 * too. A failure to write throws GitTreeCopyWriteFailed.
 * What was copied before a throw is left for the caller to remove.
 */
export function copyCommitTree(
    gitDirectory: string,
    commit: string,
    destination: string,
    options: TreeCopyOptionsInterface,
): void {
    const own = gitDirectoryStore(gitDirectory);
    if(!own.holds(commit)) {
        throw new Error(`the commit ${commit} isn't in the history`);
    }
    // The submodules' stores, found on the first object the history's own store doesn't hold.
    let submoduleStores: ObjectStore[] | undefined;
    let files = 0;
    let bytes = 0;
    // Every directory copied, in the order copied, made read-only once everything in it is.
    const directories: string[] = [];

    // The store that holds an object, the history's own first, or undefined when none does.
    const storeOf = function(name: string): ObjectStore | undefined {
        if(own.holds(name)) {
            return own;
        }
        submoduleStores ??= submoduleGitDirectories(gitDirectory).map((directory) => gitDirectoryStore(directory));
        return submoduleStores.find((candidate) => candidate.holds(name));
    };

    // Reads an object of kind from whichever store holds it.
    const read = function(name: string, kind: ObjectKindType): Uint8Array {
        const store = storeOf(name);
        if(store === undefined) {
            throw new Error(`the ${objectKindWords[kind]} ${name} isn't in the history`);
        }
        return readKind(store, name, kind);
    };

    // Reads a blob for the entry at path, adding what it takes to the bytes copied and refusing past the bound.
    const readCounted = function(blob: string, path: string): Uint8Array {
        const content = read(blob, 'Blob');
        bytes += content.length;
        if(bytes > options.bounds.bytes) {
            throw new Error(
                `the tree's files take more than ${String(options.bounds.bytes)} bytes, the bound a copy holds, at ${quoted(path)}`,
            );
        }
        return content;
    };

    // Counts one entry copied at path, refusing past the bounds on files and on a path's bytes.
    const countEntry = function(path: string): void {
        const pathBytes = utf8ByteLength(path);
        if(pathBytes > options.bounds.pathBytes) {
            throw new Error(
                `the path ${quoted(path)} takes ${String(pathBytes)} bytes, past the bound of ${String(options.bounds.pathBytes)} bytes a path may take`,
            );
        }
        files++;
        if(files > options.bounds.files) {
            throw new Error(
                `the tree holds more than ${String(options.bounds.files)} files, the bound a copy holds, at ${quoted(path)}`,
            );
        }
    };

    // Copies a tree's entries into directory, the tree at prefix, depth directories deep, each directory and submodule
    // in turn, refused past the depth bound.
    const copyTree = function(tree: string, directory: string, prefix: string, depth: number): void {
        const names = new Set<string>();
        // Each name by its folded form, on a disk that folds case, so a twin is named with the name it collides with.
        const foldedNames = new Map<string, string>();
        for(const entry of treeEntryBytes(tree, read(tree, 'Tree'))) {
            const name = bytesToUtf8(entry.name, { invalidBytes: 'Refuse', byteOrderMark: 'Keep' });
            if(name === undefined) {
                throw new Error(`a name under ${placeOf(prefix)} isn't UTF-8, so it can't be copied as a path`);
            }
            const path = pathUnder(prefix, name);
            checkCopiedName(name, path, prefix);
            if(names.has(name)) {
                throw new Error(`the tree holds the path ${quoted(path)} twice`);
            }
            names.add(name);
            if(options.foldsCase) {
                const folded = name.normalize('NFC').toLowerCase();
                const twin = foldedNames.get(folded);
                if(twin !== undefined) {
                    throw new Error(
                        `the paths ${quoted(pathUnder(prefix, twin))} and ${quoted(path)} differ only in case, and the disk the tree is copied on doesn't tell them apart`,
                    );
                }
                foldedNames.set(folded, name);
            }
            countEntry(path);
            const full = NodePath.join(directory, name);
            let subtree: string | undefined;
            switch(entry.mode) {
                case treeMode:
                    subtree = entry.object;
                    break;
                case GitlinkMode:
                    // A submodule's gitlink pins a commit the history must already hold; one it doesn't is refused,
                    // never fetched.
                    if(storeOf(entry.object) === undefined) {
                        throw new Error(
                            `the submodule ${quoted(path)} pins the commit ${entry.object}, which the history doesn't hold, and a copy never fetches it`,
                        );
                    }
                    subtree = treeOf(entry.object, read(entry.object, 'Commit'));
                    break;
                case linkMode:
                    writeCopiedLink(readCounted(entry.object, path), full, path);
                    break;
                case fileMode:
                case groupWritableFileMode:
                    writeCopiedFile(readCounted(entry.object, path), full, path, copiedFilePermissions);
                    break;
                case executableMode:
                    writeCopiedFile(readCounted(entry.object, path), full, path, copiedExecutablePermissions);
                    break;
                default:
                    throw new Error(`the path ${quoted(path)} has the mode ${entry.mode}, which git never writes`);
            }
            if(subtree !== undefined) {
                if(depth + 1 > options.bounds.depth) {
                    throw new Error(
                        `the directory ${quoted(path)} is ${String(depth + 1)} directories deep, past the bound of ${String(options.bounds.depth)} a copy holds`,
                    );
                }
                makeCopiedDirectory(full, path);
                directories.push(full);
                copyTree(subtree, full, path, depth + 1);
            }
        }
    };

    makeCopiedDirectory(destination, '');
    directories.push(destination);
    copyTree(treeOf(commit, readKind(own, commit, 'Commit')), destination, '', 0);
    // A directory made read-only can still have its mode changed, so the order is free; the deepest go first.
    for(const directory of directories.toReversed()) {
        try {
            NodeFileSystem.chmodSync(directory, copiedDirectoryPermissions);
        }
        catch(error) {
            rethrowIfBug(error);
            throw new GitTreeCopyWriteFailed(`a directory can't be made read-only: ${errorCauseWithoutPath(error)}`, {
                cause: error,
            });
        }
    }
}

// Gives directory, and each directory under it, its owner's write permission back, so a copied tree, read-only, can be
// removed. A link is never followed, so nothing outside the tree is touched; a path that isn't there changes nothing.
export function makeCopiedTreeWritable(directory: string): void {
    let information: NodeFileSystem.Stats;
    try {
        information = NodeFileSystem.lstatSync(directory);
    }
    catch(error) {
        if(isFileNotFoundError(error)) {
            return;
        }
        throw error;
    }
    if(!information.isDirectory()) {
        return;
    }
    NodeFileSystem.chmodSync(directory, 0o700);
    for(const name of NodeFileSystem.readdirSync(directory)) {
        makeCopiedTreeWritable(NodePath.join(directory, name));
    }
}
