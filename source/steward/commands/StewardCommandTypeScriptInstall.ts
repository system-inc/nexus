// Derives a TypeScript project's install from its own pins (contract/Commands.md, explain, The install): the npm packages its
// pnpm-lock.yaml locks and the commits its submodules are pinned at, never a hand-written list. A project hands
// deriveTypeScriptInstall to its declaration, and explain calls it as it runs. The submodules are read from the commit
// explained, in git's own objects, never from a .gitmodules on disk, which a runner's copied tree may hold apart from it.

// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { File } from '@nexus/source/file-system/File';
import { fileSystemFailureCause } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import { VariableBase, VariableCandidate, VariableHistory } from '@nexus/source/steward/commands/StewardCommandInputs';
import type { InstallSourceInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import type { InstallInterface, InstallModuleInterface } from '@nexus/source/steward/report/StewardReportObjects';
import {
    InstallModulesBound,
    InstallPathsBound,
    isInstallPath,
    TextBound,
} from '@nexus/source/steward/report/StewardReportShape';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { codePointCount, compareCodePoints } from '@nexus/source/text/String';
import type { TreeEntryInterface } from '@nexus/source/version-control/GitObjects';
import { GitlinkMode, readBlob, readPathEntry } from '@nexus/source/version-control/GitObjects';

// The lockfile pnpm writes, at the project's root.
export const PnpmLockPath = 'pnpm-lock.yaml';

// Where git keeps a checkout's submodules, at the project's root.
export const GitModulesPath = '.gitmodules';

// A key directly under a top-level mapping: two spaces, the key bare or in single quotes, then a colon that ends the
// line or is followed by a space. Group 1 is a quoted key's text, group 2 a bare key's.
const pnpmPackageKeyPattern = /^ {2}(?:'((?:[^']|'')+)'|([^\s'"#][^\s:]*)):(?: .*)?$/u;

// A `path = <value>` line of .gitmodules, among a submodule section's settings.
const gitModulesPathPattern = /^\s*path\s*=\s*(.*?)\s*$/u;

// Reads a file at the project's root, or undefined when it isn't there. Any other failure throws, naming the file and
// not the machine's path to it.
function readRootFile(root: string, path: string): string | undefined {
    const read = File.readText(Path.join(root, path));
    if(read.outcome === 'Success') {
        return read.text;
    }
    if(read.code === 'ENOENT') {
        return undefined;
    }
    throw new Error(`${path} can't be read: ${fileSystemFailureCause(read)}`);
}

// Holds a module's name or version to the text a report holds: never empty, and at most TextBound code points, since a
// install's text is written as given and never cut.
function checkModuleText(locked: InstallModuleInterface, field: 'name' | 'version'): void {
    const value = locked[field];
    if(value === '' || codePointCount(value) > TextBound) {
        throw new Error(
            `the ${locked.system} module ${encodeJson(locked.name.slice(0, 80))} has a ${field} that is empty or past ${String(TextBound)} characters`,
        );
    }
}

// Every package a pnpm lockfile locks, as `<name>@<version>` keys directly under each document's top-level `packages:`
// mapping. The file may hold several YAML documents. A name may itself start with `@`, so the version follows the last
// `@`. A key under `packages:` that doesn't read as a name and a version is refused, naming it, since an install that passed
// over it would leave a box without it.
export function pnpmPackages(text: string): InstallModuleInterface[] {
    const modules: InstallModuleInterface[] = [];
    let inPackages = false;
    for(const [index, rawLine] of text.split('\n').entries()) {
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
        if(line.trim() === '' || line.trimStart().startsWith('#')) {
            continue;
        }
        if(!line.startsWith(' ')) {
            // A line at the margin opens a top-level key or a new document, and only `packages:` holds packages.
            inPackages = /^packages:\s*$/u.test(line);
            continue;
        }
        if(!inPackages || line.startsWith('   ')) {
            continue;
        }
        const match = pnpmPackageKeyPattern.exec(line);
        const quoted = match?.[1];
        const key = quoted !== undefined ? quoted.replaceAll("''", "'") : match?.[2];
        const at = key === undefined ? -1 : key.lastIndexOf('@');
        if(key === undefined || at <= 0 || at === key.length - 1) {
            throw new Error(
                `${PnpmLockPath} line ${String(index + 1)} is a key under packages: that isn't <name>@<version>`,
            );
        }
        const locked: InstallModuleInterface = { system: 'Npm', name: key.slice(0, at), version: key.slice(at + 1) };
        checkModuleText(locked, 'name');
        checkModuleText(locked, 'version');
        modules.push(locked);
    }
    return modules;
}

// Every submodule path a .gitmodules names, in its own order. A value in double quotes, as git config may write one,
// is read without them.
export function gitModulePaths(text: string): string[] {
    const paths: string[] = [];
    for(const line of text.split('\n')) {
        const match = gitModulesPathPattern.exec(line.endsWith('\r') ? line.slice(0, -1) : line);
        const value = match?.[1];
        if(value === undefined) {
            continue;
        }
        paths.push(value.length >= 2 && value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value);
    }
    return paths;
}

