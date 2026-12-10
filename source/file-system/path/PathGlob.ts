/*
 * Whether a path matches a glob, as Node's path.matchesGlob answers on Linux, in plain TypeScript, so a caller that
 * matches globs reaches no node: module. PortablePath.matchesGlob (Path.ts) is its one caller.
 *
 * Node's matchesGlob is minimatch 10 under fixed options. This answers as it does for the syntax the house writes, and
 * follows minimatch's steps to do so, quirks and all:
 * - `*` and `?` within a name, and `**` alone as a name for any run of names.
 * - Braces, '{a,b}', nested or not. '{a}' and '${a,b}' are text, as minimatch reads them.
 * - Bracket classes of characters and ranges, '[abc]' and '[a-z]'. A class of one character is that character.
 * - A backslash is read as '/', so nothing is escaped, and a leading '#' is a plain character.
 * - A name that starts with a dot is matched only by a pattern that names its dot, and a `**` passes over none.
 * - The pattern is first rewritten as minimatch's second optimization level rewrites it: 'a/./b' as 'a/b', 'a/x/../b'
 *   as 'a/b', '** / **' as '**'.
 *
 * Syntax past that set is refused with a RangeError naming it, rather than matched in a way that might differ from
 * Node: extglobs such as '+(a|b)' and '!(a)', POSIX classes such as '[[:alpha:]]', a negated class '[!a]' or '[^a]',
 * a brace range '{1..3}', and a leading '!', which some glob tools read as excluding what follows and Node reads as a
 * name starting with '!'.
 *
 * Letter case always counts. Node passes minimatch `nocase` on macOS and Windows with `nocaseMagicOnly`, so there a
 * name's case is ignored by `*.ts` but kept by 'source'; a glob of portable paths answers the same on every host, so
 * this answers as Linux does everywhere.
 */

// A name in a pattern: the text a name must equal, a test a name must pass, or globstar, any run of names.
const globstar: unique symbol = Symbol('globstar');

interface NameTestInterface {
    readonly test: (name: string) => boolean;
}

type PatternNameType = string | typeof globstar | NameTestInterface;

// Minimatch refuses a pattern longer than this, so its matching stays bounded.
const maximumPatternLength = 1024 * 64;

// Brace expansion stops after this many patterns, as minimatch's does.
const maximumExpansions = 100_000;

// Stand-ins brace expansion writes for a brace it must not read as one, and turns back into the brace when done. They
// start and end with a character no path holds.
const openBraceStandIn = '\u0000OpenBrace\u0000';
const closeBraceStandIn = '\u0000CloseBrace\u0000';

// The outermost balanced pair of braces in text: where it opens and where it closes, or undefined when none closes.
function balancedBraces(text: string): readonly [number, number] | undefined {
    let opening = text.indexOf('{');
    let closing = text.indexOf('}', opening + 1);
    let index = opening;
    if(opening < 0 || closing <= 0) {
        return undefined;
    }
    const openings: number[] = [];
    let left = text.length;
    let right: number | undefined;
    let result: readonly [number, number] | undefined;
    while(index >= 0 && result === undefined) {
        if(index === opening) {
            openings.push(index);
            opening = text.indexOf('{', index + 1);
        }
        else if(openings.length === 1) {
            const start = openings.pop();
            if(start !== undefined) {
                result = [start, closing];
            }
        }
        else {
            const start = openings.pop();
            if(start !== undefined && start < left) {
                left = start;
                right = closing;
            }
            closing = text.indexOf('}', index + 1);
        }
        index = opening < closing && opening >= 0 ? opening : closing;
    }
    if(openings.length > 0 && right !== undefined) {
        result = [left, right];
    }
    return result;
}

// The text around and inside the outermost balanced braces.
interface BracedTextInterface {
    readonly before: string;
    readonly body: string;
    readonly after: string;
}

function bracedText(text: string): BracedTextInterface | undefined {
    const range = balancedBraces(text);
    if(range === undefined) {
        return undefined;
    }
    return {
        before: text.slice(0, range[0]),
        body: text.slice(range[0] + 1, range[1]),
        after: text.slice(range[1] + 1),
    };
}

