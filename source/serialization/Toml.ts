/*
 * TOML, version 1.0.0 (https://toml.io/en/v1.0.0), decoded into plain values. Encoding is not here.
 *
 * The whole of the format is read: tables, inline tables, arrays of tables, dotted keys, the four string forms with
 * their escapes, integers in decimal, hexadecimal, octal and binary with underscores between digits, floats with
 * `inf` and `nan`, booleans, and the four date-time kinds. A document that breaks the specification, including one
 * that defines a key or a table twice, answers a failure naming the line and column where reading stopped, because
 * the text comes from a file a person wrote and the person is the one who fixes it.
 *
 * What each TOML value decodes to:
 *   - a string, a boolean or a float: the JavaScript primitive, with `inf` as Infinity and `nan` as NaN
 *   - an integer: a number when it fits in one exactly, and a bigint past 2^53, so no integer is rounded; one past
 *     the 64 bits TOML allows is refused
 *   - an offset date-time: a Date, the instant it names. The offset it was written in is not kept, and digits past
 *     the millisecond are cut, as the specification allows
 *   - a local date-time, local date or local time: a TomlLocalDateTime holding its kind and its text, because none
 *     of them names an instant, and a Date would invent a time zone for it
 *   - an array: an array; a table or an inline table: a plain object
 *
 * Pure string work that loads nothing built into Node, so it runs the same in Node, a browser and a Cloudflare Worker.
 */

// Dependencies - Nexus
import { TomlLocalDateTime } from '@nexus/source/serialization/TomlLocalDateTime';

// A value a TOML document holds.
export type TomlValueType =
    string | number | bigint | boolean | Date | TomlLocalDateTime | TomlValueType[] | TomlTableInterface;

// A table, inline or not, and the document itself, which is the root table.
export interface TomlTableInterface {
    [key: string]: TomlValueType;
}

/**
 * How decoding a TOML document turned out: the root table, or where and why the text is not TOML. line and column
 * count from 1, the column in characters, and the message leads with both, so it reads whole on its own.
 */
export type TomlDecodeOutcomeType =
    | { readonly outcome: 'Success'; readonly value: TomlTableInterface }
    | {
          readonly outcome: 'Failure';
          readonly failure: 'InvalidToml';
          readonly message: string;
          readonly line: number;
          readonly column: number;
      };

/*
 * How a table came to be, which decides what may still add to it:
 *   - Implicit: made as the prefix of a header, as [a] is by [a.b]. A header may still define it, once.
 *   - Header: defined by its own [header] or as one [[element]]. Nothing may define it again.
 *   - DottedKeys: made by a dotted key, as a.b = 1 makes a. More dotted keys in the same section may add to it, and a
 *     header may define a table under it, but no header may define it.
 *   - Inline: an inline table or a table inside one. Whole as written, so nothing may add to it.
 */
type TableOriginType = 'Implicit' | 'Header' | 'DottedKeys' | 'Inline';

// How deep arrays and inline tables may nest. Reading recurses, and text from outside has no other bound on its depth.
const maximumNestingDepth = 256;

// The largest and smallest integers TOML holds: signed 64-bit.
const maximumInteger = 2n ** 63n - 1n;
const minimumInteger = -(2n ** 63n);

/*
 * Integers and floats as the specification's grammar has them. A decimal integer has no leading zero, a prefixed one
 * has no sign, and an underscore stands only between two digits. A float's exponent may lead with zeros.
 */
const decimalIntegerPattern = /^[+-]?(?:0|[1-9](?:_?\d)*)$/u;
const hexadecimalIntegerPattern = /^0x[\dA-Fa-f](?:_?[\dA-Fa-f])*$/u;
const octalIntegerPattern = /^0o[0-7](?:_?[0-7])*$/u;
const binaryIntegerPattern = /^0b[01](?:_?[01])*$/u;
const floatPattern = /^[+-]?(?:0|[1-9](?:_?\d)*)(?:\.\d(?:_?\d)*)?(?:[eE][+-]?\d(?:_?\d)*)?$/u;
const specialFloatPattern = /^[+-]?(?:inf|nan)$/u;

