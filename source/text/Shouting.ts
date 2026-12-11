/*
 * What counts as shouting, in one place.
 *
 * All-caps is shouting. It reads as aggression to whoever receives it, and it spreads: a reader
 * mirrors the register of what they are answering, so one shouted line ratchets a whole thread, or a
 * whole file's comments, into block capitals. In a codebase written largely by minds that read their
 * own prose back as context, the volume compounds.
 *
 * This module owns the detection and nothing else. It is imported by the lint rule that reads code
 * comments and by the manners check that reads messages between minds, so the two can never drift
 * into separate opinions about what shouting is. Everything downstream of the verdict, the drafts,
 * the CLI ceremony, the rejection, belongs to the caller.
 *
 * Why the detection is shaped like this, bought with a corpus survey rather than a guess: a naive
 * "is it uppercase" test cannot tell shouted English from an acronym, and real prose is full of
 * both. The measured corpus put `NOT`, `THE`, `IS`, `AND`, `ONE` right beside SDK, API, DB, and RPC.
 * The discriminator that separates them without shipping a dictionary is shape: an acronym is
 * usually a consonant cluster, or carries digits or underscores; a shouted word almost always has a
 * vowel and is a real word. Vowel-plus-allowlist was right across the whole measured corpus.
 *
 * Backticks are the escape hatch, and the rule that makes the allowlist small: anything that is code
 * wears backticks, and inside them nothing is read as shouting. That is the same discipline prose
 * wants anyway, since an identifier set in backticks reads as an identifier rather than as a raised
 * voice. Fenced blocks and plain command lines are masked for the same reason, and so are quotes and
 * parentheses: a quote names a literal, and a parenthesis is an aside, never a raised voice.
 *
 * An acronym a text spells out once passes everywhere in that text. Retrieval Augmented Generation
 * (`RAG`) teaches the reader what `RAG` means, so the later uses are names rather than volume, and
 * the allowlist stays for the words every reader knows without being told.
 */

// Dependencies - Third-party
import shoutingPolicy from '@system-inc/cohere/policy/Shouting.json' with { type: 'json' };

// Dependencies - Nexus
import { DefaultCurrencies, ZeroDecimalCurrencyCodes } from '@nexus/source/money/Currency';

/*
 * Currency codes come from the ISO 4217 table rather than being retyped here.
 *
 * They are the clearest case of vocabulary a sentence names: "amounts in KRW have no minor unit" is
 * prose about a currency, not a raised voice. Two lists of the same facts drift, and this one drifted
 * within a single sentence during the de-shouting sweep, where a parenthetical read
 * "(`BIF`, DJF, GNF, KMF, RWF, `VUV`, XPF)" because only the vowel-bearing codes tripped the shape
 * heuristic. Reading the real table means a currency added there is never mistaken for shouting here,
 * whether or not cohere's list below names it too.
 */
const currencyCodes = new Set([...Object.keys(DefaultCurrencies), ...ZeroDecimalCurrencyCodes]);

/*
 * The uppercase vocabulary is cohere's: policy/Shouting.json in the `@system-inc/cohere` package, the one
 * list cohere's own engines read too, so ahra's gates and cohere's lint never hold two opinions about a
 * word. A word joins it by a change to cohere's file.
 *
 * Nexus keeps no copy. The list is imported from the program's own install of the package, as any
 * package is, so a program without cohere fails as this module loads, naming the package it can't
 * find, rather than judging against no list: a check that allows everything when its list is missing
 * reads exactly like one that passed.
 */

// The tokens every one of the list's `allowed` groups names. A token here is never shouting, whatever its shape.
const allowedUppercaseTokens = new Set(
    shoutingPolicy.allowed.flatMap(function(group) {
        return group.tokens;
    }),
);

/*
 * Two-letter words that are shouting when capitalized, the list's `shoutedTwoLetterWords`.
 *
 * At two characters the vowel test cannot help: `IS` and `IP` have the same shape. So the short
 * words are named, and every other two-letter token is assumed to be an abbreviation.
 */
