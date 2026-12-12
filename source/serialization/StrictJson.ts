// JSON held strictly, for text that must mean exactly one thing: a type checking a value's shape, a parser that
// refuses what JSON.parse lets slip, a string writer, and a compactor.

// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';

// A JSON value type for strict validation (no index signature inheritance).
export type StrictJsonValueType =
    | string
    | number
    | boolean
    | null
    | StrictJsonValueType[]
    | readonly StrictJsonValueType[]
    | { [key: string]: StrictJsonValueType | undefined };

/**
 * Helper type that checks if all properties of T are JSON-serializable.
 * Used as a constraint for StrictJsonInterface.
 */
type JsonCompatibleType<T> = {
    [K in keyof T]: T[K] extends StrictJsonValueType | undefined ? T[K] : never;
};

/**
 * Validates that all properties of T are JSON-serializable.
 * Errors at the type definition if any property is not JSON-compatible.
 *
 * Unlike `extends JsonObject`, this does not add an index signature,
 * so only your explicitly defined keys are allowed.
 *
 * @example
 * ```typescript
 * // Valid - all values are JSON-compatible:
 * export type UserData = StrictJsonInterface<{
 *     name: string;
 *     age: number;
 *     tags: string[];
 * }>;
 *
 * // Error at type definition - Date is not JSON-serializable:
 * export type BadData = StrictJsonInterface<{
 *     name: string;
 *     created: Date; // Error: Type '{ ... }' does not satisfy the constraint...
 * }>;
 * ```
 */
export type StrictJsonInterface<T extends JsonCompatibleType<T>> = T;

export interface JsonNullNodeInterface {
    readonly kind: 'Null';
    start: number;
    end: number;
}

export interface JsonBooleanNodeInterface {
    readonly kind: 'Boolean';
    readonly value: boolean;
    start: number;
    end: number;
}

// A number keeps its literal text, so 3 and 3.0 stay apart.
export interface JsonNumberNodeInterface {
    readonly kind: 'Number';
    readonly literal: string;
    start: number;
    end: number;
}

export interface JsonStringNodeInterface {
    readonly kind: 'String';
    readonly value: string;
    start: number;
    end: number;
}

// A number's value as a 64-bit float: infinite when the literal is past what one holds.
function numberValue(node: JsonNumberNodeInterface): number {
    return Number(node.literal);
}

// Whether a number's value is held finite by a 64-bit float.
function isFiniteNumber(node: JsonNumberNodeInterface): boolean {
    return Number.isFinite(numberValue(node));
}

// Whether a number is written with no fraction and no exponent, as a count is.
function isIntegerLiteral(node: JsonNumberNodeInterface): boolean {
    return !/[.eE]/u.test(node.literal);
}

// JSON.parse lets a duplicate key win silently, keeps nothing of a number's literal, and answers a value no type
// describes. This parser refuses a duplicate key, invalid UTF-8 and a lone surrogate, keeps an object's keys in the
// order the text holds them, and keeps a number's literal, so 3 and 3.0 differ. It answers a tree of typed nodes.

// One parsed JSON value. start and end are its span in the parsed text, so a caller can keep a value as received.
export type JsonNodeType =
    | JsonNullNodeInterface
    | JsonBooleanNodeInterface
    | JsonNumberNodeInterface
    | JsonStringNodeInterface
    | JsonArrayNodeInterface
    | JsonObjectNodeInterface;

export interface JsonArrayNodeInterface {
    readonly kind: 'Array';
    readonly items: JsonNodeType[];
    start: number;
    end: number;
}

export interface JsonMemberNodeInterface {
    readonly key: string;
    readonly value: JsonNodeType;
}

export interface JsonObjectNodeInterface {
    readonly kind: 'Object';
    // In the order the text holds them.
    readonly members: JsonMemberNodeInterface[];
    // Finds a member by key, and while parsing catches a duplicate key.
    readonly memberIndexes: Map<string, number>;
    start: number;
    end: number;
}

// The member under key, or undefined when the object has none.
function memberOf(object: JsonObjectNodeInterface, key: string): JsonNodeType | undefined {
    const index = object.memberIndexes.get(key);
    if(index === undefined) {
        return undefined;
    }
    return object.members[index]?.value;
}

