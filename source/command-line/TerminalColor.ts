/*
 * Terminal colors and text styles, as the escape sequences themselves.
 *
 * A style is `\x1b[` + a code + `m`, and it stays in effect until something ends it. Each style here ends with its own
 * closing code rather than the full reset `0`: a foreground color with `39`, a background with `49`, bold
 * with `22`, italic with `23`, underline with `24`, inverse with `27`. So underline inside red text ends the underline
 * and leaves the red. When the inner style shares the outer one's closing code, as red inside dim does (both are
 * foreground colors, both end with `39`), the outer style opens itself again after every close inside it, and after
 * every full reset a hand-written sequence left there, so the text after the inner span is still dim.
 *
 * That is the entire mechanism, which is why this is a page rather than a dependency: nothing here needs to detect a
 * TTY or degrade gracefully, because the CLI only ever writes to a terminal a person is watching. Node's
 * `util.styleText` closes styles the same way, but takes only the sixteen named colors and drops styling whenever
 * standard output isn't a terminal, which would leave tests reading different text than people do.
 *
 * The codes: 30-37 foreground, 90-97 the bright variants, 40-47 background, `38;5;n` the 256-color palette, and 0
 * resets everything.
 */

const escape = '\x1b[';
const reset = `${escape}0m`;

// Wraps text in a style that opens with one code and closes with another, opening the style again wherever a span
// inside the text closed it, so nesting keeps the outer style.
function styled(openCode: string, closeCode: number) {
    const opening = `${escape}${openCode}m`;
    const closing = `${escape}${closeCode}m`;
    return function(text: string): string {
        const reopened = text.replaceAll(closing, `${closing}${opening}`).replaceAll(reset, `${reset}${opening}`);
        return `${opening}${reopened}${closing}`;
    };
}

function foreground(code: number) {
    return styled(String(code), 39);
}

function background(code: number) {
    return styled(String(code), 49);
}

/*
 * The 256-color palette codes the kingdom's command lines share, named by the color they draw. Codes 16 through 231
 * are a 6 by 6 by 6 color cube and 232 through 255 a grey ramp, so a code names the same color in every terminal that
 * has the palette, which the sixteen basic colors don't: those are whatever the terminal's theme makes them.
 */
export const TerminalPaletteColor = {
    Purple: 134,
    Gold: 220,
    Rose: 212,
    Sky: 117,
    Moss: 108,
} as const;

export const TerminalColor = {
    red: foreground(31),
    green: foreground(32),
    yellow: foreground(33),
    blue: foreground(34),
    magenta: foreground(35),
    cyan: foreground(36),

    // 90 is "bright black", which every terminal renders as grey. It is the
    // conventional way to say "present but secondary".
    dim: foreground(90),
    brightCyan: foreground(96),
    brightMagenta: foreground(95),
    brightGreen: foreground(92),
    brightBlue: foreground(94),

    onRed: background(41),
    onGreen: background(42),

    bold: styled('1', 22),
    italic: styled('3', 23),
    underline: styled('4', 24),
    // Swaps the foreground and background colors, the way a selected row is drawn.
    inverse: styled('7', 27),

    // Text in a color of the 256-color palette, a whole number from 0 to 255, usually one of TerminalPaletteColor.
    palette: function(code: number, text: string): string {
        if(!Number.isInteger(code) || code < 0 || code > 255) {
            throw new RangeError(`a terminal palette color is a whole number from 0 to 255, not ${String(code)}`);
        }
        return styled(`38;5;${String(code)}`, 39)(text);
    },
} as const;

/**
 * The raw sequences, for the places that open a color in one string and close
 * it in another rather than wrapping a single value.
 */
export const TerminalColorCode = {
    reset,
    red: `${escape}31m`,
    green: `${escape}32m`,
    yellow: `${escape}33m`,
    dim: `${escape}90m`,
} as const;

/*
 * The three shapes of terminal control sequence ECMA-48 gives, each opened by the escape character or by the one C1
 * control that stands for the escape and the character after it.
 *
 * A string sequence runs to its end, the bell or the string terminator (`\x1b\\` or `\x9c`): an operating system
 * command (`\x1b]`), as a window's title or a link, and the device control, start of string, privacy and application
 * strings (`\x1bP`, `\x1bX`, `\x1b^`, `\x1b_`).
 */
// eslint-disable-next-line no-control-regex -- a sequence begins with the escape character, so matching it is the point
const terminalStringSequencePattern = /(?:\x1b[\]PX^_]|[\x90\x98\x9d-\x9f])[^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)/;

/*
 * A control sequence (`\x1b[`), the shape of every color and style this file writes and every cursor move and erase
 * TerminalControl writes: parameter bytes from `0` to `?`, intermediate bytes from space to `/`, then one final byte
 * from `@` to `~`.
 */