// The date-time kinds. Seconds are required in TOML 1.0, and the fraction may have any number of digits.
const offsetDateTimePattern =
    /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(\.\d+)?(?:([Zz])|([+-])(\d{2}):(\d{2}))$/u;
const localDateTimePattern = /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(\.\d+)?$/u;
const localDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/u;
const localTimePattern = /^(\d{2}):(\d{2}):(\d{2})(\.\d+)?$/u;

// The characters a bare key is made of.
const bareKeyCharacterPattern = /^[\w-]$/u;

// The characters an unquoted value (a number, a boolean, a date-time) is made of.
const unquotedValueCharacterPattern = /^[\w+\-.:]$/u;

// What a basic string's escapes stand for, other than the two that spell a code point.
const escapedCharacters: Readonly<Record<string, string>> = {
    b: '\b',
    t: '\t',
    n: '\n',
    f: '\f',
    r: '\r',
    '"': '"',
    '\\': '\\',
};

// Whether a character is one TOML forbids in a comment or a string: a control character other than tab.
function isForbiddenControlCharacter(character: string): boolean {
    const code = character.charCodeAt(0);
    return (code <= 0x1f && code !== 0x09) || code === 0x7f;
}

// Whether a year is a leap year in the Gregorian calendar, which gives February a 29th.
function isLeapYear(year: number): boolean {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

// The number of days a month has, month counting from 1.
function daysInMonth(year: number, month: number): number {
    if(month === 2) {
        return isLeapYear(year) ? 29 : 28;
    }
    return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

// Whether a calendar date exists.
function isValidDate(year: number, month: number, day: number): boolean {
    return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

// Whether a clock reading exists. A second of 60 is the leap second `RFC 3339` allows.
function isValidTime(hour: number, minute: number, second: number): boolean {
    return hour <= 23 && minute <= 59 && second <= 60;
}

// The milliseconds a fraction of a second spells, its digits past the third cut rather than rounded.
function fractionMilliseconds(fraction: string | undefined): number {
    if(fraction === undefined) {
        return 0;
    }
    return Number(fraction.slice(1, 4).padEnd(3, '0'));
}

// Sets a key on a table as an own property, so a key such as __proto__ is a key like any other.
function defineEntry(table: TomlTableInterface, key: string, value: TomlValueType): void {
    Object.defineProperty(table, key, { value, enumerable: true, writable: true, configurable: true });
}

// A key as a person would write it back, for a message: bare when it can be, quoted when not.
function keyText(keyParts: readonly string[]): string {
    return keyParts
        .map(function(part) {
            return /^[\w-]+$/u.test(part) ? part : JSON.stringify(part);
        })
        .join('.');
}

// Reads one document, from the start of the text to its end, holding where it is and how each table came to be.
class TomlReader {
    readonly text: string;
    position: number;
    readonly root: TomlTableInterface;
    // The table a key and value line adds to: the root, then whatever the last header opened.
    currentTable: TomlTableInterface;
    // Keyed by every table the reader makes, so being a key here is what tells a table from a date or a string.
    readonly tableOrigins: WeakMap<object, TableOriginType>;
    // The arrays [[header]] made, the only ones a later [[header]] may add to.
    readonly arraysOfTables: WeakSet<TomlValueType[]>;
    // Where and why reading stopped, set just before fail throws, so Toml.decode tells the text's fault from a bug.
    failure: { readonly position: number; readonly message: string } | undefined;

    constructor(text: string) {
        this.text = text;
        this.tableOrigins = new WeakMap();
        this.arraysOfTables = new WeakSet();
        this.root = this.createTable('Header');
        this.currentTable = this.root;
        // A byte-order mark is an encoder's, not the document's.
        this.position = text.charCodeAt(0) === 0xfeff ? 1 : 0;
        this.failure = undefined;
    }

    // Stops reading: the throw unwinds however deep the reader is, and Toml.decode answers the failure it recorded.
    fail(message: string, position = this.position): never {
        this.failure = { position, message };
        throw new SyntaxError(message);
    }

    createTable(origin: TableOriginType): TomlTableInterface {
        const table: TomlTableInterface = {};
        this.tableOrigins.set(table, origin);
        return table;
    }

    isTable(value: TomlValueType | undefined): value is TomlTableInterface {
        return typeof value === 'object' && !Array.isArray(value) && this.tableOrigins.has(value);
    }

    // The table a value is, or undefined when it is not one.
    asTable(value: TomlValueType | undefined): TomlTableInterface | undefined {
        return this.isTable(value) ? value : undefined;
    }

    peek(offset = 0): string {
        return this.text.charAt(this.position + offset);
    }

    isAtEnd(): boolean {
        return this.position >= this.text.length;
    }

    // Skips spaces and tabs, the only whitespace TOML has within a line.
    skipWhitespace(): void {
        while(this.peek() === ' ' || this.peek() === '\t') {
            this.position++;
        }
    }

    // Whether a line break starts here: a line feed, or a carriage return and a line feed.
    isAtNewline(): boolean {
        return this.peek() === '\n' || (this.peek() === '\r' && this.peek(1) === '\n');
    }

    readNewline(): void {
        if(this.peek() === '\r') {
            this.position++;
        }
        this.position++;
    }

    // Skips a comment, from its # to the end of the line, refusing the control characters TOML forbids in one.
    skipComment(): void {
        if(this.peek() !== '#') {
            return;
        }
        while(!this.isAtEnd() && !this.isAtNewline()) {
            if(isForbiddenControlCharacter(this.peek())) {
                this.fail('a comment holds a control character, which TOML does not allow in one');
            }
            this.position++;
        }
    }

    // The end of a line: whitespace and a comment, then a line break or the end of the text.
    readLineEnd(): void {
        this.skipWhitespace();
        this.skipComment();
        if(this.isAtEnd()) {
            return;
        }
        if(!this.isAtNewline()) {
            this.fail(`expected the end of the line, found ${JSON.stringify(this.peek())}`);
        }
        this.readNewline();
    }

    readDocument(): TomlTableInterface {
        while(!this.isAtEnd()) {
            this.skipWhitespace();
            const character = this.peek();
            if(character === '[') {
                this.readTableHeader();
            }
            else if(character !== '#' && character !== '' && !this.isAtNewline()) {
                const keyStart = this.position;
                const keyParts = this.readKey();
                this.readKeyValueSeparator();
                this.assignDottedKey(this.currentTable, keyParts, this.readValue(0), keyStart);
            }
            this.readLineEnd();
        }
        return this.root;
    }

    // A [table] or [[array of tables]] header, which makes its table the one later lines add to.
    readTableHeader(): void {
        const headerStart = this.position;
        const isArrayOfTables = this.peek(1) === '[';
        this.position += isArrayOfTables ? 2 : 1;
        this.skipWhitespace();
        const keyParts = this.readKey();
        this.skipWhitespace();
        if(isArrayOfTables) {
            if(this.peek() !== ']' || this.peek(1) !== ']') {
                this.fail('expected ]] to close the array of tables header');
            }
            this.position += 2;
        }
        else {
            if(this.peek() !== ']') {
                this.fail('expected ] to close the table header');
            }
            this.position++;
        }

        // Each part before the last names a table to step into, made implicitly when missing.
        let table = this.root;
        for(const [partIndex, part] of keyParts.slice(0, -1).entries()) {
            const pathText = keyText(keyParts.slice(0, partIndex + 1));
            if(!Object.hasOwn(table, part)) {
                const child = this.createTable('Implicit');
                defineEntry(table, part, child);
                table = child;
                continue;
            }
            const existing = table[part];
            if(Array.isArray(existing)) {
                // A header under an array of tables goes into the array's last table.
                const lastTable = this.asTable(existing.at(-1));
                if(!this.arraysOfTables.has(existing) || lastTable === undefined) {
                    this.fail(`${pathText} is an array, not a table a header can go into`, headerStart);
                }
                table = lastTable;
                continue;
            }
            const existingTable = this.asTable(existing);
            if(existingTable === undefined) {
                this.fail(`${pathText} is already a value, not a table`, headerStart);
            }
            if(this.tableOrigins.get(existingTable) === 'Inline') {
                this.fail(`${pathText} is an inline table, which nothing may add to`, headerStart);
            }
            table = existingTable;
        }

        // readKey answers one part at least, so the fallback is never taken.
        const lastPart = keyParts.at(-1) ?? '';
        const headerText = keyText(keyParts);
        if(isArrayOfTables) {
            if(!Object.hasOwn(table, lastPart)) {
                const array: TomlValueType[] = [];
                this.arraysOfTables.add(array);
                defineEntry(table, lastPart, array);
            }
            const array = table[lastPart];
            if(!Array.isArray(array) || !this.arraysOfTables.has(array)) {
                this.fail(`${headerText} is already defined as something other than an array of tables`, headerStart);
            }
            const element = this.createTable('Header');
            array.push(element);
            this.currentTable = element;
            return;
        }

        if(!Object.hasOwn(table, lastPart)) {
            const defined = this.createTable('Header');
            defineEntry(table, lastPart, defined);
            this.currentTable = defined;
            return;
        }
        const existingTable = this.asTable(table[lastPart]);
        if(existingTable === undefined || this.tableOrigins.get(existingTable) !== 'Implicit') {
            this.fail(`${headerText} is already defined`, headerStart);
        }
        this.tableOrigins.set(existingTable, 'Header');
        this.currentTable = existingTable;
    }

    // Adds a key and its value to a table, stepping through or making the tables a dotted key's parts name.
    assignDottedKey(
        table: TomlTableInterface,
        keyParts: readonly string[],
        value: TomlValueType,
        keyStart: number,
    ): void {
        let target = table;
        for(const [partIndex, part] of keyParts.slice(0, -1).entries()) {
            const pathText = keyText(keyParts.slice(0, partIndex + 1));
            if(!Object.hasOwn(target, part)) {
                const child = this.createTable('DottedKeys');
                defineEntry(target, part, child);
                target = child;
                continue;
            }
            const existingTable = this.asTable(target[part]);
            if(existingTable === undefined) {
                this.fail(`${pathText} is already a value, not a table a dotted key can go into`, keyStart);
            }
            const origin = this.tableOrigins.get(existingTable);
            if(origin === 'Inline') {
                this.fail(`${pathText} is an inline table, which nothing may add to`, keyStart);
            }
            // Only a table dotted keys made may take more of them; a header's table is whole once its section ends.
            if(origin !== 'DottedKeys') {
                this.fail(`${pathText} is a table defined elsewhere, which a dotted key may not add to`, keyStart);
            }
            target = existingTable;
        }
        // readKey answers one part at least, so the fallback is never taken.
        const lastPart = keyParts.at(-1) ?? '';
        if(Object.hasOwn(target, lastPart)) {
            this.fail(`${keyText(keyParts)} is already defined`, keyStart);
        }
        defineEntry(target, lastPart, value);
    }

    // A key: one or more bare or quoted parts joined by dots, with whitespace allowed around each dot.
    readKey(): string[] {
        const keyParts = [this.readSimpleKey()];
        for(;;) {
            const beforeWhitespace = this.position;
            this.skipWhitespace();
            if(this.peek() !== '.') {
                this.position = beforeWhitespace;
                return keyParts;
            }
            this.position++;
            this.skipWhitespace();
            keyParts.push(this.readSimpleKey());
        }
    }

    readSimpleKey(): string {
        const character = this.peek();
        if(character === '"') {
            if(this.text.startsWith('"""', this.position)) {
                this.fail('a key may not be a multi-line string');
            }
            return this.readBasicString();
        }
        if(character === "'") {
            if(this.text.startsWith("'''", this.position)) {
                this.fail('a key may not be a multi-line string');
            }
            return this.readLiteralString();
        }
        const start = this.position;
        while(bareKeyCharacterPattern.test(this.peek())) {
            this.position++;
        }
        if(this.position === start) {
            this.fail(
                character === '' || this.isAtNewline()
                    ? 'expected a key'
                    : `expected a key, found ${JSON.stringify(character)}`,
            );
        }
        return this.text.slice(start, this.position);
    }

    readKeyValueSeparator(): void {
        this.skipWhitespace();
        if(this.peek() !== '=') {
            this.fail('expected = after the key');
        }
        this.position++;
        this.skipWhitespace();
    }

    readValue(depth: number): TomlValueType {
        if(depth > maximumNestingDepth) {
            this.fail(`arrays and inline tables nest deeper than ${maximumNestingDepth}`);
        }
        const character = this.peek();
        if(character === '"') {
            return this.text.startsWith('"""', this.position)
                ? this.readMultilineBasicString()
                : this.readBasicString();
        }
        if(character === "'") {
            return this.text.startsWith("'''", this.position)
                ? this.readMultilineLiteralString()
                : this.readLiteralString();
        }
        if(character === '[') {
            return this.readArray(depth);
        }
        if(character === '{') {
            return this.readInlineTable(depth);
        }
        return this.readUnquotedValue();
    }

    // An array: values separated by commas, with line breaks and comments allowed between them and a trailing comma.
    readArray(depth: number): TomlValueType[] {
        this.position++;
        const array: TomlValueType[] = [];
        for(;;) {
            this.skipArraySpace();
            if(this.peek() === ']') {
                this.position++;
                return array;
            }
            if(this.isAtEnd()) {
                this.fail('the array never closes');
            }
            array.push(this.readValue(depth + 1));
            this.skipArraySpace();
            if(this.peek() === ',') {
                this.position++;
                continue;
            }
            if(this.peek() === ']') {
                this.position++;
                return array;
            }
            this.fail(this.isAtEnd() ? 'the array never closes' : 'expected , or ] after an array value');
        }
    }

    // What may stand between an array's values: whitespace, comments and line breaks.
    skipArraySpace(): void {
        for(;;) {
            this.skipWhitespace();
            this.skipComment();
            if(!this.isAtNewline()) {
                return;
            }
            this.readNewline();
        }
    }

    // An inline table: keys and values on one line between braces, separated by commas, with no trailing comma.
    readInlineTable(depth: number): TomlTableInterface {
        this.position++;
        // Made as dotted keys make a table, so the keys inside it can build their own tables, then sealed at its end.
        const table = this.createTable('DottedKeys');
        this.skipWhitespace();
        if(this.peek() === '}') {
            this.position++;
            this.sealInline(table);
            return table;
        }
        for(;;) {
            this.skipWhitespace();
            if(this.isAtNewline() || this.peek() === '#') {
                this.fail('an inline table stays on one line, except inside its values');
            }
            const keyStart = this.position;
            const keyParts = this.readKey();
            this.readKeyValueSeparator();
            this.assignDottedKey(table, keyParts, this.readValue(depth + 1), keyStart);
            this.skipWhitespace();
            if(this.peek() === ',') {
                this.position++;
                this.skipWhitespace();
                if(this.peek() === '}') {
                    this.fail('an inline table may not end with a comma');
                }
                continue;
            }
            if(this.peek() === '}') {
                this.position++;
                this.sealInline(table);
                return table;
            }
            if(this.isAtNewline() || this.peek() === '#') {
                this.fail('an inline table stays on one line, except inside its values');
            }
            this.fail(this.isAtEnd() ? 'the inline table never closes' : 'expected , or } after an inline table value');
        }
    }

    // Marks an inline table, and every table inside it, as whole, so no header or dotted key adds to them later.
    sealInline(value: TomlValueType): void {
        if(Array.isArray(value)) {
            for(const item of value) {
                this.sealInline(item);
            }
            return;
        }
        const table = this.asTable(value);
        if(table === undefined) {
            return;
        }
        this.tableOrigins.set(table, 'Inline');
        for(const entry of Object.values(table)) {
            this.sealInline(entry);
        }
    }

    // A basic string: between double quotes, on one line, with escapes.
    readBasicString(): string {
        this.position++;
        let value = '';
        for(;;) {
            const character = this.peek();
            if(character === '"') {
                this.position++;
                return value;
            }
            if(character === '' || this.isAtNewline() || character === '\r') {
                this.fail('the string never closes on its line');
            }
            if(character === '\\') {
                value += this.readEscape();
                continue;
            }
            if(isForbiddenControlCharacter(character)) {
                this.fail('a string holds a control character, which TOML requires be escaped');
            }
            value += character;
            this.position++;
        }
    }

    // A multi-line basic string: between triple double quotes, with escapes and a backslash that joins lines.
    readMultilineBasicString(): string {
        this.position += 3;
        // A line break right after the opening quotes is not part of the string.
        if(this.isAtNewline()) {
            this.readNewline();
        }
        let value = '';
        for(;;) {
            const character = this.peek();
            if(this.text.startsWith('"""', this.position)) {
                return value + this.readClosingQuotes('"');
            }
            if(character === '') {
                this.fail('the multi-line string never closes');
            }
            if(character === '\\') {
                if(this.isAtLineEndingBackslash()) {
                    this.skipLineEndingBackslash();
                    continue;
                }
                value += this.readEscape();
                continue;
            }
            value += this.readMultilineCharacter();
        }
    }

    // A literal string: between single quotes, on one line, taken exactly as written.
    readLiteralString(): string {
        this.position++;
        const start = this.position;
        for(;;) {
            const character = this.peek();
            if(character === "'") {
                this.position++;
                return this.text.slice(start, this.position - 1);
            }
            if(character === '' || this.isAtNewline() || character === '\r') {
                this.fail('the string never closes on its line');
            }
            if(isForbiddenControlCharacter(character)) {
                this.fail('a literal string holds a control character, which TOML does not allow in one');
            }
            this.position++;
        }
    }

    // A multi-line literal string: between triple single quotes, taken exactly as written.
    readMultilineLiteralString(): string {
        this.position += 3;
        if(this.isAtNewline()) {
            this.readNewline();
        }
        let value = '';
        for(;;) {
            if(this.text.startsWith("'''", this.position)) {
                return value + this.readClosingQuotes("'");
            }
            if(this.isAtEnd()) {
                this.fail('the multi-line string never closes');
            }
            value += this.readMultilineCharacter();
        }
    }

    /*
     * At a run of three or more quotes in a multi-line string, which closes it: the last three are the delimiter and
     * up to two before them belong to the string, as in """a"""". Answers those one or two quotes, or an empty
     * string, once past the run. A run of six or more would leave three inside the string, which must be escaped.
     */
    readClosingQuotes(quote: string): string {
        let runLength = 0;
        while(this.peek(runLength) === quote) {
            runLength++;
        }
        if(runLength > 5) {
            this.fail('a multi-line string holds three quotes in a row before its end, which must be escaped');
        }
        this.position += runLength;
        return quote.repeat(runLength - 3);
    }

    // One character of a multi-line string, with a line break made a line feed and control characters refused.
    readMultilineCharacter(): string {
        if(this.isAtNewline()) {
            this.readNewline();
            return '\n';
        }
        const character = this.peek();
        if(isForbiddenControlCharacter(character)) {
            this.fail('a string holds a control character, which TOML requires be escaped');
        }
        this.position++;
        return character;
    }

    // Whether a backslash ends its line, with only whitespace after it, and so joins the lines around it.
    isAtLineEndingBackslash(): boolean {
        let offset = 1;
        while(this.peek(offset) === ' ' || this.peek(offset) === '\t') {
            offset++;
        }
        return this.peek(offset) === '\n' || (this.peek(offset) === '\r' && this.peek(offset + 1) === '\n');
    }

    // Skips a line-ending backslash and all the whitespace and line breaks after it, up to the next other character.
    skipLineEndingBackslash(): void {
        this.position++;
        for(;;) {
            this.skipWhitespace();
            if(!this.isAtNewline()) {
                return;
            }
            this.readNewline();
        }
    }

    // An escape in a basic string, from its backslash: one of the named ones, or a code point in 4 or 8 hex digits.
    readEscape(): string {
        const escapeStart = this.position;
        const letter = this.peek(1);
        const named = Object.hasOwn(escapedCharacters, letter) ? escapedCharacters[letter] : undefined;
        if(named !== undefined) {
            this.position += 2;
            return named;
        }
        if(letter === 'u' || letter === 'U') {
            const digitCount = letter === 'u' ? 4 : 8;
            const digits = this.text.slice(this.position + 2, this.position + 2 + digitCount);
            if(!new RegExp(`^[\\dA-Fa-f]{${digitCount}}$`, 'u').test(digits)) {
                this.fail(`\\${letter} takes exactly ${digitCount} hexadecimal digits`, escapeStart);
            }
            const codePoint = Number.parseInt(digits, 16);
            // A surrogate is half of a UTF-16 pair, not a character, and past 0x10FFFF there are none.
            if((codePoint >= 0xd800 && codePoint <= 0xdfff) || codePoint > 0x10ffff) {
                this.fail(`\\${letter}${digits} is not a Unicode scalar value`, escapeStart);
            }
            this.position += 2 + digitCount;
            return String.fromCodePoint(codePoint);
        }
        this.fail(`\\${letter} is not an escape TOML has`, escapeStart);
    }

    // A value written without quotes or brackets: a boolean, an integer, a float or a date-time.
    readUnquotedValue(): TomlValueType {
        const start = this.position;
        this.skipUnquotedCharacters();
        // A space may stand between a date and its time, as in 1979-05-27 07:32:00Z.
        if(
            localDatePattern.test(this.text.slice(start, this.position)) &&
            this.peek() === ' ' &&
            /^\d{2}:/u.test(this.text.slice(this.position + 1, this.position + 4))
        ) {
            this.position++;
            this.skipUnquotedCharacters();
        }
        const token = this.text.slice(start, this.position);
        if(token === '') {
            this.fail(
                this.isAtEnd() || this.isAtNewline()
                    ? 'expected a value'
                    : `expected a value, found ${JSON.stringify(this.peek())}`,
            );
        }
        const value = this.unquotedValue(token, start);
        if(value === undefined) {
            this.fail(`${token} is not a TOML value; a string must be quoted`, start);
        }
        return value;
    }

    skipUnquotedCharacters(): void {
        while(unquotedValueCharacterPattern.test(this.peek())) {
            this.position++;
        }
    }

    // What an unquoted token means, or undefined when it is no TOML value at all.
    unquotedValue(token: string, start: number): TomlValueType | undefined {
        if(token === 'true') {
            return true;
        }
        if(token === 'false') {
            return false;
        }
        if(specialFloatPattern.test(token)) {
            const sign = token.startsWith('-') ? -1 : 1;
            return token.endsWith('inf') ? sign * Infinity : Number.NaN;
        }
        if(
            decimalIntegerPattern.test(token) ||
            hexadecimalIntegerPattern.test(token) ||
            octalIntegerPattern.test(token) ||
            binaryIntegerPattern.test(token)
        ) {
            return this.integerValue(token, start);
        }
        if(floatPattern.test(token)) {
            const float = Number(token.replaceAll('_', ''));
            if(!Number.isFinite(float)) {
                this.fail(`${token} is too large for a 64-bit float`, start);
            }
            return float;
        }
        return this.dateTimeValue(token, start);
    }

    // An integer, a number when it fits in one exactly and a bigint past that, refused past 64 bits.
    integerValue(token: string, start: number): number | bigint {
        const digits = token.replaceAll('_', '');
        // BigInt reads 0x, 0o and 0b itself, and a decimal sign, though not a leading plus.
        const integer = BigInt(digits.startsWith('+') ? digits.slice(1) : digits);
        if(integer > maximumInteger || integer < minimumInteger) {
            this.fail(`${token} is outside the 64-bit range TOML integers have`, start);
        }
        if(integer > BigInt(Number.MAX_SAFE_INTEGER) || integer < BigInt(Number.MIN_SAFE_INTEGER)) {
            return integer;
        }
        // Number(-0n) is 0, so an integer written -0 is plain zero, as integers have no negative zero.
        return Number(integer);
    }

    // A date-time of one of the four kinds, or undefined when the token is not shaped like one.
    dateTimeValue(token: string, start: number): Date | TomlLocalDateTime | undefined {
        const offsetMatch = offsetDateTimePattern.exec(token);
        if(offsetMatch !== null) {
            const [, year, month, day, hour, minute, second, fraction, utc, offsetSign, offsetHour, offsetMinute] =
                offsetMatch;
            this.requireValidDate(Number(year), Number(month), Number(day), token, start);
            this.requireValidTime(Number(hour), Number(minute), Number(second), token, start);
            let offsetMinutes = 0;
            if(utc === undefined) {
                if(Number(offsetHour) > 23 || Number(offsetMinute) > 59) {
                    this.fail(`${token} has an offset no clock has`, start);
                }
                offsetMinutes = (offsetSign === '-' ? -1 : 1) * (Number(offsetHour) * 60 + Number(offsetMinute));
            }
            // Set field by field, since Date.UTC would read a year below 100 as one in the 1900s.
            const date = new Date(0);
            date.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
            date.setUTCHours(
                Number(hour),
                Number(minute) - offsetMinutes,
                Number(second),
                fractionMilliseconds(fraction),
            );
            return date;
        }

        const localDateTimeMatch = localDateTimePattern.exec(token);
        if(localDateTimeMatch !== null) {
            const [, year, month, day, hour, minute, second] = localDateTimeMatch;
            this.requireValidDate(Number(year), Number(month), Number(day), token, start);
            this.requireValidTime(Number(hour), Number(minute), Number(second), token, start);
            return new TomlLocalDateTime('LocalDateTime', `${token.slice(0, 10)}T${token.slice(11)}`);
        }

        const localDateMatch = localDatePattern.exec(token);
        if(localDateMatch !== null) {
            const [, year, month, day] = localDateMatch;
            this.requireValidDate(Number(year), Number(month), Number(day), token, start);
            return new TomlLocalDateTime('LocalDate', token);
        }

        const localTimeMatch = localTimePattern.exec(token);
        if(localTimeMatch !== null) {
            const [, hour, minute, second] = localTimeMatch;
            this.requireValidTime(Number(hour), Number(minute), Number(second), token, start);
            return new TomlLocalDateTime('LocalTime', token);
        }
        return undefined;
    }

    requireValidDate(year: number, month: number, day: number, token: string, start: number): void {
        if(!isValidDate(year, month, day)) {
            this.fail(`${token} names a date no calendar has`, start);
        }
    }

    requireValidTime(hour: number, minute: number, second: number, token: string, start: number): void {
        if(!isValidTime(hour, minute, second)) {
            this.fail(`${token} names a time no clock has`, start);
        }
    }

    // The line and column of a position, both from 1, the column counted in characters rather than UTF-16 units.
    lineAndColumn(position: number): { line: number; column: number } {
        const before = this.text.slice(0, position);
        const lineStart = before.lastIndexOf('\n') + 1;
        const line = before.split('\n').length;
        return { line, column: Array.from(before.slice(lineStart)).length + 1 };
    }
}

/**
 * Decodes a TOML 1.0.0 document into its root table, or answers why it is not one with the line and column where
 * reading stopped. The values are typed as the module's comment describes; checking the shape a caller expects is the
 * caller's, which knows what a valid document holds.
 *
 * @example
 * const decodeOutcome = Toml.decode(requireSuccessOutcome(File.readText(wranglerPath)).text);
 * if(decodeOutcome.outcome === 'Failure') {
 *     Process.exitWithError(`${wranglerPath}: ${decodeOutcome.message}`);
 * }
 * return decodeOutcome.value;
 */
function decode(text: string): TomlDecodeOutcomeType {
    const reader = new TomlReader(text);
    try {
        return { outcome: 'Success', value: reader.readDocument() };
    }
    catch(error) {
        // Only the SyntaxError fail throws is the text's fault; anything else is a defect in the reader, and goes on up.
        if(!(error instanceof SyntaxError) || reader.failure === undefined) {
            throw error;
        }
        const { line, column } = reader.lineAndColumn(reader.failure.position);
        return {
            outcome: 'Failure',
            failure: 'InvalidToml',
            message: `line ${line}, column ${column}: ${reader.failure.message}`,
            line,
            column,
        };
    }
}

/**
 * TOML 1.0.0, read: Toml.decode answers a document's root table, or the line and column where it stopped being TOML.
 *
 * @example
 * const decodeOutcome = Toml.decode(text);
 */
export const Toml = {
    decode,
};