// A container still open while parsing, with the key its next value goes under.
interface OpenContainerInterface {
    readonly node: JsonArrayNodeInterface | JsonObjectNodeInterface;
    pendingKey: string;
}

class StrictJsonParser {
    readonly text: string;
    position: number;

    constructor(text: string) {
        this.text = text;
        this.position = 0;
    }

    skipSpace(): void {
        while(this.position < this.text.length) {
            const character = this.text.charCodeAt(this.position);
            // Space, tab, line feed and carriage return are JSON's whitespace, and nothing else is.
            if(character !== 0x20 && character !== 0x09 && character !== 0x0a && character !== 0x0d) {
                return;
            }
            this.position++;
        }
    }

    // Reads one value with an explicit stack of open containers rather than recursion, since text from outside has
    // no bound on its nesting but its length.
    parse(): JsonNodeType | undefined {
        const stack: OpenContainerInterface[] = [];
        for(;;) {
            this.skipSpace();
            if(this.position >= this.text.length) {
                return undefined;
            }
            const start = this.position;
            const character = this.text[this.position];
            let completed: JsonNodeType;
            if(character === '{') {
                this.position++;
                const container: JsonObjectNodeInterface = {
                    kind: 'Object',
                    members: [],
                    memberIndexes: new Map(),
                    start,
                    end: 0,
                };
                this.skipSpace();
                if(this.peek('}')) {
                    this.position++;
                    container.end = this.position;
                    completed = container;
                }
                else {
                    const key = this.readKey(container);
                    if(key === undefined) {
                        return undefined;
                    }
                    stack.push({ node: container, pendingKey: key });
                    continue;
                }
            }
            else if(character === '[') {
                this.position++;
                const container: JsonArrayNodeInterface = { kind: 'Array', items: [], start, end: 0 };
                this.skipSpace();
                if(this.peek(']')) {
                    this.position++;
                    container.end = this.position;
                    completed = container;
                }
                else {
                    stack.push({ node: container, pendingKey: '' });
                    continue;
                }
            }
            else if(character === '"') {
                const value = this.readString();
                if(value === undefined) {
                    return undefined;
                }
                completed = { kind: 'String', value, start, end: this.position };
            }
            else if(character === '-' || (character !== undefined && character >= '0' && character <= '9')) {
                if(!this.readNumber()) {
                    return undefined;
                }
                completed = {
                    kind: 'Number',
                    literal: this.text.slice(start, this.position),
                    start,
                    end: this.position,
                };
            }
            else if(character === 't') {
                if(!this.readLiteral('true')) {
                    return undefined;
                }
                completed = { kind: 'Boolean', value: true, start, end: this.position };
            }
            else if(character === 'f') {
                if(!this.readLiteral('false')) {
                    return undefined;
                }
                completed = { kind: 'Boolean', value: false, start, end: this.position };
            }
            else if(character === 'n') {
                if(!this.readLiteral('null')) {
                    return undefined;
                }
                completed = { kind: 'Null', start, end: this.position };
            }
            else {
                return undefined;
            }

            // Attach the completed value to its container, and close every container that ends here.
            for(;;) {
                const parent = stack[stack.length - 1];
                if(parent === undefined) {
                    return completed;
                }
                if(parent.node.kind === 'Object') {
                    parent.node.memberIndexes.set(parent.pendingKey, parent.node.members.length);
                    parent.node.members.push({ key: parent.pendingKey, value: completed });
                }
                else {
                    parent.node.items.push(completed);
                }
                this.skipSpace();
                if(this.position >= this.text.length) {
                    return undefined;
                }
                if(this.peek(',')) {
                    this.position++;
                    if(parent.node.kind === 'Object') {
                        const key = this.readKey(parent.node);
                        if(key === undefined) {
                            return undefined;
                        }
                        parent.pendingKey = key;
                    }
                    break;
                }
                const closing = parent.node.kind === 'Object' ? '}' : ']';
                if(!this.peek(closing)) {
                    return undefined;
                }
                this.position++;
                parent.node.end = this.position;
                stack.pop();
                completed = parent.node;
            }
        }
    }

