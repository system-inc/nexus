// Lays git's own object files by hand, loose objects and packs with their version 2 indexes, so a test reads a
// history with no git on the machine and no child process. Names are hashed here rather than by the reader under
// test, so a reader that hashes wrong can't agree with itself.

// Dependencies - Node
import * as NodeCrypto from 'node:crypto';
import * as NodePath from 'node:path';
import * as NodeZlib from 'node:zlib';

// Dependencies - Nexus
import { bytesToHex, concatenateBytes, hexToBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';

// The tree and commits the tests' histories hold. A commit names its tree and parents only by name, so the tree is
// never written: reading a commit's first parent reads nothing else.
export const ExampleTree = '7e'.repeat(20);
export const ExampleBaseA = 'a1'.repeat(20);
export const ExampleBaseB = 'b2'.repeat(20);

// What an object holds, as git's own types say it.
export type ObjectKindType = 'Commit' | 'Tree' | 'Blob' | 'Tag';

// Each kind as a loose object's header spells it, which is also what its name is hashed over.
const objectKindWords: Readonly<Record<ObjectKindType, string>> = {
    Commit: 'commit',
    Tree: 'tree',
    Blob: 'blob',
    Tag: 'tag',
};

// Each whole kind's type number in a pack.
const packedTypeNumbers: Readonly<Record<ObjectKindType, number>> = { Commit: 1, Tree: 2, Blob: 3, Tag: 4 };

// The type numbers of a pack entry that is a delta, of a base at an earlier offset or of a base named anywhere.
const packedOffsetDelta = 6;
const packedReferenceDelta = 7;

// A commit's content as git writes it, naming tree, for a test that reads what the commit's tree holds.
export function commitTextOfTree(tree: string, message: string, ...parents: string[]): Uint8Array {
    let text = `tree ${tree}\n`;
    for(const parent of parents) {
        text += `parent ${parent}\n`;
    }
    text += 'author Example <example@example.com> 1764763200 +0000\n';
    text += 'committer Example <example@example.com> 1764763200 +0000\n\n';
    text += `${message}\n`;
    return utf8ToBytes(text);
}

// A commit's content as git writes it, naming ExampleTree: its tree, its parents in order, its author and committer,
// and its message.
export function commitText(message: string, ...parents: string[]): Uint8Array {
    return commitTextOfTree(ExampleTree, message, ...parents);
}

// One entry a test lays in a tree: its mode as git writes it, such as 100644 for a file, 40000 for a tree and 160000
// for a submodule's gitlink, its name, and the object it names.
export interface TreeEntryFixtureInterface {
    readonly mode: string;
    readonly name: string;
    readonly object: string;
}

// A tree's content as git writes it: each entry's mode, a space, its name, a zero byte and the object's twenty bytes,
// the entries in the order given, which a test gives in git's order.
export function treeText(entries: readonly TreeEntryFixtureInterface[]): Uint8Array {
    return concatenateBytes(
        entries.flatMap((entry) => [utf8ToBytes(`${entry.mode} ${entry.name}\0`), hexToBytes(entry.object)]),
    );
}

// The name git gives an object: the sha1 of its kind, its size and its content.
export function objectName(kind: ObjectKindType, content: Uint8Array): string {
    return NodeCrypto.createHash('sha1')
        .update(`${objectKindWords[kind]} ${String(content.length)}\0`)
        .update(content)
        .digest('hex');
}

// A loose object's header: its kind and size, then a zero byte.
export function looseHeader(kind: ObjectKindType, size: number): Uint8Array {
    return utf8ToBytes(`${objectKindWords[kind]} ${String(size)}\0`);
}

// Text as zlib writes it, as git keeps a loose object and each pack entry.
export function deflated(text: Uint8Array): Uint8Array {
    return new Uint8Array(NodeZlib.deflateSync(text));
}

// Lays a loose file under name holding header then content deflated, whatever name the content has.
export function writeLooseAs(gitDirectory: string, name: string, header: Uint8Array, content: Uint8Array): void {
    const path = NodePath.join(gitDirectory, 'objects', name.slice(0, 2), name.slice(2));
    requireSuccessOutcome(File.write(path, deflated(concatenateBytes([header, content])), { createDirectories: true }));
}

// Lays a loose object of kind and content in a git directory's store, and answers its name.
export function writeLoose(gitDirectory: string, kind: ObjectKindType, content: Uint8Array): string {
    const name = objectName(kind, content);
    writeLooseAs(gitDirectory, name, looseHeader(kind, content.length), content);
    return name;
}

// One entry a test lays in a pack: a whole object, or a delta of a base at an earlier entry of the same pack or of a
// base named anywhere. Name is the object the entry stands for, in the index, and the content a delta builds.
export type PackEntryType =
    | { readonly type: 'Whole'; readonly name: string; readonly kind: ObjectKindType; readonly content: Uint8Array }
    // offsetBase is the index of the base's entry; distance, when set, is laid in place of the true distance back.
    | {
          readonly type: 'OffsetDelta';
          readonly name: string;
          readonly delta: Uint8Array;
          readonly offsetBase: number;
          readonly distance?: number;
      }
    | {
          readonly type: 'ReferenceDelta';
          readonly name: string;
          readonly delta: Uint8Array;
          readonly referenceBase: string;
      };

// A whole object's entry, named by its kind and content.
export function wholeEntry(kind: ObjectKindType, content: Uint8Array): PackEntryType {
    return { type: 'Whole', name: objectName(kind, content), kind, content };
}

// A pack entry's type and size: four bits of size in the first byte, seven in each after.
function entryHeader(typeNumber: number, size: number): Uint8Array {
    const header = [(typeNumber << 4) | (size & 0x0f)];
    let rest = Math.floor(size / 16);
    while(rest > 0) {
        header[header.length - 1] = (header[header.length - 1] ?? 0) | 0x80;
        header.push(rest & 0x7f);
        rest = Math.floor(rest / 128);
    }
    return new Uint8Array(header);
}

// An offset delta's distance back to its base, as git writes it: most significant first, each byte before the last
// holding one less, so no distance has two spellings.
function offsetDistance(distance: number): Uint8Array {
    const encoded = [distance & 0x7f];
    for(let rest = Math.floor(distance / 128); rest > 0; rest = Math.floor(rest / 128)) {
        rest--;
        encoded.unshift(0x80 | (rest & 0x7f));
    }
    return new Uint8Array(encoded);
}

// A size as a delta's header writes it, seven bits a byte, least significant first.
export function deltaSize(size: number): Uint8Array {
    const encoded: number[] = [];
    let rest = size;
    for(;;) {
        const next = rest & 0x7f;
        rest = Math.floor(rest / 128);
        if(rest === 0) {
            encoded.push(next);
            return new Uint8Array(encoded);
        }
        encoded.push(next | 0x80);
    }
}

// A delta building target from base: a copy of the base's first copied bytes, then the rest of target inserted.
export function deltaOf(base: Uint8Array, target: Uint8Array, copied: number): Uint8Array {
    // A copy from offset zero names no offset byte, and its size in one byte.
    const pieces = [deltaSize(base.length), deltaSize(target.length), new Uint8Array([0x80 | 0x10, copied])];
    for(let start = copied; start < target.length; start += 0x7f) {
        const inserted = target.subarray(start, Math.min(target.length, start + 0x7f));
        pieces.push(new Uint8Array([inserted.length]), inserted);
    }
    return concatenateBytes(pieces);
}

// A number as four bytes, most significant first.
function uint32(value: number): Uint8Array {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0, value);
    return bytes;
}

