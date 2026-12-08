// Holds the line editor to what each key does to the line and its cursor, and the frame to what it writes, with keys
// read from the text a terminal sends for them, as parseStandardInput reads it.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { parseStandardInput } from '@nexus/source/system/standard-streams/StandardInputEvents';
import type {
    StandardInputLineEditorInterface,
    StandardInputLineEditOutcomeType,
} from '@nexus/source/system/standard-streams/StandardInputLineEditor';
import {
    createStandardInputLineEditor,
    standardInputLineFrame,
} from '@nexus/source/system/standard-streams/StandardInputLineEditor';
import { Test } from '@nexus/source/testing/Test';

// What a terminal sends for each key the cases press.
const keys = {
    left: '\x1b[D',
    right: '\x1b[C',
    up: '\x1b[A',
    down: '\x1b[B',
    home: '\x1b[H',
    end: '\x1b[F',
    delete: '\x1b[3~',
    backspace: '\x7f',
    enter: '\r',
    controlA: '\x01',
    controlC: '\x03',
    controlD: '\x04',
    controlE: '\x05',
} as const;

// Hands the editor every event in the text, and answers what each did.
function press(editor: StandardInputLineEditorInterface, text: string): StandardInputLineEditOutcomeType[] {
    return parseStandardInput(text, { mouse: false }).map(function(event) {
        return editor.handle(event);
    });
}

// The line with a bar where the cursor stands, so a case reads both at once.
function shown(editor: StandardInputLineEditorInterface): string {
    const line = editor.line();
    return `${line.text.slice(0, line.cursor)}|${line.text.slice(line.cursor)}`;
}

Test.group('createStandardInputLineEditor', function() {
    Test.case('types each character at the cursor', function() {
        const editor = createStandardInputLineEditor([]);

        press(editor, `helo${keys.left}l`);

        Assert.equal(shown(editor), 'hell|o');
    });

    Test.case('moves left, right, home and end, and stays inside the line', function() {
        const editor = createStandardInputLineEditor([]);
        press(editor, 'abc');

        press(editor, keys.left + keys.left + keys.left + keys.left);
        Assert.equal(shown(editor), '|abc', 'left stops at the start');
        press(editor, keys.right);
        Assert.equal(shown(editor), 'a|bc');
        press(editor, keys.end + keys.right);
        Assert.equal(shown(editor), 'abc|', 'right stops at the end');
        press(editor, keys.home);
        Assert.equal(shown(editor), '|abc');
        press(editor, keys.controlE);
        Assert.equal(shown(editor), 'abc|', 'Control+E is End');
        press(editor, keys.controlA);
        Assert.equal(shown(editor), '|abc', 'Control+A is Home');
    });

    Test.case('backspace takes the character before the cursor, delete the one after', function() {
        const editor = createStandardInputLineEditor([]);
        press(editor, `abcd${keys.left}${keys.left}`);

        press(editor, keys.backspace);
        Assert.equal(shown(editor), 'a|cd');
        press(editor, keys.delete);
        Assert.equal(shown(editor), 'a|d');
        press(editor, keys.home + keys.backspace + keys.end + keys.delete);
        Assert.equal(shown(editor), 'ad|', 'neither does anything at its edge of the line');
    });

    Test.case('moves and deletes a character of several code points as one', function() {
        const family = '👨‍👩‍👧';
        const editor = createStandardInputLineEditor([]);
        press(editor, `a${family}b${keys.left}${keys.left}`);

        Assert.equal(shown(editor), 'a|👨‍👩‍👧b');
        press(editor, keys.delete);
        Assert.equal(shown(editor), 'a|b');
    });

    Test.case('answers Entered for Enter, and Editing for every other key that edits', function() {
        const editor = createStandardInputLineEditor([]);

        Assert.equal(press(editor, `hi${keys.left}${keys.enter}`), ['Editing', 'Editing', 'Editing', 'Entered']);
        Assert.equal(editor.line().text, 'hi');
    });

    Test.case('answers Interrupted for Control+C, whatever the line holds', function() {
        const editor = createStandardInputLineEditor([]);

        Assert.equal(press(editor, `draft${keys.controlC}`).at(-1), 'Interrupted');
    });

    Test.case('Control+D ends an empty line, and deletes forward in one with text', function() {
        const editor = createStandardInputLineEditor([]);
        press(editor, `ab${keys.home}`);

        Assert.equal(press(editor, keys.controlD), ['Editing']);
        Assert.equal(shown(editor), '|b');
        press(editor, keys.delete);
        Assert.equal(press(editor, keys.controlD), ['Ended']);
    });

    Test.case('ignores keys it has no edit for, and control and alt with a character', function() {
        const editor = createStandardInputLineEditor([]);
        press(editor, 'ab');

        // Tab, F5, Page Up, Alt+x, Control+W.
        press(editor, '\t\x1b[15~\x1b[5~\x1bx\x17');

        Assert.equal(shown(editor), 'ab|');
    });

    Test.case('up recalls the lines entered before, newest first, and down comes back to the draft', function() {
        const editor = createStandardInputLineEditor(['first', 'second']);
        press(editor, 'dra');

        press(editor, keys.up);
        Assert.equal(shown(editor), 'second|');
        press(editor, keys.up + keys.up);
        Assert.equal(shown(editor), 'first|', 'up stops at the oldest');
        press(editor, keys.down);
        Assert.equal(shown(editor), 'second|');
        press(editor, keys.down);
        Assert.equal(shown(editor), 'dra|', 'the draft, as it was left');
        press(editor, keys.down);
        Assert.equal(shown(editor), 'dra|', 'down stops at the draft');
    });

    Test.case('a recalled line is edited and entered as a new one', function() {
        const editor = createStandardInputLineEditor(['hello']);

        press(editor, `${keys.up}!${keys.enter}`);

        Assert.equal(editor.line().text, 'hello!');
    });
});