// The alternatives of a brace's body split at its top-level commas, a nested brace kept whole.
function commaParts(text: string): string[] {
    if(text === '') {
        return [''];
    }
    const braced = bracedText(text);
    if(braced === undefined) {
        return text.split(',');
    }
    const parts = braced.before.split(',');
    parts[parts.length - 1] += `{${braced.body}}`;
    const afterParts = commaParts(braced.after);
    if(braced.after.length > 0) {
        parts[parts.length - 1] += afterParts.shift() ?? '';
        parts.push(...afterParts);
    }
    return parts;
}

// The patterns one brace level expands to, then each level inside and after it.
function expandBraceLevel(text: string, isTop: boolean): string[] {
    const braced = bracedText(text);
    if(braced === undefined) {
        return [text];
    }
    const expansions: string[] = [];
    const afters = braced.after.length > 0 ? expandBraceLevel(braced.after, false) : [''];
    if(braced.before.endsWith('$')) {
        // '${...}' is a shell variable, not a brace to expand.
        for(let index = 0; index < afters.length && index < maximumExpansions; index++) {
            expansions.push(`${braced.before}{${braced.body}}${afters[index]}`);
        }
        return expansions;
    }
    if(
        /^-?\d+\.\.-?\d+(?:\.\.-?\d+)?$/u.test(braced.body) ||
        /^[a-zA-Z]\.\.[a-zA-Z](?:\.\.-?\d+)?$/u.test(braced.body)
    ) {
        throw new RangeError(`the glob range {${braced.body}} is not supported; list the alternatives, as {a,b,c}`);
    }
    if(!braced.body.includes(',')) {
        // A brace with neither commas nor a range is text; a comma later on may still close an earlier brace.
        if(/,(?!,).*\}/u.test(braced.after)) {
            return expandBraceLevel(`${braced.before}{${braced.body}${closeBraceStandIn}${braced.after}`, true);
        }
        return [text];
    }
    const members: string[] = [];
    let alternatives = commaParts(braced.body);
    if(alternatives.length === 1 && alternatives[0] !== undefined) {
        // A body whose commas are all inside a nested brace, '{{a,b}}', is that brace's expansions, each kept in braces
        // of its own and expanded again.
        const embraced = expandBraceLevel(alternatives[0], false).map(function(alternative) {
            return `{${alternative}}`;
        });
        if(embraced.length === 1) {
            return afters.map(function(after) {
                return `${braced.before}${embraced[0]}${after}`;
            });
        }
        alternatives = embraced;
    }
    for(const alternative of alternatives) {
        members.push(...expandBraceLevel(alternative, false));
    }
    for(const member of members) {
        for(let index = 0; index < afters.length && expansions.length < maximumExpansions; index++) {
            const expansion = `${braced.before}${member}${afters[index]}`;
            // An empty pattern at the top is dropped, so '{,a}' is 'a' alone.
            if(!isTop || expansion !== '') {
                expansions.push(expansion);
            }
        }
    }
    return expansions;
}