// A number as eight bytes, most significant first.
function uint64(value: number): Uint8Array {
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setBigUint64(0, BigInt(value));
    return bytes;
}

function sha1(bytes: Uint8Array): Uint8Array {
    return hexToBytes(NodeCrypto.createHash('sha1').update(bytes).digest('hex'));
}

// Orders names as their bytes do, which for lowercase hex is their text's order.
function compareNames(first: string, second: string): number {
    return first < second ? -1 : first > second ? 1 : 0;
}

// The bytes of a pack's entries: each entry's header, a delta's base, and its content or delta deflated, answering
// each entry's offset beside the whole.
function packEntries(entries: readonly PackEntryType[]): { readonly bytes: Uint8Array; readonly offsets: number[] } {
    const pieces: Uint8Array[] = [utf8ToBytes('PACK'), uint32(2), uint32(entries.length)];
    const offsets: number[] = [];
    let length = 12;
    for(const entry of entries) {
        offsets.push(length);
        let laid: Uint8Array[];
        switch(entry.type) {
            case 'Whole':
                laid = [entryHeader(packedTypeNumbers[entry.kind], entry.content.length), deflated(entry.content)];
                break;
            case 'ReferenceDelta':
                laid = [
                    entryHeader(packedReferenceDelta, entry.delta.length),
                    hexToBytes(entry.referenceBase),
                    deflated(entry.delta),
                ];
                break;
            case 'OffsetDelta': {
                const distance = entry.distance ?? length - (offsets[entry.offsetBase] ?? 0);
                laid = [
                    entryHeader(packedOffsetDelta, entry.delta.length),
                    offsetDistance(distance),
                    deflated(entry.delta),
                ];
                break;
            }
        }
        for(const piece of laid) {
            pieces.push(piece);
            length += piece.length;
        }
    }
    return { bytes: concatenateBytes(pieces), offsets };
}

