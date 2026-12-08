/*
 * Editing one line at a terminal in raw mode, key by key, with the lines entered before it to recall:
 * `createStandardInputLineEditor` reads each event readStandardInputEvents answers into a line and its cursor, and
 * `standardInputLineFrame` answers the text that draws them, so both are proven here without a terminal. Prompt's chat
 * is what reads a terminal with them.
 *
 * Left and Right move the cursor a character at a time, Home and End (and Control+A and Control+E, which terminals on a
 * Mac send for them) to either end, Backspace takes the character before it and Delete the one after. A character is
 * what a reader sees as one, so an emoji joined from several code points moves and goes as one. Up and Down step
 * through the lines entered before, newest first, and Down past the newest brings back the line being typed.
 */

// Dependencies - Nexus
import { terminalVisibleLength } from '@nexus/source/command-line/TerminalColor';
import { TerminalControl } from '@nexus/source/command-line/TerminalControl';
import type {
    StandardInputEventType,
    StandardInputKeyType,
} from '@nexus/source/system/standard-streams/StandardInputEvents';

/*
 * What a key did to the line:
 * - Editing: the line is still being typed, changed or not.
 * - Entered: Enter finished it.
 * - Ended: Control+D on an empty line, the terminal's way to end its input.
 * - Interrupted: Control+C, which raw mode hands over as a key rather than as `SIGINT`.
 */
export type StandardInputLineEditOutcomeType = 'Editing' | 'Entered' | 'Ended' | 'Interrupted';

export interface StandardInputLineInterface {
    readonly text: string;
    // Where the cursor stands, as an offset into the text, always between two characters.
    readonly cursor: number;
}

export interface StandardInputLineEditorInterface {
    // The line as it stands.
    readonly line: () => StandardInputLineInterface;
    // Applies one event to the line, and answers what it did.
    readonly handle: (event: StandardInputEventType) => StandardInputLineEditOutcomeType;
}

export interface StandardInputLineFrameOptionsInterface {
    // Written before the line; its color and style sequences take no columns.
    readonly prompt: string;
    readonly line: StandardInputLineInterface;
    // The terminal's width in columns.
    readonly columns: number;
    // The row, counted from the prompt's own, that the last frame left the cursor on, or 0 for the first frame.
    readonly previousCursorRow: number;
    // Leaves the cursor at the start of the row after the line, as Enter does, rather than at the line's cursor.
    readonly finished: boolean;
}

export interface StandardInputLineFrameInterface {
    // What to write.
    readonly text: string;
    // The row, counted from the prompt's own, the frame leaves the cursor on, for the next frame to start from.
    readonly cursorRow: number;
}

// Splits text into what a reader sees as single characters: a letter with its accents, an emoji joined from several.
const graphemeSegmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

// The offset of the character boundary before the cursor, or 0 at the start.
function previousBoundary(text: string, cursor: number): number {
    if(cursor === 0) {
        return 0;
    }
    return graphemeSegmenter.segment(text).containing(cursor - 1)?.index ?? 0;
}

// The offset of the character boundary after the cursor, or the text's length at its end.
function nextBoundary(text: string, cursor: number): number {
    const segment = graphemeSegmenter.segment(text).containing(cursor);
    return segment === undefined ? text.length : segment.index + segment.segment.length;
}

// One edit: the line it makes of the line before it.
type LineEditType = (line: StandardInputLineInterface) => StandardInputLineInterface;

function moveToStart(line: StandardInputLineInterface): StandardInputLineInterface {
    return { text: line.text, cursor: 0 };
}

function moveToEnd(line: StandardInputLineInterface): StandardInputLineInterface {
    return { text: line.text, cursor: line.text.length };
}

function deleteForward(line: StandardInputLineInterface): StandardInputLineInterface {
    return {
        text: line.text.slice(0, line.cursor) + line.text.slice(nextBoundary(line.text, line.cursor)),
        cursor: line.cursor,
    };
}

// The edit each key that edits makes, by the key's name.
const keyEdits: ReadonlyMap<StandardInputKeyType, LineEditType> = new Map<StandardInputKeyType, LineEditType>([
    [
        'Left',
        function(line) {
            return { text: line.text, cursor: previousBoundary(line.text, line.cursor) };
        },
    ],
    [
        'Right',
        function(line) {
            return { text: line.text, cursor: nextBoundary(line.text, line.cursor) };
        },
    ],
    ['Home', moveToStart],
    ['End', moveToEnd],
    [
        'Backspace',
        function(line) {
            const start = previousBoundary(line.text, line.cursor);
            return { text: line.text.slice(0, start) + line.text.slice(line.cursor), cursor: start };
        },
    ],
    ['Delete', deleteForward],
]);

