// Dependencies - Nexus
import { parseJson } from '@nexus/source/structured-text/json/Json';

/**
 * How an attempt to parse JSONC text turned out.
 *
 * The same shape as {@link JsonParseOutcomeType}, because the caller's question is the same one:
 * text arrived from somewhere and either was the format or was not. A union rather than a struct, so
 * checking `outcome` narrows the rest.
 */
export type JsoncParseOutcomeType<ValueType = unknown> =
    { outcome: 'Parsed'; value: ValueType } | { outcome: 'Invalid'; message: string };

/*
 * JSONC's two additions to JSON, comments and trailing commas, each overwritten with spaces.
 *
 * One pass that knows when it is inside a string, so a `//` or a `,` in a string is copied as is,
 * and an escaped quote does not end one. A comment becomes spaces with its line breaks kept, and a
 * trailing comma becomes one space, so every other character keeps its offset and a parse error
 * still points at the right place in the original text. Undefined when a block comment never closes.
 */
function overwriteJsoncSyntax(text: string): string | undefined {
    // UTF-16 units rather than code points, so an index here and `text.indexOf` agree past an emoji
    const characters = text.split('');
    let isInString = false;
    let pendingCommaIndex: number | undefined;

    for(let index = 0; index < characters.length; index += 1) {
        const character = characters[index];
        const nextCharacter = characters[index + 1];

        if(isInString) {
            if(character === '\\') {
                index += 1;
            }
            else if(character === '"') {
                isInString = false;
            }
            continue;
        }

        if(character === '/' && nextCharacter === '/') {
            while(index < characters.length && characters[index] !== '\n') {
                characters[index] = ' ';
                index += 1;
            }
            continue;
        }

        if(character === '/' && nextCharacter === '*') {
            const closeIndex = text.indexOf('*/', index + 2);
            if(closeIndex === -1) {
                return undefined;
            }
            for(; index < closeIndex + 2; index += 1) {
                if(characters[index] !== '\n' && characters[index] !== '\r') {
                    characters[index] = ' ';
                }
            }
            index -= 1;
            continue;
        }

        if(character === '"') {
            isInString = true;
            pendingCommaIndex = undefined;
        }
        else if(character === ',') {
            pendingCommaIndex = index;
        }
        else if(character === ']' || character === '}') {
            if(pendingCommaIndex !== undefined) {
                characters[pendingCommaIndex] = ' ';
            }
            pendingCommaIndex = undefined;
        }
        else if(character !== undefined && character.trim() !== '') {
            pendingCommaIndex = undefined;
        }
    }

    return characters.join('');
}

/**
 * Parses JSON-with-comments, returning an outcome rather than throwing or exiting.
 *
 * ## Why not the TypeScript compiler
 *
 * This read JSONC through `typescript`'s `parseConfigFileTextToJson` until a container bootstrap,
 * which ships no compiler, crashed at load because this module imported it (#pk0ryhh). JSONC adds
 * two things to JSON, comments and trailing commas, so a single string-aware pass removes them and
 * `parseJson` does the rest. The compiler is now the test's oracle instead: every `.jsonc` file the
 * repositories own, and the edge cases a hand-rolled stripper gets wrong (a `//` inside a string, an
 * escaped quote, a comment after the last element, nested trailing commas), parse to the same value
 * both ways.
 *
 * ## Why an outcome
 *
 * The version this replaces called `process.exit(1)` on a parse failure, which was right for its one
 * caller and wrong as a shared utility: a web app has no process to exit and a server answering a
 * request needs to say something rather than vanish. Exiting is a decision, so it belongs to the
 * caller that knows whether stopping is the correct next move.
 *
 * `context` names the thing being parsed and is folded into the message, because a bare parse error
 * says nothing about which of the files in play was the broken one.
 *
 * @example
 * const parseOutcome = parseJsonc(content, 'ProjectSecrets.jsonc');
 * if(parseOutcome.outcome === 'Invalid') {
 *     console.error(parseOutcome.message);
 *     process.exit(1);
 * }
 * return parseOutcome.value; // Narrowed, no null check
 */
export function parseJsonc<ValueType = unknown>(text: string, context: string): JsoncParseOutcomeType<ValueType> {
    const jsonText = overwriteJsoncSyntax(text);
    if(jsonText === undefined) {
        return { outcome: 'Invalid', message: `${context}: not valid JSONC (a block comment never closes)` };
    }
    // Nothing but comments and whitespace is an empty object, as the compiler's reader had it, so an
    // emptied-out config or secrets file reads as holding nothing rather than as broken.
    if(jsonText.trim() === '') {
        return { outcome: 'Parsed', value: {} as ValueType };
    }

    const parseOutcome = parseJson(jsonText, context);
    if(parseOutcome.outcome === 'Invalid') {
        return { outcome: 'Invalid', message: parseOutcome.message.replace('not valid JSON', 'not valid JSONC') };
    }
    return { outcome: 'Parsed', value: parseOutcome.value as ValueType };
}

/**
 * Serializes a value as JSON for writing back to a `.jsonc` file.
 *
 * Comments do not survive a round trip. `parseConfigFileTextToJson` returns data rather than a syntax
 * tree, so anything written through here loses every annotation the file carried. That is acceptable
 * for a caller overwriting a file wholesale from a payload that never had comments, and unacceptable
 * for anything meaning to edit one key in place. There is deliberately no edit-in-place helper: the
 * moment one exists, someone uses it and the annotations quietly vanish.
 */
export function stringifyJsonc(value: unknown): string {
    return JSON.stringify(value, undefined, 4) + '\n';
}
