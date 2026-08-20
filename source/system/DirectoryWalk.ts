// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

/*
 * Walking up the filesystem to find the directory that configures you.
 *
 * The pattern is everywhere a tool has to work from wherever it was invoked: a lint rule reading the
 * project's `tsconfig.json`, a test runner locating its configuration, a deploy step finding the
 * workspace root. Each one wrote its own loop, and the loops agreed on everything except the name of
 * the variable holding the current directory, which was `current`, `direction`, and `directory` in
 * three files that do the same thing.
 *
 * What varies between callers is the question asked at each level, so that is the parameter. What
 * does not vary is the walk itself, including the part that is easy to get wrong: `dirname` of the
 * filesystem root returns the root, so a loop that does not compare against its own previous value
 * never terminates.
 */

/**
 * The nearest ancestor of `startDirectory` (including itself) that satisfies `predicate`.
 *
 * Returns null when the walk reaches the filesystem root without a match.
 *
 * @example
 * findNearestAncestorDirectory(process.cwd(), function (directory) {
 *     return NodeFileSystem.existsSync(NodePath.join(directory, 'tsconfig.json'));
 * });
 */
export function findNearestAncestorDirectory(
    startDirectory: string,
    predicate: (directory: string) => boolean,
): string | null {
    let currentDirectory = NodePath.resolve(startDirectory);
    while(true) {
        if(predicate(currentDirectory)) return currentDirectory;
        const parentDirectory = NodePath.dirname(currentDirectory);
        // At the filesystem root, `dirname` answers with the root itself rather than climbing.
        if(parentDirectory === currentDirectory) return null;
        currentDirectory = parentDirectory;
    }
}

/**
 * The nearest ancestor holding a file named `fileName`, as a full path to that file.
 *
 * The common case of `findNearestAncestorDirectory`, and the one worth naming: most callers want the
 * file rather than the directory that holds it.
 *
 * @example
 * findNearestAncestorFile(process.cwd(), 'package.json') // '/Users/me/project/package.json'
 */
export function findNearestAncestorFile(startDirectory: string, fileName: string): string | null {
    const directory = findNearestAncestorDirectory(startDirectory, function(candidateDirectory) {
        return NodeFileSystem.existsSync(NodePath.join(candidateDirectory, fileName));
    });
    return directory === null ? null : NodePath.join(directory, fileName);
}

/**
 * The nearest ancestor holding any of `fileNames`, as a full path to the file that matched.
 *
 * Within a single directory the array order is the precedence order, so a caller listing its own
 * convention first gets that answer even when a directory holds several of the names.
 *
 * @example
 * findNearestAncestorFileOfAny(startDirectory, ['TestConfiguration.ts', 'jest.config.ts'])
 */
export function findNearestAncestorFileOfAny(startDirectory: string, fileNames: readonly string[]): string | null {
    let matchedFile: string | null = null;

    findNearestAncestorDirectory(startDirectory, function(candidateDirectory) {
        for(const fileName of fileNames) {
            const candidateFile = NodePath.join(candidateDirectory, fileName);
            if(NodeFileSystem.existsSync(candidateFile)) {
                // Held rather than returned, because the walk answers with a directory.
                matchedFile = candidateFile;
                return true;
            }
        }
        return false;
    });

    return matchedFile;
}

/**
 * The first ancestor `select` accepts, or the first it merely noticed when none is accepted.
 *
 * For a search with a preference rather than a single target. `select` answers `'Accept'` to stop
 * the walk, `'Remember'` to keep climbing while holding this directory as a fallback, or `'Skip'`.
 * The first remembered directory wins if nothing is ever accepted, so the fallback is the nearest
 * rather than the furthest.
 *
 * The workspace root is the motivating case: the wanted directory is the first whose `package.json`
 * declares a `base` block, but a package.json without one is still better than nothing, and a caller
 * that stopped at the first file it found would return the wrong root inside a monorepo.
 *
 * @example
 * findPreferredAncestorDirectory(startDirectory, function (directory) {
 *     if(!hasPackageJson(directory)) return 'Skip';
 *     return declaresBase(directory) ? 'Accept' : 'Remember';
 * });
 */
export type AncestorSelectionType = 'Accept' | 'Remember' | 'Skip';

export function findPreferredAncestorDirectory(
    startDirectory: string,
    select: (directory: string) => AncestorSelectionType,
): string | null {
    let currentDirectory = NodePath.resolve(startDirectory);
    let rememberedDirectory: string | null = null;

    while(true) {
        const selection = select(currentDirectory);
        if(selection === 'Accept') return currentDirectory;
        if(selection === 'Remember' && rememberedDirectory === null) {
            rememberedDirectory = currentDirectory;
        }

        const parentDirectory = NodePath.dirname(currentDirectory);
        if(parentDirectory === currentDirectory) return rememberedDirectory;
        currentDirectory = parentDirectory;
    }
}
