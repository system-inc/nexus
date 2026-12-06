// Derives a TypeScript project's lay from its own pins (contract/Commands.md, explain, The lay): the npm packages its
// pnpm-lock.yaml locks and the commits its submodules are pinned at, never a hand-written list. A project hands
// deriveTypeScriptLay to its declaration, and explain calls it as it runs.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { errorCauseWithoutPath, isFileNotFoundError } from '@nexus/source/errors/ErrorNumberException';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import type { LaySourceInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import type { LayInterface, LayModuleInterface } from '@nexus/source/steward/report/StewardReportObjects';
import { isLayPath, LayModulesBound, LayPathsBound, TextBound } from '@nexus/source/steward/report/StewardReportShape';
import { codePointCount, compareCodePoints } from '@nexus/source/text/String';
import type { TreeEntryInterface } from '@nexus/source/version-control/GitObjects';
import { GitlinkMode, readPathEntry } from '@nexus/source/version-control/GitObjects';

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
    try {
        return NodeFileSystem.readFileSync(NodePath.join(root, path), 'utf8');
    }
    catch(error) {
        if(isFileNotFoundError(error)) {
            return undefined;
        }
        throw new Error(`${path} can't be read: ${errorCauseWithoutPath(error)}`, { cause: error });
    }
}

// Holds a module's name or version to the text a report holds: never empty, and at most TextBound code points, since a
// lay's text is written as given and never cut.
function checkModuleText(locked: LayModuleInterface, field: 'name' | 'version'): void {
    const value = locked[field];
    if(value === '' || codePointCount(value) > TextBound) {
        throw new Error(
            `the ${locked.system} module ${JSON.stringify(locked.name.slice(0, 80))} has a ${field} that is empty or past ${String(TextBound)} characters`,
        );
    }
}

// Every package a pnpm lockfile locks, as `<name>@<version>` keys directly under each document's top-level `packages:`
// mapping. The file may hold several YAML documents. A name may itself start with `@`, so the version follows the last
// `@`. A key under `packages:` that doesn't read as a name and a version is refused, naming it, since a lay that passed
// over it would leave a box without it.
export function pnpmPackages(text: string): LayModuleInterface[] {
    const modules: LayModuleInterface[] = [];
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
        const locked: LayModuleInterface = { system: 'Npm', name: key.slice(0, at), version: key.slice(at + 1) };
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

// Each submodule paired with the commit the judged commit's tree pins at its path, a gitlink, read from git's own
// files. A path outside the lay's grammar, a commit that can't be read, and a path its tree pins no submodule at are
// each refused, naming why.
function gitModules(paths: readonly string[], source: LaySourceInterface): LayModuleInterface[] {
    const modules: LayModuleInterface[] = [];
    for(const path of paths) {
        if(!isLayPath(path)) {
            throw new Error(
                `${GitModulesPath} names the submodule ${JSON.stringify(path.slice(0, 160))}, a path outside the grammar a runner lays a path by`,
            );
        }
        if(source.commit === undefined || source.gitDirectory === undefined) {
            throw new Error(
                `${GitModulesPath} names submodules, and the judged commit can't be read, so the commits they're pinned at can't be`,
            );
        }
        let entry: TreeEntryInterface | undefined;
        try {
            entry = readPathEntry(source.gitDirectory, source.commit, path);
        }
        catch(error) {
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

function compareModules(first: LayModuleInterface, second: LayModuleInterface): number {
    return (
        compareCodePoints(first.system, second.system) ||
        compareCodePoints(first.name, second.name) ||
        compareCodePoints(first.version, second.version)
    );
}

// Derives the lay of a TypeScript project from its root: every package pnpm-lock.yaml locks, and every submodule
// .gitmodules names with the commit the judged commit's tree pins it at. Its paths are the files it read that exist.
// Both lists are sorted by code points with none repeated, as Report.md's Lay says, and a lay past its bounds is
// refused, naming why, since a lay is held to its bounds where it is made.
export function deriveTypeScriptLay(source: LaySourceInterface): LayInterface {
    const paths: string[] = [];
    const modules: LayModuleInterface[] = [];
    const lockText = readRootFile(source.root, PnpmLockPath);
    if(lockText !== undefined) {
        paths.push(PnpmLockPath);
        modules.push(...pnpmPackages(lockText));
    }
    const gitModulesText = readRootFile(source.root, GitModulesPath);
    if(gitModulesText !== undefined) {
        paths.push(GitModulesPath);
        modules.push(...gitModules(gitModulePaths(gitModulesText), source));
    }
    const sortedPaths = [...new Set(paths)].sort(compareCodePoints);
    const sortedModules = modules
        .sort(compareModules)
        .filter((laid, index, all) => index === 0 || compareModules(all[index - 1] ?? laid, laid) !== 0);
    if(sortedPaths.length > LayPathsBound) {
        throw new Error(`the lay names ${String(sortedPaths.length)} paths, past the ${String(LayPathsBound)} it may`);
    }
    if(sortedModules.length > LayModulesBound) {
        throw new Error(
            `the lay holds ${String(sortedModules.length)} modules, past the ${String(LayModulesBound)} it may`,
        );
    }
    return { paths: sortedPaths, modules: sortedModules };
}
