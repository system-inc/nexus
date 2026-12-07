/*
 * Terminal control: the escape sequences that move the cursor, clear the screen, and switch the screen's modes, as
 * text. Each answers its sequence and writes nothing, so a caller gathers a frame's moves and text into one string
 * and writes it once, and a test reads the string.
 *
 * Every sequence here is a control sequence, `\x1b[` followed by its parameters and a final letter. Rows and columns
 * count from 1 at the top left, as terminals count them. Node's `readline.cursorTo` and `readline.moveCursor` write
 * some of these straight to a stream; the cursor's visibility, the alternate screen and synchronized output have no
 * home there.
 */

const controlSequenceIntroducer = '\x1b[';

// A count of rows or columns to move: a whole number, zero or more.
function requireCount(name: string, count: number): void {
    if(!Number.isInteger(count) || count < 0) {
        throw new RangeError(`${name} moves a whole number of cells, zero or more, not ${String(count)}`);
    }
}

// A row or column on screen: a whole number from 1.
function requirePosition(name: string, position: number): void {
    if(!Number.isInteger(position) || position < 1) {
        throw new RangeError(`${name} is a whole number from 1, not ${String(position)}`);
    }
}

/*
 * A relative move by count cells in the direction the final letter names. A move of zero answers nothing, because
 * terminals read a count of 0 as 1 and would move the cursor anyway.
 */
function moveBy(name: string, count: number, finalLetter: string): string {
    requireCount(name, count);
    return count === 0 ? '' : `${controlSequenceIntroducer}${String(count)}${finalLetter}`;
}

export const TerminalControl = {
    hideCursor: function(): string {
        return `${controlSequenceIntroducer}?25l`;
    },
    showCursor: function(): string {
        return `${controlSequenceIntroducer}?25h`;
    },

    /*
     * The alternate screen: a second screen with no scrollback, which a full-screen view draws on so that leaving it
     * puts back the shell's screen as it was. This is mode 1049, which also saves the cursor on entering and restores
     * it on leaving; the older mode 47 does neither.
     */
    enterAlternateScreen: function(): string {
        return `${controlSequenceIntroducer}?1049h`;
    },
    leaveAlternateScreen: function(): string {
        return `${controlSequenceIntroducer}?1049l`;
    },

    /*
     * Synchronized output, mode 2026: a terminal that knows it holds what arrives between the beginning and the end and
     * paints it at once, so a frame drawn in many writes never shows half drawn. A terminal that doesn't know the mode
     * ignores both sequences.
     */
    beginSynchronizedOutput: function(): string {
        return `${controlSequenceIntroducer}?2026h`;
    },
    endSynchronizedOutput: function(): string {
        return `${controlSequenceIntroducer}?2026l`;
    },

    // Clears the whole line the cursor is on, leaving the cursor where it is.
    eraseLine: function(): string {
        return `${controlSequenceIntroducer}2K`;
    },
    // Clears from the cursor to the end of its line, as a line redrawn shorter than before needs.
    eraseToEndOfLine: function(): string {
        return `${controlSequenceIntroducer}K`;
    },
    // Clears the whole screen, leaving the cursor where it is and the scrollback alone.
    eraseDisplay: function(): string {
        return `${controlSequenceIntroducer}2J`;
    },
    // Clears from the cursor to the end of the screen.
    eraseToEndOfDisplay: function(): string {
        return `${controlSequenceIntroducer}J`;
    },

    // Moves the cursor to a row and column, both counted from 1 at the top left.
    moveCursorTo: function(row: number, column: number): string {
        requirePosition('the row', row);
        requirePosition('the column', column);
        return `${controlSequenceIntroducer}${String(row)};${String(column)}H`;
    },
    // Moves the cursor to a column of the line it is on, counted from 1.
    moveCursorToColumn: function(column: number): string {
        requirePosition('the column', column);
        return `${controlSequenceIntroducer}${String(column)}G`;
    },
    moveCursorUp: function(count: number): string {
        return moveBy('moveCursorUp', count, 'A');
    },
    moveCursorDown: function(count: number): string {
        return moveBy('moveCursorDown', count, 'B');
    },
    moveCursorRight: function(count: number): string {
        return moveBy('moveCursorRight', count, 'C');
    },
    moveCursorLeft: function(count: number): string {
        return moveBy('moveCursorLeft', count, 'D');
    },
} as const;
