/*
 * What a statement's SQL asks to be bound, read from its text once, before it runs: the names its named parameters
 * take, how many positional values it takes, and whether a second statement follows the first. The DatabaseSqlite
 * object checks each call's values against this (DatabaseSqlite.ts), so a missing name, a stray key or a wrong count is
 * refused the same way in every engine: better-sqlite3 throws for a missing name and ignores a stray key, node:sqlite
 * binds `NULL` for a missing name and throws for a stray key, and node:sqlite runs only the first of two statements
 * where better-sqlite3 throws.
 *
 * It reads SQLite's lexical rules only as far as binding needs: quoted strings and identifiers ('...', "...", `...`,
 * [...]) and comments (-- and /* *\/) are passed over, so a `?` or an `@name` inside them is text, not a parameter.
 *
 * It also numbers the parameters as SQLite does, for an engine that binds by number alone, as a Durable Object's does
 * (DatabaseSqliteDurableObjectAdapter.ts): each bare `?` and each name met for the first time takes one past the highest
 * number before it, a name met again takes the number it took first, and a `?NNN` takes NNN.
 */

/*
 * What SQLite binds at one of its parameter numbers:
 * - Named: the named value of this bare name.
 * - Positional: the positional value at this place, counted from 1 as positionalCount counts them.
 * - Unbound: no parameter takes the number, a gap a `?NNN` leaves below it, which binds null.
 */
export type DatabaseSqliteParameterSlotType =
    | { readonly kind: 'Named'; readonly name: string }
    | { readonly kind: 'Positional'; readonly position: number }
    | { readonly kind: 'Unbound' };

// What a statement's text asks to be bound.
export interface DatabaseSqliteStatementTextInterface {
    // The names its named parameters take, each once, in the order first written, without their prefix: 'id' for
    // @id, :id or $id.
    readonly namedParameters: readonly string[];
    /*
     * How many positional values it takes: one for each bare `?`, each numbered one past the highest before it, as
     * SQLite numbers them, and a `?NNN` as its own number. Named parameters take theirs by name, so they don't count.
     */
    readonly positionalCount: number;
    // What SQLite binds at each of its parameter numbers, the first at index 0, as many as SQLite counts parameters.
    readonly parameterSlots: readonly DatabaseSqliteParameterSlotType[];
    // Whether anything but whitespace, comments and semicolons follows the first statement's semicolon.
    readonly holdsMoreThanOneStatement: boolean;
}

// A trigger's body holds statements of its own, each ending in a semicolon, inside the one statement that creates it.
const createsTrigger = /^\s*CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/iu;

const identifierStart = /[A-Za-z_]/u;
const identifierPart = /[A-Za-z0-9_]/u;
const digit = /[0-9]/u;
const whitespace = /\s/u;

// The index just past the quote that closes the one opening at start, a doubled closing quote being one inside, or the
// text's end when none closes it.
function pastQuoted(sql: string, start: number, closing: string): number {
    let index = start + 1;
    while(index < sql.length) {
        if(sql[index] === closing) {
            if(closing !== ']' && sql[index + 1] === closing) {
                index += 2;
                continue;
            }
            return index + 1;
        }
        index += 1;
    }
    return sql.length;
}

// The index just past the comment opening at start, or undefined when no comment opens there.
function pastComment(sql: string, start: number): number | undefined {
    if(sql.startsWith('--', start)) {
        const end = sql.indexOf('\n', start + 2);
        return end === -1 ? sql.length : end + 1;
    }
    if(sql.startsWith('/*', start)) {
        const end = sql.indexOf('*/', start + 2);
        return end === -1 ? sql.length : end + 2;
    }
    return undefined;
}

// The index just past the run of characters at start that pattern accepts.
function pastRun(sql: string, start: number, pattern: RegExp): number {
    let index = start;
    while(index < sql.length && pattern.test(sql[index] ?? '')) {
        index += 1;
    }
    return index;
}

/**
 * What the statement's text asks to be bound.
 *
 * @example
 * readStatementText('SELECT * FROM t WHERE a = @a AND b = ?'); // { namedParameters: ['a'], positionalCount: 1, ... }
 */
export function readStatementText(sql: string): DatabaseSqliteStatementTextInterface {
    const namedParameters: string[] = [];
    let positionalCount = 0;
    const parameterSlots: DatabaseSqliteParameterSlotType[] = [];
    const numberedNames = new Set<string>();
    // Gives slot the parameter number, unless a parameter already took it, filling any gap below it as Unbound.
    const takeParameterNumber = function(parameterNumber: number, slot: DatabaseSqliteParameterSlotType): void {
        while(parameterSlots.length < parameterNumber) {
            parameterSlots.push({ kind: 'Unbound' });
        }
        if(parameterSlots[parameterNumber - 1]?.kind === 'Unbound') {
            parameterSlots[parameterNumber - 1] = slot;
        }
    };
    let ended = false;
    let holdsMoreThanOneStatement = false;
    const oneStatementOnly = !createsTrigger.test(sql);
    let index = 0;
    while(index < sql.length) {
        const character = sql[index] ?? '';
        if(whitespace.test(character)) {
            index += 1;
            continue;
        }
        const commentEnd = pastComment(sql, index);
        if(commentEnd !== undefined) {
            index = commentEnd;
            continue;
        }
        if(character === ';') {
            ended = oneStatementOnly;
            index += 1;
            continue;
        }
        if(ended) {
            holdsMoreThanOneStatement = true;
        }
        if(character === "'" || character === '"' || character === '`') {
            index = pastQuoted(sql, index, character);
        }
        else if(character === '[') {
            index = pastQuoted(sql, index, ']');
        }
        else if(character === '?') {
            const numberEnd = pastRun(sql, index + 1, digit);
            if(numberEnd > index + 1) {
                const parameterNumber = Number(sql.slice(index + 1, numberEnd));
                positionalCount = Math.max(positionalCount, parameterNumber);
                takeParameterNumber(parameterNumber, { kind: 'Positional', position: parameterNumber });
            }
            else {
                positionalCount += 1;
                takeParameterNumber(parameterSlots.length + 1, { kind: 'Positional', position: positionalCount });
            }
            index = numberEnd;
        }
        else if(
            (character === '@' || character === ':' || character === '$') &&
            identifierStart.test(sql[index + 1] ?? '')
        ) {
            const nameEnd = pastRun(sql, index + 1, identifierPart);
            const name = sql.slice(index + 1, nameEnd);
            if(!namedParameters.includes(name)) {
                namedParameters.push(name);
            }
            // SQLite names a parameter with its prefix, so @id and :id take a number each, both bound from id.
            const prefixedName = sql.slice(index, nameEnd);
            if(!numberedNames.has(prefixedName)) {
                numberedNames.add(prefixedName);
                takeParameterNumber(parameterSlots.length + 1, { kind: 'Named', name });
            }
            index = nameEnd;
        }
        else if(identifierPart.test(character)) {
            // A word is passed over whole, so a name's own characters are never read as a parameter's prefix.
            index = pastRun(sql, index, identifierPart);
        }
        else {
            index += 1;
        }
    }
    return { namedParameters, positionalCount, parameterSlots, holdsMoreThanOneStatement };
}