// Lays a pack of entries and its version 2 index in a git directory's store, answering the index's path.
// largeOffsets puts every offset in the index's table of large offsets, as git does for one past two gigabytes, so
// that path is read too.
export function writePack(gitDirectory: string, entries: readonly PackEntryType[], largeOffsets: boolean): string {
    const laid = packEntries(entries);
    const packHash = sha1(laid.bytes);
    const pack = concatenateBytes([laid.bytes, packHash]);

    const order = entries
        .map((_, index) => index)
        .sort((first, second) => compareNames(entries[first]?.name ?? '', entries[second]?.name ?? ''));
    const names = order.map((position) => hexToBytes(entries[position]?.name ?? ''));
    const pieces: Uint8Array[] = [new Uint8Array([0xff, 0x74, 0x4f, 0x63]), uint32(2)];
    for(let byteValue = 0; byteValue < 256; byteValue++) {
        pieces.push(uint32(names.filter((name) => (name[0] ?? 0) <= byteValue).length));
    }
    pieces.push(...names);
    // The checksums of each entry's bytes are read by no reader here, and git checks them only when it copies.
    pieces.push(...order.map(() => uint32(0)));
    const large: Uint8Array[] = [];
    order.forEach(function(position, place) {
        const offset = laid.offsets[position] ?? 0;
        if(largeOffsets) {
            pieces.push(uint32(0x80000000 + place));
            large.push(uint64(offset));
            return;
        }
        pieces.push(uint32(offset));
    });
    pieces.push(...large, packHash);
    const withoutHash = concatenateBytes(pieces);
    const index = concatenateBytes([withoutHash, sha1(withoutHash)]);

    const directory = NodePath.join(gitDirectory, 'objects', 'pack');
    requireSuccessOutcome(Directory.create(directory));
    const stem = NodePath.join(directory, `pack-${bytesToHex(packHash)}`);
    requireSuccessOutcome(File.write(`${stem}.pack`, pack));
    requireSuccessOutcome(File.write(`${stem}.idx`, index));
    return `${stem}.idx`;
}

// A checkout at root whose `.git` holds `HEAD` at head, when head is given, and an objects directory a test lays
// commits in, answering the git directory.
export function layCheckout(root: string, head?: string): string {
    const gitDirectory = NodePath.join(root, '.git');
    requireSuccessOutcome(Directory.create(NodePath.join(gitDirectory, 'objects')));
    if(head !== undefined) {
        requireSuccessOutcome(File.write(NodePath.join(gitDirectory, 'HEAD'), `${head}\n`));
    }
    return gitDirectory;
}
