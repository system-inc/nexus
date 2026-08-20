// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

/*
 * Reading a `package.json` off disk, once, instead of in twenty places.
 *
 * `JSON.parse(readFileSync(...))` wrapped in a try/catch appears throughout the command line tools,
 * and every copy makes the same three decisions again: what to do when the file is missing, what to
 * do when it does not parse, and whether to trust the shape. The copies do not agree. Some swallow
 * the failure and continue, some let it throw, and one names the parsed value `pj`.
 *
 * The outcome shape is `parseJsonc`'s, deliberately. A caller's question is the same either way:
 * text arrived from somewhere and either was the format or was not. Reporting rather than throwing
 * is what lets a walk keep climbing past a broken file, which is what three of the callers here
 * already wanted and expressed with an empty catch block.
 */

/**
 * How an attempt to read a `package.json` turned out.
 *
 * `Missing` is separate from `Invalid` because the two mean different things to a caller walking up
 * a tree: a directory without a `package.json` is ordinary and worth continuing past, while one
 * holding a `package.json` that does not parse is a broken project worth mentioning.
 */
export type PackageJsonReadOutcomeType<ValueType = unknown> =
    { outcome: 'Read'; value: ValueType } | { outcome: 'Missing' } | { outcome: 'Invalid'; message: string };

/**
 * Reads and parses a `package.json`, reporting the outcome rather than throwing.
 *
 * The type parameter names the slice the caller cares about. Nothing validates that the file
 * actually holds that shape, the same way `JSON.parse` does not: the assertion is the caller saying
 * which fields it intends to read, and every field worth reading is optional in practice.
 *
 * @example
 * const outcome = readPackageJson<{ base?: { workersFolder?: string } }>(path);
 * if(outcome.outcome !== 'Read') return undefined;
 * return outcome.value.base?.workersFolder;
 */
export function readPackageJson<ValueType = unknown>(packageJsonFile: string): PackageJsonReadOutcomeType<ValueType> {
    let fileText: string;
    try {
        fileText = NodeFileSystem.readFileSync(packageJsonFile, 'utf8');
    }
    catch {
        return { outcome: 'Missing' };
    }

    try {
        return { outcome: 'Read', value: JSON.parse(fileText) as ValueType };
    }
    catch(error) {
        return {
            outcome: 'Invalid',
            message: `${packageJsonFile}: not valid JSON (${(error as Error).message})`,
        };
    }
}
