// Dependencies - Nexus
import {
    TerminalColor,
    TerminalPaletteColor,
    terminalPlainText,
    terminalVisibleLength,
} from '@nexus/source/command-line/TerminalColor';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// The invisible characters the width rows hold, by name, since written as themselves they can't be seen.
const combiningAcuteAccent = String.fromCodePoint(0x301);
const combiningKeycap = String.fromCodePoint(0x20e3);
const pictureSelector = String.fromCodePoint(0xfe0f);
const zeroWidthJoiner = String.fromCodePoint(0x200d);
const zeroWidthSpace = String.fromCodePoint(0x200b);

Test.group('TerminalColor', function() {
    Test.case('closes a color with the foreground close, not the full reset', function() {
        Assert.equal(TerminalColor.red('down'), '\x1b[31mdown\x1b[39m');
    });

    Test.table(
        'closes each style with its own code',
        [
            { name: 'bold', style: TerminalColor.bold, expected: '\x1b[1mword\x1b[22m' },
            { name: 'italic', style: TerminalColor.italic, expected: '\x1b[3mword\x1b[23m' },
            { name: 'underline', style: TerminalColor.underline, expected: '\x1b[4mword\x1b[24m' },
            { name: 'inverse', style: TerminalColor.inverse, expected: '\x1b[7mword\x1b[27m' },
            { name: 'background', style: TerminalColor.onRed, expected: '\x1b[41mword\x1b[49m' },
        ],
        function(testContext, row) {
            Assert.equal(row.style('word'), row.expected);
        },
    );

    Test.case('keeps the outer color after a color nested inside it', function() {
        const nested = TerminalColor.dim(`a ${TerminalColor.red('b')} c`);
        Assert.equal(nested, '\x1b[90ma \x1b[31mb\x1b[39m\x1b[90m c\x1b[39m');
    });

    Test.case('keeps the outer style after a style of another kind nested inside it', function() {
        const nested = TerminalColor.red(`a ${TerminalColor.underline('b')} c`);
        Assert.equal(nested, '\x1b[31ma \x1b[4mb\x1b[24m c\x1b[39m');
    });

    Test.case('keeps bold after a bold span nested deeper inside it, though both close with the same code', function() {
        const nested = TerminalColor.bold(`a ${TerminalColor.italic(TerminalColor.bold('b'))} c`);
        Assert.endsWith(nested, '\x1b[22m\x1b[1m\x1b[23m c\x1b[22m');
    });

    Test.case('opens the outer style again after a full reset written by hand inside it', function() {
        const nested = TerminalColor.dim('a \x1b[35mb\x1b[0m c');
        Assert.equal(nested, '\x1b[90ma \x1b[35mb\x1b[0m\x1b[90m c\x1b[39m');
    });

    Test.case('draws a palette color with the 256-color sequence', function() {
        Assert.equal(TerminalColor.palette(TerminalPaletteColor.Purple, 'ahra'), '\x1b[38;5;134mahra\x1b[39m');
        Assert.equal(TerminalColor.palette(0, 'black'), '\x1b[38;5;0mblack\x1b[39m');
    });

    Test.table(
        'refuses a palette code outside the palette',
        [
            { name: 'past the end', code: 256 },
            { name: 'below the start', code: -1 },
            { name: 'a fraction', code: 1.5 },
        ],
        function(testContext, row) {
            Assert.throws(
                function() {
                    TerminalColor.palette(row.code, 'text');
                },
                { name: 'RangeError', message: /a whole number from 0 to 255/ },
            );
        },
    );
});

Test.group('terminalPlainText', function() {
    Test.case('removes styles and palette colors and keeps the text', function() {
        const styled = TerminalColor.bold(`${TerminalColor.palette(TerminalPaletteColor.Gold, 'gold')} and plain`);
        Assert.equal(terminalPlainText(styled), 'gold and plain');
    });
});

Test.group('terminalVisibleLength', function() {
    Test.table(
        'counts the columns a terminal draws',
        [
            { name: 'plain Latin text', text: 'port 3', columns: 6 },
            { name: 'box drawing and other ambiguous symbols', text: '╭─● · …█', columns: 8 },
            { name: 'an accent composed from a combining mark', text: `cafe${combiningAcuteAccent}`, columns: 4 },
            { name: 'ideographs', text: '漢字', columns: 4 },
            { name: 'Hangul', text: '한국어', columns: 6 },
            { name: 'fullwidth letters', text: 'ＡＢ', columns: 4 },
            { name: 'halfwidth katakana', text: 'ｱｲ', columns: 2 },
            { name: 'an emoji', text: 'ok 🟢', columns: 5 },
            { name: 'an emoji joined from several', text: `👨${zeroWidthJoiner}👩${zeroWidthJoiner}👧`, columns: 2 },
            { name: 'a flag', text: '🇺🇸', columns: 2 },
            { name: 'a keycap', text: `1${pictureSelector}${combiningKeycap}`, columns: 2 },
            { name: 'a symbol asked for as a picture', text: `⚠${pictureSelector}`, columns: 2 },
            { name: 'the same symbol as text', text: '⚠', columns: 1 },
            { name: 'a zero-width space', text: `a${zeroWidthSpace}b`, columns: 2 },
            { name: 'a control character', text: 'a\x07b', columns: 2 },
            { name: 'colored wide text', text: TerminalColor.red('漢'), columns: 2 },
        ],
        function(testContext, row) {
            Assert.equal(terminalVisibleLength(row.text), row.columns);
        },
    );
});
