// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Local Components
import { parseJson } from './Json';

/**
 * How an attempt to read and parse a JSON file turned out.
 *
 * An absent file and a corrupt one are different facts, so a caller can seed a default for the first
 * while reporting the second. `message` carries what the member cannot: the filesystem error, or the
 * offending token and position.
 */
export type JsonFileReadOutcomeType<ValueType = unknown> =
    | { outcome: 'Parsed'; value: ValueType }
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
 * @example
 * const outcome = readJsonFile(path, 'report write --blocks-file');
 * if(outcome.outcome === 'Unreadable') return seedEmptyBlocks();
 * if(outcome.outcome === 'Invalid') exitWithError(outcome.message);
 * return outcome.value; // Narrowed, no null check
 */
export function readJsonFile<ValueType = unknown>(path: string, context: string): JsonFileReadOutcomeType<ValueType> {
    let text: string;
    try {
        text = NodeFileSystem.readFileSync(path, 'utf8');
    }
    catch(error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
            outcome: 'Unreadable',
            message: `${context}: cannot read file ${path} (${message})`,
        };
    }

    // Widen the parse outcome into the read outcome, which names one more way this can go
    const parseOutcome = parseJson<ValueType>(text, `${context}: ${path}`);
    if(parseOutcome.outcome === 'Invalid') {
        return { outcome: 'Invalid', message: parseOutcome.message };
    }
    return { outcome: 'Parsed', value: parseOutcome.value };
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

/**
 * Writes a value to disk as pretty-printed JSON, creating the parent directory if it is missing.
 *
 * The directory creation is here rather than at each call site because forgetting it is the single
 * most common way this fails, and every caller wanted it. `context` names what is being written and
 * is folded into the message.
 *
 * @example
 * const outcome = writeJsonFile(path, blocks, 'report write');
 * if(outcome.outcome === 'Unwritable') exitWithError(outcome.message);
 */
export function writeJsonFile(path: string, value: unknown, context: string): JsonFileWriteOutcomeType {
    try {
        const directory = NodePath.dirname(path);
        if(!NodeFileSystem.existsSync(directory)) {
            NodeFileSystem.mkdirSync(directory, { recursive: true });
        }
        NodeFileSystem.writeFileSync(path, JSON.stringify(value, null, 4) + '\n', 'utf8');
        return { outcome: 'Written' };
    }
    catch(error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
            outcome: 'Unwritable',
            message: `${context}: cannot write file ${path} (${message})`,
        };
    }
}