// The patterns the braces in pattern expand to, or the pattern alone when it has none.
function expandBraces(pattern: string): string[] {
    if(!/\{(?:(?!\{).)*\}/u.test(pattern)) {
        return [pattern];
    }
    // '{}' at the start is text.
    const text = pattern.startsWith('{}') ? `${openBraceStandIn}${closeBraceStandIn}${pattern.slice(2)}` : pattern;
    return expandBraceLevel(text, true).map(function(expansion) {
        return expansion.replaceAll(openBraceStandIn, '{').replaceAll(closeBraceStandIn, '}');
    });
}

/*
 * The pattern's names rewritten as minimatch's first optimization phase does: '**' runs made one, '.' and empty names
 * inside dropped, a name followed by '..' dropped with it, and '** /../a/b' split into '../a/b' and '** /a/b'. It may add
 * patterns to the list.
 */
function simplifyPatterns(given: readonly (readonly string[])[]): string[][] {
    const patterns = given.map(function(parts) {
        return [...parts];
    });
    let changed = true;
    while(changed) {
        changed = false;
        for(const parts of patterns) {
            let globstarIndex = -1;
            while((globstarIndex = parts.indexOf('**', globstarIndex + 1)) !== -1) {
                let lastGlobstar = globstarIndex;
                while(parts[lastGlobstar + 1] === '**') {
                    lastGlobstar++;
                }
                if(lastGlobstar > globstarIndex) {
                    parts.splice(globstarIndex + 1, lastGlobstar - globstarIndex);
                }
                const next = parts[globstarIndex + 1];
                const afterNext = parts[globstarIndex + 2];
                const third = parts[globstarIndex + 3];
                if(next !== '..') {
                    continue;
                }
                if(
                    afterNext === undefined ||
                    afterNext === '' ||
                    afterNext === '.' ||
                    afterNext === '..' ||
                    third === undefined ||
                    third === '' ||
                    third === '.' ||
                    third === '..'
                ) {
                    continue;
                }
                changed = true;
                parts.splice(globstarIndex, 1);
                const other = parts.slice(0);
                other[globstarIndex] = '**';
                patterns.push(other);
                globstarIndex--;
            }
            for(let index = 1; index < parts.length - 1; index++) {
                const part = parts[index];
                if(index === 1 && part === '' && parts[0] === '') {
                    continue;
                }
                if(part === '.' || part === '') {
                    changed = true;
                    parts.splice(index, 1);
                    index--;
                }
            }
            if(parts[0] === '.' && parts.length === 2 && (parts[1] === '.' || parts[1] === '')) {
                changed = true;
                parts.pop();
            }
            let parentIndex = 0;
            while((parentIndex = parts.indexOf('..', parentIndex + 1)) !== -1) {
                const previous = parts[parentIndex - 1];
                if(
                    previous !== undefined &&
                    previous !== '' &&
                    previous !== '.' &&
                    previous !== '..' &&
                    previous !== '**'
                ) {
                    changed = true;
                    const keepDot = parentIndex === 1 && parts[parentIndex + 1] === '**';
                    parts.splice(parentIndex - 1, 2, ...(keepDot ? ['.'] : []));
                    if(parts.length === 0) {
                        parts.push('');
                    }
                    parentIndex -= 2;
                }
            }
        }
    }
    return patterns;
}

/*
 * One pattern that matches whatever both match, or undefined when there is none: where they differ only by a '*'
 * against a name it matches, or by a '**' against nothing, the wider one stands for both.
 */
function mergedPattern(first: readonly string[], second: readonly string[]): string[] | undefined {
    let firstIndex = 0;
    let secondIndex = 0;
    const result: string[] = [];
    let wider: 'First' | 'Second' | undefined;
    while(firstIndex < first.length && secondIndex < second.length) {
        const firstPart = first[firstIndex] ?? '';
        const secondPart = second[secondIndex] ?? '';
        if(firstPart === secondPart) {
            result.push(wider === 'Second' ? secondPart : firstPart);
            firstIndex++;
            secondIndex++;
        }
        else if(firstPart === '**' && secondPart === first[firstIndex + 1]) {
            result.push(firstPart);
            firstIndex++;
        }
        else if(secondPart === '**' && firstPart === second[secondIndex + 1]) {
            result.push(secondPart);
            secondIndex++;
        }
        else if(firstPart === '*' && secondPart !== '' && !secondPart.startsWith('.') && secondPart !== '**') {
            if(wider === 'Second') {
                return undefined;
            }
            wider = 'First';
            result.push(firstPart);
            firstIndex++;
            secondIndex++;
        }
        else if(secondPart === '*' && firstPart !== '' && !firstPart.startsWith('.') && firstPart !== '**') {
            if(wider === 'First') {
                return undefined;
            }
            wider = 'Second';
            result.push(secondPart);
            firstIndex++;
            secondIndex++;
        }
        else {
            return undefined;
        }
    }
    return first.length === second.length ? result : undefined;
}

// The patterns with each one another stands for removed, as minimatch's second optimization phase removes them.
function mergePatterns(given: readonly (readonly string[])[]): string[][] {
    const patterns = given.map(function(parts) {
        return [...parts];
    });
    for(let first = 0; first < patterns.length - 1; first++) {
        for(let second = first + 1; second < patterns.length; second++) {
            const merged = mergedPattern(patterns[first] ?? [], patterns[second] ?? []);
            if(merged !== undefined) {
                patterns[first] = [];
                patterns[second] = merged;
                break;
            }
        }
    }
    return patterns.filter(function(parts) {
        return parts.length > 0;
    });
}

// The path's names with '.' and empty names inside dropped and a name followed by '..' dropped with it.
function simplifyPathNames(names: readonly string[]): string[] {
    const parts = [...names];
    let changed = true;
    while(changed) {
        changed = false;
        for(let index = 1; index < parts.length - 1; index++) {
            const part = parts[index];
            if(index === 1 && part === '' && parts[0] === '') {
                continue;
            }
            if(part === '.' || part === '') {
                changed = true;
                parts.splice(index, 1);
                index--;
            }
        }
        if(parts[0] === '.' && parts.length === 2 && (parts[1] === '.' || parts[1] === '')) {
            changed = true;
            parts.pop();
        }
        let parentIndex = 0;
        while((parentIndex = parts.indexOf('..', parentIndex + 1)) !== -1) {
            const previous = parts[parentIndex - 1];
            if(
                previous !== undefined &&
                previous !== '' &&
                previous !== '.' &&
                previous !== '..' &&
                previous !== '**'
            ) {
                changed = true;
                parts.splice(parentIndex - 1, 2);
                parentIndex -= 2;
            }
        }
    }
    return parts.length === 0 ? [''] : parts;
}

// A character as a regular expression's class reads it.
function classEscape(text: string): string {
    return text.replace(/[[\]\\-]/gu, '\\$&');
}

// Text as a regular expression reads it literally, every character minimatch escapes escaped.
function regularExpressionEscape(text: string): string {
    return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/gu, '\\$&');
}

