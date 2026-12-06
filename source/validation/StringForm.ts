// Checks that text has a form a reader relies on before using it: lowercase hex of a set length, as a git commit or a
// sha256 digest is written, a relative path that stays under the directory it is read from, a file name, a UUID, a
// casing, a single line, an email address or a username. A check about one domain's value lives with that domain instead (an IP
// address in `protocols/ip`, a currency in `money`); these are the ones with no domain of their own.

// Whether text is exactly length lowercase hex digits. Uppercase is refused, since git and the digests read here
// write lowercase, so the same name never has two spellings.
export function isLowercaseHex(text: string, length: number): boolean {
    return text.length === length && /^[0-9a-f]*$/u.test(text);
}

// Whether a path opens with a Windows drive letter, such as `C:`.
function hasDriveLetter(path: string): boolean {
    return /^[A-Za-z]:/u.test(path);
}

// Whether a path names a file under the directory it is read from: no leading slash or drive letter, no backslash,
// and no segment that is empty, `.` or `..`.
export function isRelativePath(path: string): boolean {
    if(path.startsWith('/') || path.includes('\\') || hasDriveLetter(path)) {
        return false;
    }
    for(const segment of path.split('/')) {
        if(segment === '' || segment === '.' || segment === '..') {
            return false;
        }
    }
    return true;
}

// Whether a name names one file: no slash or backslash, and not `.` or `..`.
export function isFileName(name: string): boolean {
    return !name.includes('/') && !name.includes('\\') && name !== '.' && name !== '..';
}

/**
 * Determines whether a string is a canonical lowercase UUID, the shape `crypto.randomUUID` returns.
 *
 * @example
 * isUuid('0b76aa3c-5271-441e-a5a1-5cd99b8a4f1d') // Returns true
 * isUuid('0B76AA3C-5271-441E-A5A1-5CD99B8A4F1D') // Returns false (uppercase)
 */
export function isUuid(string: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(string);
}

/**
 * Determines whether a string contains a camelCase boundary.
 *
 * The test is a single lowercase-to-uppercase transition, which PascalCase satisfies too. That is
 * deliberate: callers use this to decide whether to split on capitals, and both spellings want the same
 * split.
 *
 * @example
 * isCamelCase('ReadyForReview') // Returns true (PascalCase shares the boundary)
 * isCamelCase('ready for review') // Returns false
 */
export function isCamelCase(string: string): boolean {
    return /[a-z][A-Z]/.test(string);
}

/**
 * Determines whether a string is in CONSTANT_CASE: uppercase letters and underscores only.
 *
 * Digits and spaces both fail the test, so "ORDER_2" and "ORDER STATUS" are not CONSTANT_CASE.
 *
 * @example
 * isConstantCase('ORDER_STATUS') // Returns true
 * isConstantCase('OrderStatus') // Returns false
 */
export function isConstantCase(string: string): boolean {
    return /^[A-Z_]+$/.test(string);
}

// A character a line may not hold, Unicode's general categories Cc, Cf, Zl and Zp: a newline, a carriage return, a
// tab, a zero width character, a direction override, a line or paragraph separator.
const lineBreakingPattern = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/**
 * Whether a character is one a line may not hold, so nothing breaks the line it is shown on or hides in it: Unicode's
 * general categories Cc, Cf, Zl and Zp.
 *
 * Wider than a newline on purpose. A tab or a carriage return moves the cursor, and a zero width character or a
 * direction override changes what a reader sees without being seen itself.
 *
 * @example
 * breaksLine('\n') // Returns true
 * breaksLine('\u202E') // Returns true (a right-to-left override)
 * breaksLine(' ') // Returns false
 */
export function breaksLine(character: string): boolean {
    return lineBreakingPattern.test(character);
}

/**
 * Whether a string is one line: it holds no character `breaksLine` refuses.
 *
 * @example
 * isLine('one line') // Returns true
 * isLine('two\nlines') // Returns false
 */
export function isLine(string: string): boolean {
    return !lineBreakingPattern.test(string);
}

/**
 * Whether a string holds any whitespace character.
 *
 * @example
 * containsWhitespace('one two') // Returns true
 * containsWhitespace('onetwo') // Returns false
 */
export function containsWhitespace(input: string): boolean {
    return /\s/.test(input);
}

/**
 * Whether a string has the shape of an email address: something, an at sign, a domain with a dot, and no whitespace.
 *
 * A shape check, not a deliverability one: it refuses what is plainly not an address before a form submits it.
 *
 * @example
 * isEmailAddress('kirk@example.com') // Returns true
 * isEmailAddress('kirk@localhost') // Returns false
 */
export function isEmailAddress(value: string): boolean {
    if(!value) {
        return false;
    }
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/**
 * Whether a string is a valid username: 3 to 32 letters, digits, underscores and at most one period, neither starting
 * nor ending with a period or an underscore.
 *
 * @example
 * isUsername('kirk.ouimet') // Returns true
 * isUsername('.kirk') // Returns false
 */
export function isUsername(value: string): boolean {
    if(!value) {
        return false;
    }

    // Must be 3-32 characters long
    if(value.length < 3 || value.length > 32) {
        return false;
    }

    // Cannot start or end with period or underscore
    if(/^[._]|[._]$/.test(value)) {
        return false;
    }

    // Cannot have more than one period
    if((value.match(/\./g) ?? []).length > 1) {
        return false;
    }

    // Must only contain letters, numbers, underscores, and single period
    if(!/^[a-zA-Z0-9_.]+$/.test(value)) {
        return false;
    }

    return true;
}
