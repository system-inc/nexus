// Dependencies - Nexus
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { decodeJson, encodeJson } from '@nexus/source/structured-text/json/Json';
import type { CheckableType } from '@nexus/source/validation/Guard';

/**
 * How an attempt to read and parse a JSON file turned out.
 *
 * An absent file and a corrupt one are different facts, so a caller can seed a default for the first
 * while reporting the second. `message` carries what the member cannot: why the file system refused, or the
 * offending token and position.
 */
export type JsonFileReadOutcomeType<ValueType = unknown> =
    | { outcome: 'Decoded'; value: ValueType }
    // Missing, a directory, or permission denied.
    | { outcome: 'Unreadable'; message: string }
    // Read, but not valid JSON.
    | { outcome: 'Invalid'; message: string };

/**
 * Reads a file and parses it as JSON, returning an outcome rather than throwing or exiting.
 *
 * `context` names the caller's intent so the message points at the right thing rather than at a bare
 * path.
 *
 * Pass `isValue` (a schema, or a guard from `validation/Guard`) and the parsed value is checked against it, as
 * `decodeJson` does: a file that parses but is not that shape is `Invalid`, and the value comes back
 * typed as what it was checked to be. Without one the value is `unknown`; there is no type argument to
 * state a shape unchecked.
 *
 * @example
 * const outcome = readJsonFile(path, 'report write --blocks-file', ReportBlocksSchema);
 * if(outcome.outcome === 'Unreadable') return seedEmptyBlocks();
 * if(outcome.outcome === 'Invalid') exitWithError(outcome.message);
 * return outcome.value; // Checked against ReportBlocksSchema, no null check
 */
export function readJsonFile(path: string, context: string): JsonFileReadOutcomeType;
export function readJsonFile<ValueType>(
    path: string,
    context: string,
    isValue: CheckableType<ValueType>,
): JsonFileReadOutcomeType<ValueType>;
export function readJsonFile<ValueType>(
    path: string,
    context: string,
    isValue?: CheckableType<ValueType>,
): JsonFileReadOutcomeType<ValueType> | JsonFileReadOutcomeType {
    const read = File.readText(path);
    if(read.outcome === 'Failure') {
        return { outcome: 'Unreadable', message: `${context}: ${read.message}` };
    }

    // Widen the parse outcome into the read outcome, which names one more way this can go. The overloads keep a
    // call without a check at `unknown`, so the value is only ever typed by one
    const decodeOutcome =
        isValue === undefined
            ? decodeJson(read.text, `${context}: ${path}`)
            : decodeJson(read.text, `${context}: ${path}`, isValue);
    if(decodeOutcome.outcome === 'Invalid') {
        return { outcome: 'Invalid', message: decodeOutcome.message };
    }
    return { outcome: 'Decoded', value: decodeOutcome.value };
}

/**
 * How an attempt to write a JSON file turned out.
 *
 * Serializing and writing are one step from the caller's view, so they share `Unwritable`: either way
 * nothing landed on disk and the message says which. `Written` carries no payload at all, since there
 * is nothing to hand back.
 */
export type JsonFileWriteOutcomeType =
    | { outcome: 'Written' }
    // A value that will not serialize, a bad path, permissions, or a full disk.
    | { outcome: 'Unwritable'; message: string };

// Options for a JSON write. Only carries the things a caller cannot express any other way.
export interface JsonFileWriteOptionsInterface {
    /**
     * Permission bits for the file, as an octal literal such as `0o600`.
     *
     * Pass this for anything a reader other than its owner should not see. Without it the file
     * takes the process default, which is world-readable on a normal umask.
     */
    mode?: number;
}

/**
 * Writes a value to disk as pretty-printed JSON, creating the parent directory if it is missing.
 *
 * The directory creation is here rather than at each call site because forgetting it is the single
 * most common way this fails, and every caller wanted it. `context` names what is being written and
 * is folded into the message.
 *
 * `mode` exists because without it this function could not be used at all by anything writing a
 * restricted file, so a caller holding a token or a cursor had to keep hand-rolling the write and
 * lost the directory creation and the outcome with it. The permissions are the reason those callers
 * exist, so the utility has to carry them rather than quietly widen them.
 *
 * @example
 * const outcome = writeJsonFile(path, blocks, 'report write');
 * if(outcome.outcome === 'Unwritable') exitWithError(outcome.message);
 *
 * @example
 * writeJsonFile(pendingLinkPath, state, 'plaid pending links', { mode: 0o600 });
 */
export function writeJsonFile(
    path: string,
    value: unknown,
    context: string,
    options?: JsonFileWriteOptionsInterface,
): JsonFileWriteOutcomeType {
    let text: string;
    try {
        text = `${encodeJson(value, null, 4)}\n`;
    }
    catch(error) {
        // encodeJson says a value that won't serialize, as one that holds itself or a BigInt, with a TypeError, and
        // its call is all the try holds.
        if(error instanceof TypeError) {
            return { outcome: 'Unwritable', message: `${context}: cannot write file ${path} (${error.message})` };
        }
        throw error;
    }
    const directory = Directory.create(Path.directory(path || '.'));
    if(directory.outcome === 'Failure') {
        return { outcome: 'Unwritable', message: `${context}: ${directory.message}` };
    }
    const written = File.write(path, text, options?.mode === undefined ? {} : { permissions: options.mode });
    if(written.outcome === 'Failure') {
        return { outcome: 'Unwritable', message: `${context}: ${written.message}` };
    }

    /*
     * Both halves of the mode handling are needed and neither is redundant.
     *
     * A write applies `mode` only when it creates the file, so rewriting one that
     * already exists keeps whatever permissions it had. A file created loose once would stay
     * loose forever while every caller believed it was restricted, which is the worst shape a
     * permission bug takes: silent, and invisible to the code asking for it. Hence the chmod.
     *
     * The mode passed above still matters, so do not delete it as duplicated work. It sets the
     * bits at creation, and without it a brand-new file is world-readable for the moment
     * between the write and the chmod, which is the exact window a token file cannot afford.
     */
    if(options?.mode !== undefined) {
        const restricted = File.setPermissions(path, options.mode);
        if(restricted.outcome === 'Failure') {
            return { outcome: 'Unwritable', message: `${context}: ${restricted.message}` };
        }
    }

    return { outcome: 'Written' };
}
