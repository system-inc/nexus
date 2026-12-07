// Dependencies - Nexus
import { TerminalControl } from '@nexus/source/command-line/TerminalControl';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('TerminalControl', function() {
    Test.table(
        'answers each fixed sequence',
        [
            { name: 'hide the cursor', sequence: TerminalControl.hideCursor(), expected: '\x1b[?25l' },
            { name: 'show the cursor', sequence: TerminalControl.showCursor(), expected: '\x1b[?25h' },
            {
                name: 'enter the alternate screen',
                sequence: TerminalControl.enterAlternateScreen(),
                expected: '\x1b[?1049h',
            },
            {
                name: 'leave the alternate screen',
                sequence: TerminalControl.leaveAlternateScreen(),
                expected: '\x1b[?1049l',
            },
            {
                name: 'begin synchronized output',
                sequence: TerminalControl.beginSynchronizedOutput(),
                expected: '\x1b[?2026h',
            },
            {
                name: 'end synchronized output',
                sequence: TerminalControl.endSynchronizedOutput(),
                expected: '\x1b[?2026l',
            },
            { name: 'erase the line', sequence: TerminalControl.eraseLine(), expected: '\x1b[2K' },
            { name: 'erase to the end of the line', sequence: TerminalControl.eraseToEndOfLine(), expected: '\x1b[K' },
            { name: 'erase the display', sequence: TerminalControl.eraseDisplay(), expected: '\x1b[2J' },
            {
                name: 'erase to the end of the display',
                sequence: TerminalControl.eraseToEndOfDisplay(),
                expected: '\x1b[J',
            },
        ],
        function(testContext, row) {
            Assert.equal(row.sequence, row.expected);
        },
    );

    Test.case('moves the cursor to a row and column counted from 1', function() {
        Assert.equal(TerminalControl.moveCursorTo(3, 12), '\x1b[3;12H');
        Assert.equal(TerminalControl.moveCursorToColumn(1), '\x1b[1G');
    });

    Test.table(
        'moves the cursor by a count in each direction',
        [
            { name: 'up', sequence: TerminalControl.moveCursorUp(2), expected: '\x1b[2A' },
            { name: 'down', sequence: TerminalControl.moveCursorDown(1), expected: '\x1b[1B' },
            { name: 'right', sequence: TerminalControl.moveCursorRight(4), expected: '\x1b[4C' },
            { name: 'left', sequence: TerminalControl.moveCursorLeft(5), expected: '\x1b[5D' },
        ],
        function(testContext, row) {
            Assert.equal(row.sequence, row.expected);
        },
    );

    Test.case('answers nothing for a move of zero, which a terminal would read as a move of one', function() {
        Assert.equal(TerminalControl.moveCursorUp(0), '');
        Assert.equal(TerminalControl.moveCursorLeft(0), '');
    });

    Test.case('refuses a negative or fractional move', function() {
        Assert.throws(
            function() {
                TerminalControl.moveCursorDown(-1);
            },
            { name: 'RangeError', message: /moveCursorDown moves a whole number of cells, zero or more, not -1/ },
        );
        Assert.throws(
            function() {
                TerminalControl.moveCursorRight(1.5);
            },
            { name: 'RangeError' },
        );
    });

    Test.case('refuses a row or column before the first', function() {
        Assert.throws(
            function() {
                TerminalControl.moveCursorTo(0, 1);
            },
            { name: 'RangeError', message: /the row is a whole number from 1, not 0/ },
        );
        Assert.throws(
            function() {
                TerminalControl.moveCursorToColumn(0);
            },
            { name: 'RangeError', message: /the column is a whole number from 1, not 0/ },
        );
    });
});