// A bracket expression read: the regular expression's source, how many characters it took (none when it doesn't
// close), and whether it matches more than one character.
type BracketExpressionType = readonly [string, number, boolean];

/*
 * The bracket expression at position in glob, as minimatch's parseClass reads it. A glob holds no backslash. One that
 * closes and negates, or names a POSIX class, is refused; one that never closes is text, as minimatch reads it.
 */
function bracketExpression(glob: string, position: number): BracketExpressionType {
    const ranges: string[] = [];
    let index = position + 1;
    let sawStart = false;
    let negate = false;
    let namesPosixClass = false;
    let end = position;
    let rangeStart = '';
    while(index < glob.length) {
        const character = glob.charAt(index);
        if((character === '!' || character === '^') && index === position + 1) {
            negate = true;
            index++;
            continue;
        }
        if(character === ']' && sawStart) {
            end = index + 1;
            break;
        }
        sawStart = true;
        if(character === '[' && glob.charAt(index + 1) === ':') {
            namesPosixClass = true;
        }
        if(rangeStart !== '') {
            if(character > rangeStart) {
                ranges.push(`${classEscape(rangeStart)}-${classEscape(character)}`);
            }
            else if(character === rangeStart) {
                ranges.push(classEscape(character));
            }
            rangeStart = '';
            index++;
            continue;
        }
        if(glob.startsWith('-]', index + 1)) {
            ranges.push(classEscape(`${character}-`));
            index += 2;
            continue;
        }
        if(glob.startsWith('-', index + 1)) {
            rangeStart = character;
            index += 2;
            continue;
        }
        ranges.push(classEscape(character));
        index++;
    }
    if(end < index) {
        return ['', 0, false];
    }
    const text = glob.slice(position, end);
    if(namesPosixClass) {
        throw new RangeError(`the glob class ${text} names a POSIX class, which is not supported; list the characters`);
    }
    if(negate) {
        throw new RangeError(
            `the glob class ${text} is negated, which is not supported; list the characters it allows`,
        );
    }
    if(ranges.length === 0) {
        // A class whose only range runs backwards, '[c-a]', matches nothing, and takes the rest of the name with it.
        return ['$.', glob.length - position, true];
    }
    const onlyRange = ranges[0];
    if(ranges.length === 1 && onlyRange !== undefined && /^\\?.$/u.test(onlyRange)) {
        // One character in brackets is that character, matched literally.
        return [
            regularExpressionEscape(onlyRange.length === 2 ? onlyRange.slice(-1) : onlyRange),
            end - position,
            false,
        ];
    }
    return [`[${ranges.join('')}]`, end - position, true];
}