// The edit Control with a letter makes, for the letters a terminal on a Mac sends for Home and End.
const controlEdits: ReadonlyMap<string, LineEditType> = new Map([
    ['a', moveToStart],
    ['e', moveToEnd],
]);

/**
 * An editor for one line, which starts empty, with the lines entered before it, oldest first, to recall. The lines
 * are read, never changed: a recalled line edited and entered is a new line.
 *
 * @example
 * const editor = createStandardInputLineEditor(history);
 * for await(const event of readStandardInputEvents()) {
 *     if(editor.handle(event) === 'Entered') break;
 * }
 */
export function createStandardInputLineEditor(history: readonly string[]): StandardInputLineEditorInterface {
    let line: StandardInputLineInterface = { text: '', cursor: 0 };
    // Which line of the history is showing: history.length is the line being typed, kept in draft while another shows.
    let historyIndex = history.length;
    let draft = '';

    // Shows a line of the history, or the draft past its newest, with the cursor at its end.
    function recall(index: number): void {
        if(historyIndex === history.length) {
            draft = line.text;
        }
        historyIndex = index;
        line = moveToEnd({ text: history[index] ?? draft, cursor: 0 });
    }

    // What Control with a letter does: Control+C interrupts, Control+D ends an empty line and deletes forward in one
    // with text, and the rest edit by controlEdits or do nothing.
    function handleControl(letter: string | undefined): StandardInputLineEditOutcomeType {
        if(letter === 'c') {
            return 'Interrupted';
        }
        if(letter === 'd') {
            if(line.text === '') {
                return 'Ended';
            }
            line = deleteForward(line);
            return 'Editing';
        }
        const edit = letter === undefined ? undefined : controlEdits.get(letter);
        if(edit !== undefined) {
            line = edit(line);
        }
        return 'Editing';
    }

    return {
        line: function() {
            return line;
        },
        handle: function(event) {
            if(event.kind !== 'Key') {
                return 'Editing';
            }
            if(event.modifierKeys.control && !event.modifierKeys.alt && !event.modifierKeys.meta) {
                return handleControl(event.key === 'Character' ? event.character : undefined);
            }
            if(event.key === 'Enter') {
                return 'Entered';
            }
            if(event.key === 'Up' && historyIndex > 0) {
                recall(historyIndex - 1);
            }
            if(event.key === 'Down' && historyIndex < history.length) {
                recall(historyIndex + 1);
            }
            const edit = keyEdits.get(event.key);
            if(edit !== undefined) {
                line = edit(line);
            }
            // A key that types, without Alt or a Super key, which name shortcuts rather than text.
            else if(event.character !== undefined && !event.modifierKeys.alt && !event.modifierKeys.meta) {
                line = {
                    text: line.text.slice(0, line.cursor) + event.character + line.text.slice(line.cursor),
                    cursor: line.cursor + event.character.length,
                };
            }
            return 'Editing';
        },
    };
}

/*
 * The text that draws the prompt and the line in place of the last frame, and leaves the cursor where the line's is.
 * It goes back up to the prompt's row, clears to the end of the screen, writes the prompt and the line, and moves back
 * to the cursor. A line wider than the terminal wraps onto the rows below, so where the cursor ends up is worked out
 * from the columns each character takes.
 *
 * A terminal that writes into its last column holds the cursor there until the next character, rather than moving to
 * the next row, so a line that fills its last row exactly is followed by a move to the next row, which puts the cursor
 * where the counting expects it.
 */
export function standardInputLineFrame(
    options: StandardInputLineFrameOptionsInterface,
): StandardInputLineFrameInterface {
    const columns = Math.max(1, options.columns);
    const promptColumns = terminalVisibleLength(options.prompt);
    const endColumns = promptColumns + terminalVisibleLength(options.line.text);
    const cursorColumns = promptColumns + terminalVisibleLength(options.line.text.slice(0, options.line.cursor));
    const drawn = [
        TerminalControl.moveCursorUp(options.previousCursorRow),
        '\r',
        TerminalControl.eraseToEndOfDisplay(),
        options.prompt,
        options.line.text,
    ].join('');
    const endRow = Math.floor(endColumns / columns);
    const filledExactly = endColumns > 0 && endColumns % columns === 0;
    if(options.finished) {
        // A carriage return and a line feed reach the next row from the last column too, the held cursor included,
        // which is the row endRow already counts for a line that filled its last one exactly.
        return { text: `${drawn}\r\n`, cursorRow: filledExactly ? endRow : endRow + 1 };
    }
    const cursorRow = Math.floor(cursorColumns / columns);
    return {
        text:
            drawn +
            (filledExactly ? '\r\n' : '') +
            TerminalControl.moveCursorUp(endRow - cursorRow) +
            TerminalControl.moveCursorToColumn((cursorColumns % columns) + 1),
        cursorRow,
    };
}