// eslint-disable-next-line no-control-regex -- a sequence begins with the escape character, so matching it is the point
const terminalControlSequencePattern = /(?:\x1b\[|\x9b)[\x30-\x3f]*[\x20-\x2f]*[\x40-\x7e]/;

// Any other escape: intermediate bytes, then one final byte from `0` to `~`, as `\x1b(B` picks a character set and
// `\x1b7` saves the cursor.
// eslint-disable-next-line no-control-regex -- a sequence begins with the escape character, so matching it is the point
const terminalEscapeSequencePattern = /\x1b[\x20-\x2f]*[\x30-\x7e]/;

/*
 * Every terminal control sequence, as util.stripVTControlCharacters finds them, read by the shapes above rather than by
 * Node's list of letters: Node's pattern leaves the text of a device control or an application string behind, and
 * reads `\x1b7m` as one sequence, taking the letter after a saved cursor with it. A string sequence is tried first and
 * a control sequence second, so neither is taken for the two-byte escape that opens it.
 */
const terminalSequencePattern = new RegExp(
    [terminalStringSequencePattern, terminalControlSequencePattern, terminalEscapeSequencePattern]
        .map(function(pattern) {
            return pattern.source;
        })
        .join('|'),
    'g',
);

/*
 * Text as a person reads it, every terminal control sequence removed: colors and styles, cursor moves and erases,
 * titles and links, whatever program wrote them. For measuring, and for output a program will parse. Control
 * characters standing alone, as a tab, a line feed or a carriage return, are text and stay.
 */
export function terminalPlainText(text: string): string {
    return text.replace(terminalSequencePattern, '');
}

// Splits text into what a reader sees as single characters: a letter with its accents, an emoji joined from several.
const graphemeSegmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

/*
 * Characters a terminal draws in no column: control characters, combining marks standing alone, and the invisible
 * format characters (zero-width space and joiner, variation selectors, the soft hyphen).
 */
const zeroWidthPattern = /^[\p{Cc}\p{Mn}\p{Me}\p{Default_Ignorable_Code_Point}]/u;

// The variation selector `U+FE0F`, which asks for an emoji's picture rather than its text form. Built from its code
// point because written as itself it can't be seen.
const pictureSelector = String.fromCodePoint(0xfe0f);

/*
 * An emoji drawn as a picture: one whose default is the picture, or any emoji asked for as a picture with the picture
 * selector, as a keycap or a warning sign followed by it is. Terminals give a picture two columns.
 */
const emojiPresentationPattern = new RegExp(`\\p{Emoji_Presentation}|\\p{Emoji}${pictureSelector}`, 'u');

/*
 * The Wide and Fullwidth code points of Unicode's East Asian Width, its annex 11, as inclusive ranges in order: Hangul,
 * the CJK ideographs, kana, fullwidth forms. Terminals draw these in two columns. The Ambiguous ones, box drawing
 * and `·` and `…` among them, are left at one column, as terminals set for Western text draw them.
 */
const wideCodePointRanges: readonly (readonly [number, number])[] = [
    [0x1100, 0x115f],
    [0x2329, 0x232a],
    [0x2e80, 0x303e],
    [0x3041, 0x3247],
    [0x3250, 0x4dbf],
    [0x4e00, 0xa4c6],
    [0xa960, 0xa97c],
    [0xac00, 0xd7a3],
    [0xf900, 0xfaff],
    [0xfe10, 0xfe19],
    [0xfe30, 0xfe6b],
    [0xff01, 0xff60],
    [0xffe0, 0xffe6],
    [0x1b000, 0x1b2ff],
    [0x1f200, 0x1f251],
    [0x20000, 0x3fffd],
];

function isWideCodePoint(codePoint: number): boolean {
    return wideCodePointRanges.some(function(range) {
        return codePoint >= range[0] && codePoint <= range[1];
    });
}

// How many columns a terminal gives one grapheme: none, one, or two.
function graphemeColumns(grapheme: string): number {
    if(emojiPresentationPattern.test(grapheme)) {
        return 2;
    }
    if(zeroWidthPattern.test(grapheme)) {
        return 0;
    }
    const codePoint = grapheme.codePointAt(0);
    return codePoint !== undefined && isWideCodePoint(codePoint) ? 2 : 1;
}

/*
 * How many columns text takes on screen, as a terminal draws it, so colored and plain columns align: control sequences
 * take none, a character with its combining accents takes one, an emoji or an East Asian wide character takes two,
 * and an emoji joined from several (a family, a flag, a keycap) is still one picture of two columns. Plain text in
 * the basic Latin letters measures its length.
 */
export function terminalVisibleLength(text: string): number {
    let columns = 0;
    for(const segment of graphemeSegmenter.segment(terminalPlainText(text))) {
        columns += graphemeColumns(segment.segment);
    }
    return columns;
}
