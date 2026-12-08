// Finds a checkout's git directory and reads the commit its `HEAD` names from git's own files, so naming it needs no
// git on the machine.

// Dependencies - Nexus
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { isLowercaseHex, isRelativePath } from '@nexus/source/validation/StringForm';

// How many symbolic references readHead follows before it gives up, so a loop of them can't hold it.
const headReadsMost = 8;

// A file's text, or undefined when it can't be read as a file.
function readText(path: string): string | undefined {
    const read = File.readText(path);
    return read.outcome === 'Success' ? read.text : undefined;
}

// The directory holding the repository's shared references and objects: the git directory itself, or for a linked
// worktree, which keeps its own `HEAD` and shares the rest, the one its commondir names.
export function commonDirectoryOf(gitDirectory: string): string {
    const text = readText(Path.join(gitDirectory || '.', 'commondir'));
    if(text === undefined) {
        return gitDirectory;
    }
    const named = text.trim();
    if(named === '') return Path.join(gitDirectory || '.');
    return Path.isAbsolute(named) ? named : Path.join(gitDirectory || '.', named);
}

// The git directory of the checkout at root: its .git directory, or the directory a .git file names, as a linked
// worktree or a submodule has.
export function gitDirectoryOf(root: string): string | undefined {
    const dotGit = Path.join(root || '.', '.git');
    const information = File.status(dotGit);
    if(information.outcome === 'Failure') {
        return undefined;
    }
    if(information.type === 'Directory') {
        return dotGit;
    }
    const text = readText(dotGit);
    if(text === undefined) {
        return undefined;
    }
    const trimmed = text.trim();
    if(!trimmed.startsWith('gitdir: ')) {
        return undefined;
    }
    const named = trimmed.slice('gitdir: '.length);
    if(named === '') {
        return undefined;
    }
    return Path.isAbsolute(named) ? named : Path.join(root || '.', named);
}

// One reference as git keeps it: a loose file, in the worktree's own git directory or the shared one, and otherwise a
// line of the shared packed-refs.
function readReference(gitDirectory: string, commonDirectory: string, reference: string): string | undefined {
    for(const directory of [gitDirectory, commonDirectory]) {
        const text = readText(Path.join(directory || '.', ...reference.split('/')));
        if(text !== undefined) {
            return text.trim();
        }
    }
    const packed = readText(Path.join(commonDirectory || '.', 'packed-refs'));
    if(packed === undefined) {
        return undefined;
    }
    for(const line of packed.split(/\r?\n/u)) {
        const space = line.indexOf(' ');
        if(space >= 0 && line.slice(space + 1) === reference) {
            return line.slice(0, space);
        }
    }
    return undefined;
}

// The commit the checkout at root has checked out. Root is the checkout's root: a .git above it isn't looked for,
// since a directory the caller didn't hand over is no checkout it asked about. Undefined for anything it can't read
// whole, never a guess: no .git, a `HEAD` naming a branch with no commit yet, or a commit that isn't 40 lowercase hex
// digits, as a SHA-256 repository's are.
export function readHead(root: string): string | undefined {
    const gitDirectory = gitDirectoryOf(root);
    if(gitDirectory === undefined) {
        return undefined;
    }
    const commonDirectory = commonDirectoryOf(gitDirectory);
    const headText = readText(Path.join(gitDirectory || '.', 'HEAD'));
    if(headText === undefined) {
        return undefined;
    }
    let value = headText.trim();
    for(let read = 0; read < headReadsMost; read++) {
        if(!value.startsWith('ref: ')) {
            return isLowercaseHex(value, 40) ? value : undefined;
        }
        const reference = value.slice('ref: '.length);
        if(!reference.startsWith('refs/') || !isRelativePath(reference)) {
            return undefined;
        }
        const resolved = readReference(gitDirectory, commonDirectory, reference);
        if(resolved === undefined) {
            return undefined;
        }
        value = resolved;
    }
    return undefined;
}
