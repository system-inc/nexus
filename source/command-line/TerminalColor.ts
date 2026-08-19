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