// Where the pins are read from: the commit explained and the git directory holding it. Either missing is refused, naming
// what the run needs, since an install read from anywhere else may name other commits than the one explained.
interface PinSourceInterface {
    readonly commit: string;
    readonly gitDirectory: string;
}

function pinSource(source: InstallSourceInterface): PinSourceInterface {
    if(source.gitDirectory === undefined) {
        throw new Error(
            `the pins are read from the commit explained, in ${VariableHistory}'s repository or the checkout's own git directory, and there is neither: hand ${VariableHistory}`,
        );
    }
    if(source.commit === undefined) {
        throw new Error(
            `the run names no commit to read its pins from: ${VariableCandidate} and ${VariableBase} are unset, and the checkout's HEAD can't be read`,
        );
    }
    return { commit: source.commit, gitDirectory: source.gitDirectory };
}

// The text of the .gitmodules the commit's tree holds, or undefined when it holds none. One that is no file, can't be
// read whole or isn't UTF-8 is refused, naming why.
function readGitModules(pins: PinSourceInterface): string | undefined {
    let entry: TreeEntryInterface | undefined;
    let bytes: Uint8Array;
    try {
        entry = readPathEntry(pins.gitDirectory, pins.commit, GitModulesPath);
        if(entry === undefined) {
            return undefined;
        }
        if(entry.mode !== '100644' && entry.mode !== '100755' && entry.mode !== '100664') {
            throw new Error(`it is no file but an entry of mode ${entry.mode}`);
        }
        bytes = readBlob(pins.gitDirectory, entry.object);
    }
    catch(error) {
        rethrowIfBug(error);
        throw new Error(`the commit ${pins.commit}'s ${GitModulesPath} can't be read: ${errorMessage(error)}`, {
            cause: error,
        });
    }
    const text = bytesToUtf8(bytes, { invalidBytes: 'Refuse' });
    if(text === undefined) {
        throw new Error(`the commit ${pins.commit}'s ${GitModulesPath} isn't UTF-8`);
    }
    return text;
}

// Each submodule paired with the commit the explained commit's tree pins at its path, a gitlink, read from git's own
// files. A path outside the install's grammar, a pin that can't be read, and a path its tree pins no submodule at are
// each refused, naming why.
function gitModules(paths: readonly string[], source: PinSourceInterface): InstallModuleInterface[] {
    const modules: InstallModuleInterface[] = [];
    for(const path of paths) {
        if(!isInstallPath(path)) {
            throw new Error(
                `${GitModulesPath} names the submodule ${encodeJson(path.slice(0, 160))}, a path outside the grammar a runner copies a path by`,
            );
        }
        let entry: TreeEntryInterface | undefined;
        try {
            entry = readPathEntry(source.gitDirectory, source.commit, path);
        }
        catch(error) {
            rethrowIfBug(error);
            throw new Error(`the submodule ${path}'s pin can't be read: ${errorMessage(error)}`, { cause: error });
        }
        if(entry?.mode !== GitlinkMode) {
            throw new Error(
                `${GitModulesPath} names the submodule ${path}, and the commit ${source.commit} pins none there`,
            );
        }
        modules.push({ system: 'Git', name: path, version: entry.object });
    }
    return modules;
}

function compareModules(first: InstallModuleInterface, second: InstallModuleInterface): number {
    return (
        compareCodePoints(first.system, second.system) ||
        compareCodePoints(first.name, second.name) ||
        compareCodePoints(first.version, second.version)
    );
}

/*
 * Derives the install of a TypeScript project: every package the root's pnpm-lock.yaml locks, and every submodule the
 * explained commit's .gitmodules names with the commit that commit's tree pins it at, both read from source's git
 * directory, which must name both. Its paths are the files it read that exist.
 * Both lists are sorted by code points with none repeated, as Report.md's Install says, and an install past its bounds is
 * refused, naming why, since an install is held to its bounds where it is made.
 */
export function deriveTypeScriptInstall(source: InstallSourceInterface): InstallInterface {
    const paths: string[] = [];
    const modules: InstallModuleInterface[] = [];
    const pins = pinSource(source);
    const lockText = readRootFile(source.root, PnpmLockPath);
    if(lockText !== undefined) {
        paths.push(PnpmLockPath);
        modules.push(...pnpmPackages(lockText));
    }
    const gitModulesText = readGitModules(pins);
    if(gitModulesText !== undefined) {
        paths.push(GitModulesPath);
        modules.push(...gitModules(gitModulePaths(gitModulesText), pins));
    }
    const sortedPaths = [...new Set(paths)].sort(compareCodePoints);
    const sortedModules = modules
        .sort(compareModules)
        .filter((held, index, all) => index === 0 || compareModules(all[index - 1] ?? held, held) !== 0);
    if(sortedPaths.length > InstallPathsBound) {
        throw new Error(
            `the install names ${String(sortedPaths.length)} paths, past the ${String(InstallPathsBound)} it may`,
        );
    }
    if(sortedModules.length > InstallModulesBound) {
        throw new Error(
            `the install holds ${String(sortedModules.length)} modules, past the ${String(InstallModulesBound)} it may`,
        );
    }
    return { paths: sortedPaths, modules: sortedModules };
}