const shoutedTwoLetterWords = new Set(shoutingPolicy.shoutedTwoLetterWords.words);

/*
 * A single shouted passage, located so the writer can find and fix it.
 *
 * `kind` names what we saw rather than changing the verdict: a whole line in capitals reads as a
 * banner, a word or two inside a sentence reads as a raised voice, and both are shouting.
 */
export interface ShoutedPassageInterface {
    lineNumber: number;
    line: string;
    tokens: string[];
    kind: 'Banner' | 'Inline';
}

/*
 * A run of capitals joined by a hyphen or an ampersand is read whole before it is read by segment.
 *
 * Splitting on the hyphen was right for a compound word and wrong for an identifier. Prose here cites
 * fact ids constantly, `F-PROMISE-13` and `F-RULES`, and split apart those surrendered `PROMISE` and
 * `RULES`, which carry vowels and read as a raised voice in a sentence that was only naming a fact.
 * Whole, the run shows its shape: a digit anywhere, or a segment of a single letter, is the mark of a
 * code rather than a word, so `F-HW`, `X-RAY` and `BEN-UNG-00-001` are identifiers. `LOAD-BEARING`
 * and `MUST-HAVE` have neither, so they are still split and judged a segment at a time, exactly as
 * before, and still shout. A run with no join is one token and is judged as it always was.
 *
 * The ampersand is the same shape in a company's name. `AT&T` split apart surrendered `AT`, which is
 * a shouted two-letter word on its own, and the guard refused a task about a phone bill. Read whole,
 * the one-letter `T` marks it a name, as it does `R&D`, `Q&A` and `P&G`, while a joined pair of words
 * with no single letter is still split and still shouts.
 */
const uppercaseRunPattern = /\b[A-Z][A-Z0-9_]*(?:[-&][A-Z0-9_]+)*\b/g;
const uppercaseTokenPattern = /\b[A-Z][A-Z0-9_]*\b/g;

// Is this joined run an identifier: a digit anywhere, or a segment one letter long?
function isJoinedIdentifier(run: string): boolean {
    if(!/[-&]/.test(run)) return false;
    if(/[0-9]/.test(run)) return true;
    return run.split(/[-&]/).some(function(segment) {
        return segment.length === 1;
    });
}

/*
 * The uppercase tokens in a masked text that are candidates for the shouting verdict, in order.
 *
 * A joined identifier contributes nothing; every other run contributes the same tokens the plain
 * `\b[A-Z][A-Z0-9_]*\b` read always gave it, so the lint rule and the manners check can read through
 * this and agree with `findShoutedPassages` about hyphens and ampersands.
 */
export function findUppercaseTokens(maskedText: string): string[] {
    return (maskedText.match(uppercaseRunPattern) ?? []).flatMap(function(run) {
        if(isJoinedIdentifier(run)) return [];
        return run.match(uppercaseTokenPattern) ?? [];
    });
}

// Is this uppercase token shouting, or a legitimate acronym or identifier?
export function isShoutedToken(token: string): boolean {
    if(allowedUppercaseTokens.has(token)) return false;
    if(currencyCodes.has(token)) return false;
    // Digits or underscores mean an identifier, never a shout: C1, H3, DATABASE_URL.
    if(/[0-9_]/.test(token)) return false;
    // A joined run passed whole follows the run rule above: `F-RULES` and `AT&T` are names, `MUST-HAVE` a shout.
    if(isJoinedIdentifier(token)) return false;
    if(token.length < 2) return false;
    if(token.length === 2) return shoutedTwoLetterWords.has(token);
    // A vowel is the tell of a pronounceable word; a consonant cluster is an acronym.
    return /[AEIOUY]/.test(token);
}