// A regular expression's source read back as the text it matches, as minimatch's unescape reads it.
function unescapeSource(source: string): string {
    return source.replace(/((?!\\).|^)\[([^/\\])\]/gu, '$1$2').replace(/\\([^/])/gu, '$1');
}

// Pieces of the regular expressions minimatch writes.
const anyCharacter = '[^/]';
const anyCharacters = `${anyCharacter}*?`;
const someCharacters = `${anyCharacter}+?`;
const startNoTraversal = '(?!(?:^|/)\\.\\.?(?:$|/))';
const startNoDot = '(?!\\.)';
const patternStartCharacters = new Set(['[', '.']);
const justDots = new Set(['..', '.']);

/*
 * The extglob a name's glob opens, as '+(', or undefined for none, found as minimatch's parser finds one: a type
 * character followed by '(' outside a bracket expression.
 */
function extglobIn(glob: string): string | undefined {
    let inBracket = false;
    let bracketStart = -1;
    let bracketNegated = false;
    for(let index = 0; index < glob.length; index++) {
        const character = glob.charAt(index);
        if(inBracket) {
            if(index === bracketStart) {
                bracketNegated = character === '^' || character === '!';
            }
            else if(character === ']' && !(index === bracketStart + 1 && bracketNegated)) {
                inBracket = false;
            }
            continue;
        }
        if(character === '[') {
            inBracket = true;
            bracketStart = index + 1;
            bracketNegated = false;
            continue;
        }
        if('!?+*@'.includes(character) && glob.charAt(index + 1) === '(') {
            return `${character}(`;
        }
    }
    return undefined;
}

/*
 * A name's glob as the start and the body of a regular expression's source, and whether it has magic, as minimatch writes a name with no extglob:
 * a lone `*` must match something, and a name that starts with a class, a dot or `*` may not match one starting with a
 * dot, nor be '.' or '..'.
 */
function nameGlobSource(glob: string): readonly [string, string, boolean] {
    let source = '';
    let magic = false;
    for(let index = 0; index < glob.length; index++) {
        const character = glob.charAt(index);
        if(character === '[') {
            const [classSource, consumed, classMagic] = bracketExpression(glob, index);
            if(consumed > 0) {
                source += classSource;
                index += consumed - 1;
                magic ||= classMagic;
                continue;
            }
        }
        if(character === '*') {
            source += glob === '*' ? someCharacters : anyCharacters;
            magic = true;
            continue;
        }
        if(character === '?') {
            source += anyCharacter;
            magic = true;
            continue;
        }
        source += regularExpressionEscape(character);
    }
    if(justDots.has(glob)) {
        return ['', source, magic];
    }
    const needNoTraversal =
        (source.startsWith('\\.') && patternStartCharacters.has(source.charAt(2))) ||
        (source.startsWith('\\.\\.') && patternStartCharacters.has(source.charAt(4)));
    const needNoDot = patternStartCharacters.has(source.charAt(0));
    return [needNoTraversal ? startNoTraversal : needNoDot ? startNoDot : '', source, magic];
}

