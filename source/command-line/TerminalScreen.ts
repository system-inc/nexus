/*
 * A full-screen terminal view drawn without flicker. Clearing the screen between frames is what flashes, so this never
 * clears after the first frame. It keeps two grids of cells: the frame being drawn, and the frame the terminal shows.
 * A caller draws the next frame into the first, then renders, and rendering writes only the cells that differ from
 * what is on screen, moving the cursor only where a changed cell doesn't follow the last one written. A mostly still
 * view costs a fraction of a full repaint, and the write is wrapped in synchronized output so a terminal that knows it
 * paints the frame at once.
 *
 * A cell holds one grapheme with its style already applied, so comparing two cells is comparing two strings. A wide
 * grapheme, an ideograph or an emoji, takes its cell and the next, which holds nothing of its own while it is covered.
 *
 * Rows and columns count from 1 at the top left, as the terminal counts them. The view writes to the output it is
 * given, which a test gives as a recorder.
 */

// Dependencies - Nexus
import { terminalVisibleLength } from '@nexus/source/command-line/TerminalColor';
import { TerminalControl } from '@nexus/source/command-line/TerminalControl';

// Where a screen writes its frames: standard output, or a recorder in a test.
export interface TerminalScreenOutputInterface {
    write: (text: string) => unknown;
}

// A cell nothing is drawn in.
const blankCell = ' ';

// The cell to the right of a wide grapheme, covered by it.
const coveredCell = '';

// Splits text into graphemes, so a letter with its accents or an emoji joined from several takes one cell.
const graphemeSegmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

function requireSize(name: string, size: number): void {
    if(!Number.isInteger(size) || size < 1) {
        throw new RangeError(`the screen's ${name} is a whole number from 1, not ${String(size)}`);
    }
}

export class TerminalScreen {
    private readonly output: TerminalScreenOutputInterface;
    private columnCount: number;
    private rowCount: number;
    // The frame being drawn, row by row.
    private nextCells: string[];
    // The frame the terminal shows, or undefined before the first render, when what it shows is unknown.
    private shownCells: string[] | undefined;

    constructor(output: TerminalScreenOutputInterface, columns: number, rows: number) {
        requireSize('width', columns);
        requireSize('height', rows);
        this.output = output;
        this.columnCount = columns;
        this.rowCount = rows;
        this.nextCells = new Array<string>(columns * rows).fill(blankCell);
        this.shownCells = undefined;
    }

    get columns(): number {
        return this.columnCount;
    }

    get rows(): number {
        return this.rowCount;
    }

    // Blanks the frame being drawn, for a caller that draws each frame whole.
    clear(): void {
        this.nextCells.fill(blankCell);
    }

    /*
     * Takes a new size, as after the terminal is resized. Both frames are dropped: the next frame starts blank, and the
     * next render clears the screen and writes it whole, since the terminal has rewrapped what it showed.
     */
    resize(columns: number, rows: number): void {
        requireSize('width', columns);
        requireSize('height', rows);
        this.columnCount = columns;
        this.rowCount = rows;
        this.nextCells = new Array<string>(columns * rows).fill(blankCell);
        this.shownCells = undefined;
    }

    /*
     * Draws text into the next frame from a row and column, one grapheme a cell, each with the style applied, such as
     * one of TerminalColor's. The text is plain; a style is how it gets color. What falls outside the screen is cut
     * off, a wide grapheme with no room for its second cell among it. A space is drawn as any grapheme is, so a padded
     * field clears what it covers, and a styled space shows its background, as a highlighted row needs.
     */
    draw(row: number, column: number, text: string, style?: (text: string) => string): void {
        if(text.includes('\x1b')) {
            throw new Error(
                'a screen draws plain text and colors it through the style, not text holding escape sequences',
            );
        }
        if(row < 1 || row > this.rowCount) {
            return;
        }
        let cellColumn = column;
        for(const segment of graphemeSegmenter.segment(text)) {
            const width = terminalVisibleLength(segment.segment);
            if(width === 0) {
                continue;
            }
            if(cellColumn >= 1 && cellColumn + width - 1 <= this.columnCount) {
                this.setCell(row, cellColumn, style === undefined ? segment.segment : style(segment.segment), width);
            }
            cellColumn += width;
        }
    }

    /*
     * Writes the next frame to the output, as only what differs from the frame on screen, inside synchronized output.
     * Writes nothing when nothing differs. The first render after construction or a resize clears the screen first.
     */
    render(): void {
        let text = '';
        const shownCells = this.shownCells ?? new Array<string>(this.nextCells.length).fill(blankCell);
        if(this.shownCells === undefined) {
            text += TerminalControl.eraseDisplay();
        }
        // Where the terminal's cursor is after the last write, so a run of changed cells needs one move.
        let cursorRow = 0;
        let cursorColumn = 0;
        for(const [index, cell] of this.nextCells.entries()) {
            if(cell === shownCells[index]) {
                continue;
            }
            shownCells[index] = cell;
            // A covered cell is drawn by the wide grapheme to its left, which differs too and is written.
            if(cell === coveredCell) {
                continue;
            }
            const row = Math.floor(index / this.columnCount) + 1;
            const column = (index % this.columnCount) + 1;
            if(row !== cursorRow || column !== cursorColumn) {
                text += TerminalControl.moveCursorTo(row, column);
            }
            text += cell;
            cursorRow = row;
            cursorColumn = column + (this.nextCells[index + 1] === coveredCell && column < this.columnCount ? 2 : 1);
        }
        this.shownCells = shownCells;
        if(text !== '') {
            this.output.write(
                `${TerminalControl.beginSynchronizedOutput()}${text}${TerminalControl.endSynchronizedOutput()}`,
            );
        }
    }

    /*
     * Sets one cell of the next frame, and its covered neighbour for a wide grapheme. Drawing over half of a wide
     * grapheme already there blanks its other half, as the terminal does, so no covered cell is left without the
     * grapheme that covers it.
     */
    private setCell(row: number, column: number, cell: string, width: number): void {
        const index = (row - 1) * this.columnCount + (column - 1);
        const lastIndex = index + width - 1;
        if(this.nextCells[index] === coveredCell && column > 1) {
            this.nextCells[index - 1] = blankCell;
        }
        if(column + width - 1 < this.columnCount && this.nextCells[lastIndex + 1] === coveredCell) {
            this.nextCells[lastIndex + 1] = blankCell;
        }
        this.nextCells[index] = cell;
        if(width === 2) {
            this.nextCells[index + 1] = coveredCell;
        }
    }
}