/*
 * Blank an indented code block, the markdown form of a fence: lines indented four spaces or a tab,
 * opened after a blank line (or at the start of the text) and running until a line that is not
 * indented. Without this, a sandbox command posted in a brief as an indented block had its `$HOME`
 * and `TMPDIR` read as shouting, and the quieted draft lowercased them into a command that no longer
 * ran, while the same command in a fence survived.
 *
 * An indented line straight after a line of prose is a paragraph continuation in CommonMark, not
 * code, so it is still read; that is what the blank-line condition is for. A block comment's gutter
 * (` * `) is set aside before the indentation is measured, so a comment's own indentation is never
 * mistaken for a code block, while an indented block written inside a JSDoc comment is still one.
 * Mirrors cohere's shouting.go.
 */
function maskIndentedCodeBlocks(text: string): string {
    let previousIsBlank = true;
    let insideBlock = false;
    return text
        .split('\n')
        .map(function(line) {
            const content = line.replace(/^[ \t]*\*(?: |\t|$)/, '');
            if(content.trim() === '') {
                previousIsBlank = true;
                return line;
            }
            const isIndented = content.startsWith('    ') || content.startsWith('\t');
            insideBlock = isIndented && (insideBlock || previousIsBlank);
            previousIsBlank = false;
            return insideBlock ? ' '.repeat(line.length) : line;
        })
        .join('\n');
}

/*
 * Reflow can split a double-quoted phrase across two comment lines. After the single-line pass,
 * only unmatched quotes remain. Pair them across adjacent lines so capitals inside the wrapped
 * phrase stay masked. Limiting the match to one line break keeps a stray inch mark (`a 5" board`)
 * from masking a later paragraph. Cohere's maskWrappedDoubleQuotes follows the same rule.
 */
