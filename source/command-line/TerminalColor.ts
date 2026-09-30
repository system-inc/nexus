/*
 * Terminal colors, as the escape sequences themselves.
 *
 * A color is `\x1b[` + a code + `m`, and it stays in effect until something
 * resets it, so every helper here closes what it opens. That is the entire
 * mechanism, which is why this is a dozen lines rather than a dependency:
 * nothing here needs to detect a TTY or degrade gracefully, because the CLI
 * only ever writes to a terminal a person is watching.
 *
 * The codes: 30-37 foreground, 90-97 the bright variants, 40-47 background,
 * and 0 resets everything.
 */

const escape = '\x1b[';
const reset = `${escape}0m`;

function colorize(code: number) {
    return (text: string) => `${escape}${code}m${text}${reset}`;
}

export const TerminalColor = {
    red: colorize(31),
    green: colorize(32),
    yellow: colorize(33),
    blue: colorize(34),
    magenta: colorize(35),
    cyan: colorize(36),

    // 90 is "bright black", which every terminal renders as grey. It is the
    // conventional way to say "present but secondary".
    dim: colorize(90),
    brightCyan: colorize(96),
    brightMagenta: colorize(95),
    brightGreen: colorize(92),
    brightBlue: colorize(94),

    onRed: colorize(41),
    onGreen: colorize(42),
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
 * Every color sequence: the ones this file writes, and the same `\x1b[` digits-and-semicolons `m`
 * shape any other program writes. Cursor movement and the other escapes are not colors and are
 * left alone, because nothing here emits them.
 */
// eslint-disable-next-line no-control-regex -- a color sequence begins with the escape character, so matching it is the point
const terminalColorSequencePattern = /\x1b\[[0-9;]*m/g;

// Text as a person sees it, colors removed: for measuring, and for output a program will parse
export function terminalPlainText(text: string): string {
    return text.replace(terminalColorSequencePattern, '');
}

/*
 * How many columns text takes on screen, not counting its color sequences, which occupy none. This
 * is what aligning colored columns needs: a dim value and a plain one of the same visible width
 * differ by a dozen characters in `.length`. Counts code units, so a character outside the basic
 * plane, like most emoji, reads as two.
 */
export function terminalVisibleLength(text: string): number {
    return terminalPlainText(text).length;
}
