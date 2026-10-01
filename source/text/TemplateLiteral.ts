/*
 * Template literal source text.
 *
 * Code generators that embed arbitrary text inside a backtick literal have to escape the three
 * sequences a template literal treats as syntax: the backslash, the backtick, and the `${` that opens
 * a placeholder. The rule lives here once so every generator escapes the same way.
 */

// Escape text so that wrapping it in backticks yields a template literal whose value is the text
// itself. The backslash goes first, so the backslashes added for the others are not doubled. A raw
// carriage return is escaped too, because a template literal normalizes it to a line feed.
export function escapeTemplateLiteralText(text: string): string {
    return text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${').replace(/\r/g, '\\r');
}