    // Reads an object's key and its colon, answering the key, or undefined for one the object already holds or text
    // that isn't a key and a colon.
    readKey(object: JsonObjectNodeInterface): string | undefined {
        this.skipSpace();
        if(!this.peek('"')) {
            return undefined;
        }
        const key = this.readString();
        if(key === undefined || object.memberIndexes.has(key)) {
            return undefined;
        }
        this.skipSpace();
        if(!this.peek(':')) {
            return undefined;
        }
        this.position++;
        return key;
    }

    readLiteral(literal: string): boolean {
        if(!this.text.startsWith(literal, this.position)) {
            return false;
        }
        this.position += literal.length;
        return true;
    }

    // Reads JSON's number grammar: -?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?
    readNumber(): boolean {
        if(this.peek('-')) {
            this.position++;
        }
        if(this.peek('0')) {
            this.position++;
        }
        else if(!this.readDigits()) {
            return false;
        }
        if(this.peek('.')) {
            this.position++;
            if(!this.readDigits()) {
                return false;
            }
        }
        if(this.peek('e') || this.peek('E')) {
            this.position++;
            if(this.peek('+') || this.peek('-')) {
                this.position++;
            }
            if(!this.readDigits()) {
                return false;
            }
        }
        return true;
    }

    readDigits(): boolean {
        const start = this.position;
        while(this.position < this.text.length) {
            const character = this.text.charCodeAt(this.position);
            if(character < 0x30 || character > 0x39) {
                break;
            }
            this.position++;
        }
        return this.position > start;
    }

    peek(character: string): boolean {
        return this.text[this.position] === character;
    }

    // Reads a string from its opening quote, decoding escapes and refusing a raw control character or a surrogate
    // that isn't half of a pair.
    readString(): string | undefined {
        this.position++;
        let decoded = '';
        let runStart = this.position;
        while(this.position < this.text.length) {
            const character = this.text.charCodeAt(this.position);
            if(character === 0x22) {
                decoded += this.text.slice(runStart, this.position);
                this.position++;
                return decoded;
            }
            if(character < 0x20) {
                return undefined;
            }
            if(character >= 0xd800 && character <= 0xdfff) {
                // Raw text holds a surrogate only as half of a pair, the high half first.
                const low = this.text.charCodeAt(this.position + 1);
                if(character > 0xdbff || !(low >= 0xdc00 && low <= 0xdfff)) {
                    return undefined;
                }
                this.position += 2;
                continue;
            }
            if(character !== 0x5c) {
                this.position++;
                continue;
            }
            decoded += this.text.slice(runStart, this.position);
            this.position++;
            const escape = this.text[this.position];
            switch(escape) {
                case '"':
                    decoded += '"';
                    break;
                case '\\':
                    decoded += '\\';
                    break;
                case '/':
                    decoded += '/';
                    break;
                case 'b':
                    decoded += '\b';
                    break;
                case 'f':
                    decoded += '\f';
                    break;
                case 'n':
                    decoded += '\n';
                    break;
                case 'r':
                    decoded += '\r';
                    break;
                case 't':
                    decoded += '\t';
                    break;
                case 'u': {
                    const unit = this.readHexadecimalUnit();
                    if(unit === undefined) {
                        return undefined;
                    }
                    if(unit >= 0xd800 && unit <= 0xdbff) {
                        // A high surrogate stands only as the first half of a pair.
                        if(this.text[this.position + 1] !== '\\' || this.text[this.position + 2] !== 'u') {
                            return undefined;
                        }
                        this.position += 2;
                        const low = this.readHexadecimalUnit();
                        if(low === undefined || low < 0xdc00 || low > 0xdfff) {
                            return undefined;
                        }
                        decoded += String.fromCharCode(unit, low);
                    }
                    else if(unit >= 0xdc00 && unit <= 0xdfff) {
                        return undefined;
                    }
                    else {
                        decoded += String.fromCharCode(unit);
                    }
                    break;
                }
                case undefined:
                default:
                    return undefined;
            }
            this.position++;
            runStart = this.position;
        }
        return undefined;
    }