function maskWrappedDoubleQuotes(text: string): string {
    if(!text.includes('\n') || (text.match(/"/g) ?? []).length < 2) return text;

    const lines = text.split('\n');
    for(let index = 0; index + 1 < lines.length; index++) {
        const line = lines[index] ?? '';
        const nextLine = lines[index + 1] ?? '';
        const opening = line.indexOf('"');
        if(opening < 0) continue;
        const closing = nextLine.indexOf('"');
        if(closing < 0) continue;
        lines[index] = line.slice(0, opening) + ' '.repeat(line.length - opening);
        // The closing quote is blanked with the rest, so it cannot also open a pair with the line after it
        lines[index + 1] = ' '.repeat(closing + 1) + nextLine.slice(closing + 1);
    }
    return lines.join('\n');
}

/*
 * Blank every parenthesized span on a line, parentheses included, so capitals in an aside pass.
 *
 * Each closing parenthesis pairs with the nearest open one before it, and every pair is blanked, so
 * `(see (RAG) here)` blanks whole and the inner pair of `(an (ARM) build` still blanks though its
 * outer parenthesis never closes. A parenthesis with no partner on its line blanks nothing: a list
 * marker like `1)` or an aside that wraps to the next line leaves the rest of the line readable.
 */
function maskParentheses(text: string): string {
    return text
        .split('\n')
        .map(function(line) {
            const openings: number[] = [];
            const blanked = new Array<boolean>(line.length).fill(false);
            for(let index = 0; index < line.length; index++) {
                if(line[index] === '(') openings.push(index);
                if(line[index] !== ')') continue;
                const opening = openings.pop();
                if(opening === undefined) continue;
                blanked.fill(true, opening, index + 1);
            }
            return line
                .split('')
                .map(function(character, index) {
                    return blanked[index] ? ' ' : character;
                })
                .join('');
        })
        .join('\n');
}

/*
 * Blank out anything that is code or quoted, so nothing inside it is ever read as shouting: fenced
 * blocks, inline backticks, quoted spans, and lines that are plainly a command the reader is meant
 * to run. Parentheses are left, since the definitions an acronym's spelling-out makes are read from
 * this copy (findDefinedAcronyms), and a definition's acronym sits inside one.
 *
 * Replacing with spaces rather than deleting preserves every offset, so line and column numbers
 * stay true for a caller that reports positions.
 */
function maskCodeQuotesAndCommands(text: string): string {
    /*
     * A fence spans lines, so its newlines are preserved exactly like the inline case below.
     * Collapsing them to spaces keeps the character offsets right but destroys the line count, and
     * every line after the fence then reports against the wrong source line.
     */
    let masked = text.replace(/```[\s\S]*?```/g, function(match) {
        return match.replace(/[^\n]/g, ' ');
    });

    masked = maskIndentedCodeBlocks(masked);

    /*
     * Inline backticks, including a pair that wraps across a line.
     *
     * A block comment reflows, so a long snippet often ends up split with the continuation sitting
     * behind a `*` gutter. Matching a single line would leave that pair unmasked and read the code
     * inside it as shouting, which is the opposite of what backticks are for. Newlines and gutters
     * are preserved so every offset, and therefore every reported line number, stays true.
     */
    masked = masked.replace(/`[^`]*`/g, function(match) {
        return match.replace(/[^\n]/g, ' ');
    });

    /*
     * Quoted strings, for the same reason backticks are masked: a quote marks the text inside it as
     * a literal rather than as the writer's voice.
     *
     * Prose about strings needs to show them, and a sentence like `"ORDER STATUS" is not
     * CONSTANT_CASE` is discussing a value, not shouting it. Without this the multi-word case splits
     * into bare tokens the rule reads as raised voice, while the single-word case slips through only
     * because it happens to carry a digit or an underscore, which is an accident rather than a rule.
     *
     * Single-line only, and apostrophes are left alone: a possessive or a contraction in ordinary
     * prose would otherwise open a quote that never closes and swallow the rest of the sentence.
     * Typographic quotes are read the same way; their opening mark is never an apostrophe.
     */
    masked = masked.replace(/"[^"\n]*"|“[^”\n]*”|‘[^’\n]*’/g, function(match) {
        return ' '.repeat(match.length);
    });
    masked = maskWrappedDoubleQuotes(masked);

    /*
     * Single-quoted tokens, which are how this codebase writes a string literal.
     *
     * Deliberately narrower than the double-quote rule above, because an apostrophe is the same
     * character as an opening single quote and prose is full of them: this repo has over ten
     * thousand comment lines carrying a possessive or a contraction, and a naive pair-match would
     * start at one of those and swallow the rest of the sentence, blinding the rule to whatever
     * followed.
     *
     * So only a pair that looks like a token is masked: letters, digits, underscores, dots, and
     * dashes, with no spaces. `'US'` and `'YYYY-MM-DD'` qualify; "the caller's job and you must NOT"
     * does not, because the run after the apostrophe contains spaces.
     */
    masked = masked.replace(/'[A-Za-z0-9_.\-/]+'/g, function(match) {
        return ' '.repeat(match.length);
    });
    /*
     * A single-quoted phrase of any length is a literal too, spaces and all: `'RENAME COLUMN'` names an
     * SQL clause, and `'do NOT disturb'` quotes a sign.
     *
     * Kept apart from the token pattern above so prose stays safe. A quote opens only where no letter
     * or digit comes before it and a non-space comes after, and closes only where a non-space comes
     * before it and no letter or digit after, all on one line. An apostrophe inside a word opens
     * nothing, so "the caller's job and you must NOT" still cannot pair with a later quote.
     */
    masked = masked.replace(/(?<![\p{L}\p{N}])'(?=\S)[^'\n]*?(?<=\S)'(?![\p{L}\p{N}])/gu, function(match) {
        return ' '.repeat(match.length);
    });
    /*
     * A JSDoc `@example` block is code, whatever it looks like.
     *
     * The lines under it are a call and its result, written the way a reader would type them, so
     * `hour24To12(0) // Returns: { hour: 12, period: 'AM' }` is a snippet rather than someone
     * shouting `AM`. Backticking inside an example is the wrong repair too: the whole block is
     * already code by context, so quoting one token inside it adds noise and invites the
     * inconsistency of quoting the call on one line and the result on the next.
     *
     * The block runs from the `@example` tag to the next tag or the end of the comment, which is how
     * JSDoc itself delimits it.
     */
    const lines = masked.split('\n');
    let insideExample = false;
    masked = lines
        .map(function(line) {
            const withoutGutter = line.replace(/^\s*\*?\s?/, '');

            if(/^@example\b/.test(withoutGutter)) {
                insideExample = true;
                return ' '.repeat(line.length);
            }

            // Any other JSDoc tag closes the example.
            if(insideExample && /^@\w+/.test(withoutGutter)) {
                insideExample = false;
            }

            return insideExample ? ' '.repeat(line.length) : line;
        })
        .join('\n');

    masked = masked
        .split('\n')
        .map(function(line) {
            return /^\s*(\$|ahra\s|git\s|pnpm\s|npm\s|sqlite3\s|curl\s|s\s+c\b)/.test(line)
                ? ' '.repeat(line.length)
                : line;
        })
        .join('\n');
    return masked;
}

// Blank out code, quotes, commands and parentheses: everything nothing inside of is read as shouting.
export function maskCodeAndCommands(text: string): string {
    return maskParentheses(maskCodeQuotesAndCommands(text));
}

// The small words a spelled-out acronym may leave out: the "of" in Bureau of Labor Statistics (BLS).
const definitionSkippableWords = new Set([
    'of',
    'and',
    'the',
    'for',
    'to',
    'in',
    'on',
    'a',
    'an',
    'with',
    'by',
    'at',
    'or',
]);

// An acronym in parentheses, alone, with a plural's `s` allowed: `(RAG)`, `(LLMs)`.
const definitionAcronymPattern = /\(\s*([A-Z]{2,})s?\s*\)/g;

/*
 * Whether an acronym's letters are, in order, the initials of the words that end at the parenthesis.
 *
 * The last word must give the last letter, and each letter before it comes from an earlier word, with
 * only skippable small words allowed between two that give letters. A small word may give a letter
 * too, so Department of Energy (`DOE`) reads its `of`. Letters compare without case.
 */
function spellsOutAcronym(acronym: string, words: string[]): boolean {
    const letters = acronym.toLowerCase();
    // Can letters 0 through letterIndex be read from the words, with words[wordIndex] giving the last of them?
    function spellsThrough(letterIndex: number, wordIndex: number): boolean {
        if((words[wordIndex] ?? '').charAt(0).toLowerCase() !== letters.charAt(letterIndex)) return false;
        if(letterIndex === 0) return true;
        for(let previousIndex = wordIndex - 1; previousIndex >= 0; previousIndex--) {
            if(spellsThrough(letterIndex - 1, previousIndex)) return true;
            if(!definitionSkippableWords.has((words[previousIndex] ?? '').toLowerCase())) return false;
        }
        return false;
    }
    return spellsThrough(letters.length - 1, words.length - 1);
}

/*
 * The acronyms a text defines, from a copy with its code, quotes and commands already blanked.
 *
 * A definition is the spelled-out words, then the acronym alone in parentheses: Retrieval Augmented
 * Generation (`RAG`). The words are read back from the parenthesis to the start of the sentence, across
 * line breaks and a comment's gutter, so a definition a comment wrapped still counts. Each part of a
 * hyphenated or slashed word is its own word, so ground-fault circuit interrupter (GFCI) spells GFCI.
 */
function definedAcronymsIn(maskedText: string): Set<string> {
    const definedAcronyms = new Set<string>();
    for(const match of maskedText.matchAll(definitionAcronymPattern)) {
        const acronym = match[1];
        if(acronym === undefined) continue;
        const before = maskedText.slice(0, match.index);
        // The words since the sentence's last break: a stop, a colon, or a bracket
        const words = before.slice(before.search(/[^.!?;:()[\]]*$/)).match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu) ?? [];
        if(spellsOutAcronym(acronym, words)) definedAcronyms.add(acronym);
    }
    return definedAcronyms;
}

/*
 * The acronyms a text spells out once, each of which then passes everywhere in that text, before its
 * definition or after. Exported so a caller that judges one token at a time (a quieted draft, a lint
 * rule) passes the same acronyms findShoutedPassages does. A definition inside code or quotes counts
 * for nothing, since what is masked there is not the writer's prose.
 */
export function findDefinedAcronyms(text: string): Set<string> {
    return definedAcronymsIn(maskCodeQuotesAndCommands(text));
}

/*
 * Find every shouted passage in a body.
 *
 * Reads the masked copy so code is invisible, but reports the original line, which is what the
 * writer needs to see. The whole body is read for definitions first, so an acronym spelled out on
 * its last line passes on its first. `companionDefinitions` are acronyms another text read as one
 * with this one defines, the way a task's title and body count as one text.
 */
export function findShoutedPassages(
    body: string,
    companionDefinitions: ReadonlySet<string> = new Set(),
): ShoutedPassageInterface[] {
    const originalLines = body.split('\n');
    const literalMasked = maskCodeQuotesAndCommands(body);
    const definedAcronyms = new Set([...definedAcronymsIn(literalMasked), ...companionDefinitions]);
    const maskedLines = maskParentheses(literalMasked).split('\n');
    const passages: ShoutedPassageInterface[] = [];

    for(let index = 0; index < maskedLines.length; index++) {
        const maskedLine = maskedLines[index] ?? '';
        const tokens = findUppercaseTokens(maskedLine).filter(function(token) {
            return !definedAcronyms.has(token) && isShoutedToken(token);
        });
        if(tokens.length === 0) continue;
        // A line whose letters are all uppercase, carrying more than one shouted word, is a banner.
        const letters = maskedLine.replace(/[^A-Za-z]/g, '');
        const isBanner = letters.length > 0 && letters === letters.toUpperCase() && tokens.length >= 2;
        passages.push({
            lineNumber: index + 1,
            line: (originalLines[index] ?? '').trim(),
            tokens: [...new Set(tokens)],
            kind: isBanner ? 'Banner' : 'Inline',
        });
    }
    return passages;
}

/*
 * Turn a shouted token down to how it should read in prose.
 *
 * A banner was a heading and stays one, so it takes Title Case. An inline shout drops to lowercase
 * inside its sentence, except at a sentence start where it keeps its capital.
 */
export function quietToken(token: string, isBanner: boolean, atSentenceStart: boolean): string {
    /*
     * A token carrying a digit or an internal hyphen is a compound or an identifier, not a word:
     * `BEN-UNG-00-001` is a product code and `LOAD-BEARING` is one hyphenated adjective. Lowering
     * either by word produces `Ben-UNG-00-001` and `Load-BEARING`, which corrupt a real value and
     * mangle a real word. Leave them for a reader to backtick or rewrite. This is the same line the
     * run rule draws above: an identifier like `BEN-UNG-00-001` is never reported as shouting at all,
     * and a shouted compound like `LOAD-BEARING` is reported but is not this function's to lower.
     */
    if(/[0-9]/.test(token)) return token;
    if(token.includes('-')) return token;

    const lowered = token.toLowerCase();

    /*
     * Only the token that opens a sentence keeps its capital, which is what makes a banner read as
     * sentence case rather than Title Case. Capitalizing every token of a banner was the bug that
     * turned `PDFS EXPORTED FOR KIRK IN FIGMA` into `PDFS Exported For Kirk In Figma`, a different
     * kind of shouting rather than a repair.
     *
     * `isBanner` no longer changes the casing and is kept because a caller may still want to know
     * which kind of passage it is holding.
     */
    if(atSentenceStart) {
        return lowered.charAt(0).toUpperCase() + lowered.slice(1);
    }

    return lowered;
}
