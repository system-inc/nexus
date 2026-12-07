// Dependencies - Nexus
import { TerminalColor } from '@nexus/source/command-line/TerminalColor';
import { TerminalScreen } from '@nexus/source/command-line/TerminalScreen';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// What one render wrote, with the synchronized-output sequences around it taken off, so a case reads the frame itself.
const synchronizedBegin = '\x1b[?2026h';
const synchronizedEnd = '\x1b[?2026l';

// A screen writing to a recorder, and the writes it has made.
function recordedScreen(columns: number, rows: number): { screen: TerminalScreen; writes: string[] } {
    const writes: string[] = [];
    const screen = new TerminalScreen(
        {
            write: function(text: string): void {
                writes.push(text);
            },
        },
        columns,
        rows,
    );
    return { screen, writes };
}

// The last write, unwrapped from its synchronized output, after checking it was wrapped.
function lastFrame(writes: readonly string[]): string {
    const write = writes.at(-1) ?? '';
    Assert.startsWith(write, synchronizedBegin);
    Assert.endsWith(write, synchronizedEnd);
    return write.slice(synchronizedBegin.length, -synchronizedEnd.length);
}

Test.group('TerminalScreen', function() {
    Test.case('clears the screen on the first render and writes every cell that is not blank', function() {
        const recorded = recordedScreen(4, 2);
        recorded.screen.draw(1, 2, 'ab');
        recorded.screen.render();
        Assert.equal(lastFrame(recorded.writes), '\x1b[2J\x1b[1;2Hab');
    });

    Test.case('writes only the cells that changed, moving the cursor once for each run', function() {
        const recorded = recordedScreen(6, 2);
        recorded.screen.draw(1, 1, 'abcdef');
        recorded.screen.draw(2, 1, 'ghijkl');
        recorded.screen.render();
        recorded.screen.draw(1, 3, 'XY');
        recorded.screen.draw(2, 6, 'Z');
        recorded.screen.render();
        Assert.equal(lastFrame(recorded.writes), '\x1b[1;3HXY\x1b[2;6HZ');
    });

    Test.case('writes nothing when the next frame matches the screen', function() {
        const recorded = recordedScreen(3, 1);
        recorded.screen.draw(1, 1, 'abc');
        recorded.screen.render();
        recorded.screen.clear();
        recorded.screen.draw(1, 1, 'abc');
        recorded.screen.render();
        Assert.count(recorded.writes, 1);
    });

    Test.case('blanks the cells a cleared frame no longer draws', function() {
        const recorded = recordedScreen(3, 1);
        recorded.screen.draw(1, 1, 'abc');
        recorded.screen.render();
        recorded.screen.clear();
        recorded.screen.draw(1, 1, 'a');
        recorded.screen.render();
        Assert.equal(lastFrame(recorded.writes), '\x1b[1;2H  ');
    });

    Test.case('applies the style to each cell, so a changed color alone rewrites the cell', function() {
        const recorded = recordedScreen(2, 1);
        recorded.screen.draw(1, 1, 'ok');
        recorded.screen.render();
        recorded.screen.draw(1, 2, 'k', TerminalColor.red);
        recorded.screen.render();
        Assert.equal(lastFrame(recorded.writes), `\x1b[1;2H${TerminalColor.red('k')}`);
    });

    Test.case('gives a wide grapheme two cells and writes it once, the cursor stepping past both', function() {
        const recorded = recordedScreen(5, 1);
        recorded.screen.draw(1, 1, '漢a');
        recorded.screen.render();
        Assert.equal(lastFrame(recorded.writes), '\x1b[2J\x1b[1;1H漢a');
    });

    Test.table(
        'blanks the other half of a wide grapheme drawn over',
        [
            { name: 'its right half', column: 2, expected: '\x1b[1;1H x' },
            { name: 'its left half', column: 1, expected: '\x1b[1;1Hx ' },
        ],
        function(testContext, row) {
            const recorded = recordedScreen(4, 1);
            recorded.screen.draw(1, 1, '漢');
            recorded.screen.render();
            recorded.screen.draw(1, row.column, 'x');
            recorded.screen.render();
            Assert.equal(lastFrame(recorded.writes), row.expected);
        },
    );

    Test.case('cuts off text past the edges, and a wide grapheme with no room for its second cell', function() {
        const recorded = recordedScreen(3, 2);
        recorded.screen.draw(1, 0, 'abcd');
        recorded.screen.draw(2, 3, '漢');
        recorded.screen.draw(3, 1, 'below');
        recorded.screen.render();
        Assert.equal(lastFrame(recorded.writes), '\x1b[2J\x1b[1;1Hbcd');
    });

    Test.case('clears and writes the whole frame again after a resize', function() {
        const recorded = recordedScreen(2, 1);
        recorded.screen.draw(1, 1, 'ab');
        recorded.screen.render();
        recorded.screen.resize(3, 1);
        recorded.screen.draw(1, 1, 'ab');
        recorded.screen.render();
        Assert.equal(lastFrame(recorded.writes), '\x1b[2J\x1b[1;1Hab');
        Assert.equal([recorded.screen.columns, recorded.screen.rows], [3, 1]);
    });

    Test.case('refuses text holding escape sequences, which would be split across cells', function() {
        const recorded = recordedScreen(4, 1);
        Assert.throws(
            function() {
                recorded.screen.draw(1, 1, TerminalColor.red('x'));
            },
            { message: /a screen draws plain text and colors it through the style/ },
        );
    });

    Test.case('refuses a size below one cell', function() {
        Assert.throws(
            function() {
                recordedScreen(0, 1);
            },
            { name: 'RangeError', message: "the screen's width is a whole number from 1, not 0" },
        );
    });
});