    // Reads the four hex digits after `\u`, leaving the position on the last of them.
    readHexadecimalUnit(): number | undefined {
        const digits = this.text.slice(this.position + 1, this.position + 5);
        if(!/^[0-9A-Fa-f]{4}$/u.test(digits)) {
            return undefined;
        }
        this.position += 4;
        return Number.parseInt(digits, 16);
    }
}

// Parses text as exactly one JSON value of any kind, strictly: no lone surrogate, no duplicate key, nothing but
// whitespace around it. Answers undefined for anything else.
function decode(text: string): JsonNodeType | undefined {
    const parser = new StrictJsonParser(text);
    const root = parser.parse();
    if(root === undefined) {
        return undefined;
    }
    parser.skipSpace();
    if(parser.position !== text.length) {
        return undefined;
    }
    return root;
}

// Parses bytes as exactly one JSON value, strictly: valid UTF-8 with a byte order mark kept as a character, then as
// decode reads text. Answers undefined for anything else, with the text it decoded beside the value.
function decodeBytes(bytes: Uint8Array): { readonly node: JsonNodeType; readonly text: string } | undefined {
    const text = bytesToUtf8(bytes, { invalidBytes: 'Refuse', byteOrderMark: 'Keep' });
    if(text === undefined) {
        return undefined;
    }
    const node = decode(text);
    if(node === undefined) {
        return undefined;
    }
    return { node, text };
}

// Parses bytes as exactly one JSON object, strictly, as decodeBytes does, answering undefined for any other value.
function decodeObjectBytes(
    bytes: Uint8Array,
): { readonly object: JsonObjectNodeInterface; readonly text: string } | undefined {
    const parsed = decodeBytes(bytes);
    if(parsed === undefined || parsed.node.kind !== 'Object') {
        return undefined;
    }
    return { object: parsed.node, text: parsed.text };
}

// A JSON string. Characters past ASCII are written as themselves, and the control characters JSON forbids raw are
// escaped, so the text never holds a newline that would split a line. A lone surrogate, which no UTF-8 holds, is
// replaced first.
function encodeString(value: string): string {
    let written = '"';
    for(const character of value.toWellFormed()) {
        const code = character.charCodeAt(0);
        if(character === '"') {
            written += '\\"';
        }
        else if(character === '\\') {
            written += '\\\\';
        }
        else if(character === '\n') {
            written += '\\n';
        }
        else if(character === '\r') {
            written += '\\r';
        }
        else if(character === '\t') {
            written += '\\t';
        }
        else if(code < 0x20) {
            written += `\\u${code.toString(16).padStart(4, '0')}`;
        }
        else {
            written += character;
        }
    }
    return `${written}"`;
}

// JSON text with the whitespace between its tokens taken out, so a value sits on one line, or undefined when the
// text isn't exactly one JSON value as decode reads it.
function compact(text: string): string | undefined {
    if(decode(text) === undefined) {
        return undefined;
    }
    let compacted = '';
    let inString = false;
    let escaped = false;
    for(const character of text) {
        if(inString) {
            compacted += character;
            if(escaped) {
                escaped = false;
            }
            else if(character === '\\') {
                escaped = true;
            }
            else if(character === '"') {
                inString = false;
            }
            continue;
        }
        if(character === ' ' || character === '\t' || character === '\n' || character === '\r') {
            continue;
        }
        if(character === '"') {
            inString = true;
        }
        compacted += character;
    }
    return compacted;
}

/**
 * JSON held strictly: StrictJson.decode and its byte forms answer a tree of typed nodes, StrictJson.memberOf,
 * numberValue, isFiniteNumber and isIntegerLiteral read those nodes, and StrictJson.encodeString and StrictJson.compact
 * write text that means exactly one thing.
 *
 * @example
 * const parsed = StrictJson.decodeObjectBytes(bytes);
 * const kind = parsed === undefined ? undefined : StrictJson.memberOf(parsed.object, 'kind');
 */
export const StrictJson = {
    decode,
    decodeBytes,
    decodeObjectBytes,
    encodeString,
    compact,
    memberOf,
    numberValue,
    isFiniteNumber,
    isIntegerLiteral,
};