// The quick tests minimatch puts in place of the regular expression for the commonest names, each answering as it does.
const starsThenTextExpression = /^\*+([^+@!?*[(]*)$/u;
const questionMarksThenTextExpression = /^\?+([^+@!?*[(]*)?$/u;
const starsDotStarsExpression = /^\*+\.\*+$/u;
const dotStarsExpression = /^\.\*+$/u;
const starsExpression = /^\*+$/u;

function quickNameTest(glob: string): ((name: string) => boolean) | undefined {
    if(starsExpression.test(glob)) {
        return function(name) {
            return name.length !== 0 && !name.startsWith('.');
        };
    }
    const starsThenText = starsThenTextExpression.exec(glob);
    if(starsThenText !== null) {
        const ending = starsThenText[1] ?? '';
        return function(name) {
            return !name.startsWith('.') && name.endsWith(ending);
        };
    }
    const questionMarksThenText = questionMarksThenTextExpression.exec(glob);
    if(questionMarksThenText !== null) {
        const ending = questionMarksThenText[1] ?? '';
        return function(name) {
            return (
                name.length === questionMarksThenText[0].length &&
                !name.startsWith('.') &&
                (ending === '' || name.endsWith(ending))
            );
        };
    }
    if(starsDotStarsExpression.test(glob)) {
        return function(name) {
            return !name.startsWith('.') && name.includes('.');
        };
    }
    if(dotStarsExpression.test(glob)) {
        return function(name) {
            return name !== '.' && name !== '..' && name.startsWith('.');
        };
    }
    return undefined;
}

// A name of a pattern as what a name of the path must equal, pass, or, for '**', any run of names.
function patternName(glob: string): PatternNameType {
    if(glob === '**') {
        return globstar;
    }
    if(glob === '') {
        return '';
    }
    const extglob = extglobIn(glob);
    if(extglob !== undefined) {
        throw new RangeError(`the glob name ${glob} opens the extglob ${extglob}...), which is not supported`);
    }
    const [start, source, magic] = nameGlobSource(glob);
    if(!magic) {
        // A name with no magic is the text it matches.
        return unescapeSource(source);
    }
    const expression = new RegExp(`^${start}${source}$`);
    return {
        test:
            quickNameTest(glob) ??
            function(name) {
                return expression.test(name);
            },
    };
}

// Whether the path's names match the pattern's names, a globstar passing over any run that doesn't start with a dot.
function namesMatch(file: string[], pattern: readonly PatternNameType[]): boolean {
    const names = simplifyPathNames(file);
    let fileIndex = 0;
    let patternIndex = 0;
    for(; fileIndex < names.length && patternIndex < pattern.length; fileIndex++, patternIndex++) {
        const patternPart = pattern[patternIndex];
        const name = names[fileIndex] ?? '';
        if(patternPart === globstar) {
            if(patternIndex + 1 === pattern.length) {
                // A globstar at the end matches the rest, so long as no name of it is or starts with a dot.
                for(; fileIndex < names.length; fileIndex++) {
                    if((names[fileIndex] ?? '').startsWith('.')) {
                        return false;
                    }
                }
                return true;
            }
            for(let swallowed = fileIndex; swallowed < names.length; swallowed++) {
                if(namesMatch(names.slice(swallowed), pattern.slice(patternIndex + 1))) {
                    return true;
                }
                if((names[swallowed] ?? '').startsWith('.')) {
                    break;
                }
            }
            return false;
        }
        const hit = typeof patternPart === 'string' ? name === patternPart : patternPart?.test(name) === true;
        if(!hit) {
            return false;
        }
    }
    if(fileIndex === names.length && patternIndex === pattern.length) {
        return true;
    }
    if(fileIndex === names.length) {
        return false;
    }
    // The pattern ran out first: a trailing separator is still a match, so 'a/' matches 'a'.
    return fileIndex === names.length - 1 && names[fileIndex] === '';
}

// A glob read once into the patterns its braces expand to, each as its names.
type CompiledGlobType = readonly (readonly PatternNameType[])[] | 'Empty';

function compileGlob(glob: string): CompiledGlobType {
    if(glob.length > maximumPatternLength) {
        throw new RangeError(
            `the glob is ${glob.length} characters, longer than the ${maximumPatternLength} a glob may be`,
        );
    }
    if(glob.startsWith('!')) {
        // Node reads a leading '!' as part of the first name, where other glob tools read it as excluding the rest.
        throw new RangeError(`the glob ${glob} starts with '!', which is not supported; exclude with a second glob`);
    }
    // A backslash is a separator and never an escape, as Node reads a glob.
    const pattern = glob.replaceAll('\\', '/');
    if(pattern === '') {
        return 'Empty';
    }
    const expanded = [...new Set(expandBraces(pattern))];
    const split = expanded.map(function(each) {
        return each.split(/\/+/u);
    });
    return mergePatterns(simplifyPatterns(split)).map(function(names) {
        return names.map(patternName);
    });
}

/*
 * Whether path matches glob, as Node's path.posix.matchesGlob answers on Linux. A glob with syntax past the supported
 * set (see above) is refused with a RangeError naming it, and so is one too long for minimatch, as minimatch refuses
 * one.
 */
export function pathMatchesGlob(path: string, glob: string): boolean {
    const compiled = compileGlob(glob);
    if(compiled === 'Empty') {
        return path === '';
    }
    const names = path.split(/\/+/u);
    return compiled.some(function(patternNames) {
        return namesMatch(names, patternNames);
    });
}