Test.group('standardInputLineFrame', function() {
    Test.case('writes the prompt and the line, then puts the cursor back at its column', function() {
        const frame = standardInputLineFrame({
            prompt: '\x1b[36m›\x1b[0m ',
            line: { text: 'hello', cursor: 2 },
            columns: 80,
            previousCursorRow: 0,
            finished: false,
        });

        Assert.equal(frame.text, '\r\x1b[J\x1b[36m›\x1b[0m hello\x1b[5G');
        Assert.equal(frame.cursorRow, 0);
    });

    Test.case('wraps a line past the width, and goes back up to the row the cursor is on', function() {
        const frame = standardInputLineFrame({
            prompt: '> ',
            line: { text: 'abcdefghijkl', cursor: 3 },
            columns: 10,
            previousCursorRow: 0,
            finished: false,
        });

        // Prompt and line take 14 columns: the end is on row 1, column 4; the cursor on row 0, column 5.
        Assert.equal(frame.text, '\r\x1b[J> abcdefghijkl\x1b[1A\x1b[6G');
        Assert.equal(frame.cursorRow, 0);
    });

    Test.case('starts from the row the last frame left the cursor on', function() {
        const frame = standardInputLineFrame({
            prompt: '> ',
            line: { text: 'abcdefghijkl', cursor: 12 },
            columns: 10,
            previousCursorRow: 1,
            finished: false,
        });

        Assert.equal(frame.text, '\x1b[1A\r\x1b[J> abcdefghijkl\x1b[5G');
        Assert.equal(frame.cursorRow, 1);
    });

    Test.case('moves to a new row when the line fills its last one exactly', function() {
        const frame = standardInputLineFrame({
            prompt: '> ',
            line: { text: 'abcdefgh', cursor: 8 },
            columns: 10,
            previousCursorRow: 0,
            finished: false,
        });

        Assert.equal(frame.text, '\r\x1b[J> abcdefgh\r\n\x1b[1G');
        Assert.equal(frame.cursorRow, 1);
    });

    Test.case('counts a wide character as two columns', function() {
        const frame = standardInputLineFrame({
            prompt: '',
            line: { text: '日本', cursor: 1 },
            columns: 80,
            previousCursorRow: 0,
            finished: false,
        });

        Assert.equal(frame.text.endsWith('\x1b[3G'), true);
    });

    Test.case('a finished frame leaves the cursor at the start of the row after the line', function() {
        const frame = standardInputLineFrame({
            prompt: '> ',
            line: { text: 'abc', cursor: 1 },
            columns: 80,
            previousCursorRow: 0,
            finished: true,
        });

        Assert.equal(frame.text, '\r\x1b[J> abc\r\n');
    });
});
