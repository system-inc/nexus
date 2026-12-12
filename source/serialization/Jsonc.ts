// Dependencies - Nexus
import { Json } from '@nexus/source/serialization/Json';

/**
 * How an attempt to parse JSON with Comments (JSONC) text turned out.
 *
 * The same shape as {@link JsonDecodeOutcomeType}, because the caller's question is the same one:
 * text arrived from somewhere and either was the format or was not. A union rather than a struct, so
 * checking `outcome` narrows the rest.
 */
export type JsoncDecodeOutcomeType<ValueType = unknown> =
    { outcome: 'Decoded'; value: ValueType } | { outcome: 'Invalid'; message: string };

/*
 * JSON with Comments (JSONC)'s two additions to JSON, comments and trailing commas, each overwritten with spaces.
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
 * Parses JSON with comments and trailing commas. A string-aware pass removes the extra syntax
 * before Json.decode reads the result. This keeps the container bootstrap independent of the
 * TypeScript compiler. Tests compare results with the compiler's JSON with Comments (JSONC) parser.
 *
 * An invalid document returns an Invalid outcome whose message names the supplied context.
 * The caller decides whether to report the error, recover, or exit.
 *
 * @example
 * const decodeOutcome = Jsonc.decode(content, 'ProjectSecrets.jsonc');
 * if(decodeOutcome.outcome === 'Invalid') {
 *     Process.exitWithError(decodeOutcome.message);
 * }
 * return decodeOutcome.value;
 */
function decode<ValueType = unknown>(text: string, context: string): JsoncDecodeOutcomeType<ValueType> {
    const jsonText = overwriteJsoncSyntax(text);
    if(jsonText === undefined) {
        return { outcome: 'Invalid', message: `${context}: not valid JSONC (a block comment never closes)` };
    }
    // Nothing but comments and whitespace is an empty object, as the compiler's reader had it, so an
    // emptied-out config or secrets file reads as holding nothing rather than as broken.
    if(jsonText.trim() === '') {
        return { outcome: 'Decoded', value: {} as ValueType };
    }

    const decodeOutcome = Json.decode(jsonText, context);
    if(decodeOutcome.outcome === 'Invalid') {
        return { outcome: 'Invalid', message: decodeOutcome.message.replace('not valid JSON', 'not valid JSONC') };
    }
    return { outcome: 'Decoded', value: decodeOutcome.value as ValueType };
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
function encode(value: unknown): string {
    return `${Json.encode(value, undefined, 4)}\n`;
}

/**
 * JSON with Comments (JSONC), the format of `.jsonc` files: Jsonc.decode reads one, and Jsonc.encode writes one back
 * without its comments.
 *
 * @example
 * const decodeOutcome = Jsonc.decode(content, 'ProjectSecrets.jsonc');
 */
export const Jsonc = {
    decode,
    encode,
};
