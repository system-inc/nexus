// Dependencies - Nexus
import { File } from '@nexus/source/file-system/File';
import { decodeJson } from '@nexus/source/structured-text/json/Json';
import type { CheckableType } from '@nexus/source/validation/Guard';

/*
 * Reading a `package.json` off disk, once, instead of in twenty places.
 *
 * `JSON.parse` over `readFileSync(...)` wrapped in a try/catch appears throughout the command line tools,
 * and every copy makes the same three decisions again: what to do when the file is missing, what to
 * do when it does not parse, and whether to trust the shape. The copies do not agree. Some swallow
 * the failure and continue, some let it throw, and one names the parsed value `pj`.
 *
 * The outcome shape is `decodeJsonc`'s, deliberately. A caller's question is the same either way:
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
 * Pass `isValue`, a schema for the slice the caller reads, and the value comes back checked and typed
 * as that slice; a file that parses but does not match is `Invalid`, with a message saying so. Every
 * field worth reading is optional in practice, so the schema is usually `.partial()`.
 * Without one the value is `unknown`, for the caller to narrow.
 *
 * @example
 * const outcome = readPackageJson(path, Schema.object({
 *     base: Schema.object({ workersFolder: Schema.string() }).partial(),
 * }).partial());
 * if(outcome.outcome !== 'Read') return undefined;
 * return outcome.value.base?.workersFolder;
 */
export function readPackageJson(packageJsonFile: string): PackageJsonReadOutcomeType;
export function readPackageJson<ValueType>(
    packageJsonFile: string,
    isValue: CheckableType<ValueType>,
): PackageJsonReadOutcomeType<ValueType>;
export function readPackageJson<ValueType>(
    packageJsonFile: string,
    isValue?: CheckableType<ValueType>,
): PackageJsonReadOutcomeType<ValueType> | PackageJsonReadOutcomeType {
    // Any file that can't be read counts as missing, so a walk climbs past it as past a directory without one.
    const fileText = File.readText(packageJsonFile);
    if(fileText.outcome === 'Failure') {
        return { outcome: 'Missing' };
    }

    // The overloads keep a call without a guard at `unknown`, so the value is only ever typed by a check
    const decodeOutcome =
        isValue === undefined
            ? decodeJson(fileText.text, packageJsonFile)
            : decodeJson(fileText.text, packageJsonFile, isValue);
    if(decodeOutcome.outcome === 'Invalid') {
        return { outcome: 'Invalid', message: decodeOutcome.message };
    }
    return { outcome: 'Read', value: decodeOutcome.value };
}
