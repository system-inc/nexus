// Holds parseStandardInput to every sequence a terminal sends for a key, every bit of a mouse report, and a chunk that
// holds several events, and isStandardInputInterrupt to Control+C alone.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type {
    StandardInputEventType,
    StandardInputKeyEventInterface,
    StandardInputKeyType,
    StandardInputModifierKeysInterface,
} from '@nexus/source/system/standard-streams/StandardInputEvents';
import {
    isStandardInputInterrupt,
    parseStandardInput,
} from '@nexus/source/system/standard-streams/StandardInputEvents';
import { Test } from '@nexus/source/testing/Test';

const noModifierKeys: StandardInputModifierKeysInterface = { alt: false, control: false, shift: false, meta: false };

// The key event a sequence should read as, with the modifiers given and none other.
function keyEvent(
    key: StandardInputKeyType,
    sequence: string,
    modifierKeys: Partial<StandardInputModifierKeysInterface> = {},
    character?: string,
): StandardInputKeyEventInterface {
    return { kind: 'Key', key, character, modifierKeys: { ...noModifierKeys, ...modifierKeys }, sequence };
}

// A sequence as a row's name shows it, its escapes spelled out.
function visible(text: string): string {
    return text.replaceAll('\x1b', 'ESC ');
}

// Every sequence the key table knows, with the key and the modifiers the sequence itself implies.
const escapeTableRows: readonly {
    readonly name: string;
    readonly text: string;
    readonly expected: StandardInputKeyEventInterface;
}[] = (
    [
        ['\x1bOP', 'F1'],
        ['\x1bOQ', 'F2'],
        ['\x1bOR', 'F3'],
        ['\x1bOS', 'F4'],
        ['\x1b[1;1P', 'F1'],
        ['\x1b[1;1Q', 'F2'],
        ['\x1b[1;1R', 'F3'],
        ['\x1b[1;1S', 'F4'],
        ['\x1b[11~', 'F1'],
        ['\x1b[12~', 'F2'],
        ['\x1b[13~', 'F3'],
        ['\x1b[14~', 'F4'],
        ['\x1b[[A', 'F1'],
        ['\x1b[[B', 'F2'],
        ['\x1b[[C', 'F3'],
        ['\x1b[[D', 'F4'],
        ['\x1b[[E', 'F5'],
        ['\x1b[15~', 'F5'],
        ['\x1b[17~', 'F6'],
        ['\x1b[18~', 'F7'],
        ['\x1b[19~', 'F8'],
        ['\x1b[20~', 'F9'],
        ['\x1b[21~', 'F10'],
        ['\x1b[23~', 'F11'],
        ['\x1b[24~', 'F12'],
        ['\x1b[A', 'Up'],
        ['\x1b[B', 'Down'],
        ['\x1b[C', 'Right'],
        ['\x1b[D', 'Left'],
        ['\x1b[E', 'Clear'],
        ['\x1b[F', 'End'],
        ['\x1b[H', 'Home'],
        ['\x1bOA', 'Up'],
        ['\x1bOB', 'Down'],
        ['\x1bOC', 'Right'],
        ['\x1bOD', 'Left'],
        ['\x1bOE', 'Clear'],
        ['\x1bOF', 'End'],
        ['\x1bOH', 'Home'],
        ['\x1b[1~', 'Home'],
        ['\x1b[2~', 'Insert'],
        ['\x1b[3~', 'Delete'],
        ['\x1b[4~', 'End'],
        ['\x1b[5~', 'PageUp'],
        ['\x1b[6~', 'PageDown'],
        ['\x1b[[5~', 'PageUp'],
        ['\x1b[[6~', 'PageDown'],
        ['\x1b[7~', 'Home'],
        ['\x1b[8~', 'End'],
        ['\x1b[a', 'Up', { shift: true }],
        ['\x1b[b', 'Down', { shift: true }],
        ['\x1b[c', 'Right', { shift: true }],
        ['\x1b[d', 'Left', { shift: true }],
        ['\x1b[e', 'Clear', { shift: true }],
        ['\x1b[2$', 'Insert', { shift: true }],
        ['\x1b[3$', 'Delete', { shift: true }],
        ['\x1b[5$', 'PageUp', { shift: true }],
        ['\x1b[6$', 'PageDown', { shift: true }],
        ['\x1b[7$', 'Home', { shift: true }],
        ['\x1b[8$', 'End', { shift: true }],
        ['\x1bOa', 'Up', { control: true }],
        ['\x1bOb', 'Down', { control: true }],
        ['\x1bOc', 'Right', { control: true }],
        ['\x1bOd', 'Left', { control: true }],
        ['\x1bOe', 'Clear', { control: true }],
        ['\x1b[2^', 'Insert', { control: true }],
        ['\x1b[3^', 'Delete', { control: true }],
        ['\x1b[5^', 'PageUp', { control: true }],
        ['\x1b[6^', 'PageDown', { control: true }],
        ['\x1b[7^', 'Home', { control: true }],
        ['\x1b[8^', 'End', { control: true }],
        ['\x1b[Z', 'Tab', { shift: true }],
    ] satisfies readonly (
        | readonly [string, StandardInputKeyType]
        | readonly [string, StandardInputKeyType, Partial<StandardInputModifierKeysInterface>]
    )[]
).map(function(entry) {
    return {
        name: `${entry[1]} from ${visible(entry[0])}`,
        text: entry[0],
        expected: keyEvent(entry[1], entry[0], entry[2]),
    };
});

// One key event, read from text that sends one key.
interface KeyRowInterface {
    readonly name: string;
    readonly text: string;
    readonly expected: StandardInputKeyEventInterface;
}

Test.group('parseStandardInput', function() {
    Test.table('reads every sequence in the key table', escapeTableRows, function(testContext, row) {
        Assert.equal(parseStandardInput(row.text, { mouse: false }), [row.expected]);
    });

    Test.table(
        'reads the modifier number as one more than the sum of shift 1, alt 2, control 4 and meta 8',
        [
            { name: 'shift on a letter', text: '\x1b[1;2A', expected: keyEvent('Up', '\x1b[1;2A', { shift: true }) },
            { name: 'alt on a letter', text: '\x1b[1;3A', expected: keyEvent('Up', '\x1b[1;3A', { alt: true }) },
            {
                name: 'shift and alt on a letter',
                text: '\x1b[1;4A',
                expected: keyEvent('Up', '\x1b[1;4A', { shift: true, alt: true }),
            },
            {
                name: 'control on a letter',
                text: '\x1b[1;5A',
                expected: keyEvent('Up', '\x1b[1;5A', { control: true }),
            },
            {
                name: 'shift and control on a letter',
                text: '\x1b[1;6C',
                expected: keyEvent('Right', '\x1b[1;6C', { shift: true, control: true }),
            },
            {
                name: 'alt and control on a letter',
                text: '\x1b[1;7D',
                expected: keyEvent('Left', '\x1b[1;7D', { alt: true, control: true }),
            },
            {
                name: 'shift, alt and control on a letter',
                text: '\x1b[1;8B',
                expected: keyEvent('Down', '\x1b[1;8B', { shift: true, alt: true, control: true }),
            },
            { name: 'meta on a letter', text: '\x1b[1;9H', expected: keyEvent('Home', '\x1b[1;9H', { meta: true }) },
            {
                name: 'every modifier on a letter',
                text: '\x1b[1;16F',
                expected: keyEvent('End', '\x1b[1;16F', { shift: true, alt: true, control: true, meta: true }),
            },
            {
                name: 'a modifier with no 1 before it',
                text: '\x1b[5A',
                expected: keyEvent('Up', '\x1b[5A', { control: true }),
            },
            {
                name: 'control on a number and tilde',
                text: '\x1b[3;5~',
                expected: keyEvent('Delete', '\x1b[3;5~', { control: true }),
            },
            {
                name: 'shift on an escape O letter',
                text: '\x1bO2P',
                expected: keyEvent('F1', '\x1bO2P', { shift: true }),
            },
            {
                name: 'shift on xterm F1 with its 1;',
                text: '\x1b[1;2P',
                expected: keyEvent('F1', '\x1b[1;2P', { shift: true }),
            },
            {
                name: 'shift added to a sequence that implies control',
                text: '\x1b[5;2^',
                expected: keyEvent('PageUp', '\x1b[5;2^', { shift: true, control: true }),
            },
        ] satisfies readonly KeyRowInterface[],
        function(testContext, row) {
            Assert.equal(parseStandardInput(row.text, { mouse: false }), [row.expected]);
        },
    );

    Test.table(
        'reads each single character as the key it is',
        [
            { name: 'carriage return', text: '\r', expected: keyEvent('Enter', '\r') },
            { name: 'line feed', text: '\n', expected: keyEvent('Enter', '\n') },
            { name: 'tab', text: '\t', expected: keyEvent('Tab', '\t') },
            { name: 'backspace', text: '\b', expected: keyEvent('Backspace', '\b') },
            { name: 'delete', text: '\x7f', expected: keyEvent('Backspace', '\x7f') },
            { name: 'escape', text: '\x1b', expected: keyEvent('Escape', '\x1b') },
            { name: 'space', text: ' ', expected: keyEvent('Space', ' ', {}, ' ') },
            { name: 'null', text: '\x00', expected: keyEvent('Space', '\x00', { control: true }, ' ') },
            { name: 'control A', text: '\x01', expected: keyEvent('Character', '\x01', { control: true }, 'a') },
            { name: 'control C', text: '\x03', expected: keyEvent('Character', '\x03', { control: true }, 'c') },
            { name: 'control Z', text: '\x1a', expected: keyEvent('Character', '\x1a', { control: true }, 'z') },
            {
                name: 'control backslash',
                text: '\x1c',
                expected: keyEvent('Backslash', '\x1c', { control: true }, '\\'),
            },
            {
                name: 'control right bracket',
                text: '\x1d',
                expected: keyEvent('RightBracket', '\x1d', { control: true }, ']'),
            },
            { name: 'control caret', text: '\x1e', expected: keyEvent('Caret', '\x1e', { control: true }, '^') },
            {
                name: 'control underscore',
                text: '\x1f',
                expected: keyEvent('Underscore', '\x1f', { control: true }, '_'),
            },
            { name: 'lowercase letter', text: 'a', expected: keyEvent('Character', 'a', {}, 'a') },
            { name: 'capital letter', text: 'Q', expected: keyEvent('Character', 'Q', { shift: true }, 'Q') },
            { name: 'digit', text: '7', expected: keyEvent('Character', '7', {}, '7') },
            { name: 'accented letter', text: 'é', expected: keyEvent('Character', 'é', {}, 'é') },
            { name: 'emoji past the basic plane', text: '😀', expected: keyEvent('Character', '😀', {}, '😀') },
            { name: 'C1 control character', text: '\x85', expected: keyEvent('Unknown', '\x85') },
        ] satisfies readonly KeyRowInterface[],
        function(testContext, row) {
            Assert.equal(parseStandardInput(row.text, { mouse: false }), [row.expected]);
        },
    );

    Test.table(
        'names each punctuation key by its mark',
        (
            [
                ['~', 'Tilde'],
                ['`', 'GraveAccent'],
                ['!', 'ExclamationMark'],
                ['@', 'At'],
                ['#', 'NumberSign'],
                ['$', 'Dollar'],
                ['%', 'Percent'],
                ['^', 'Caret'],
                ['&', 'Ampersand'],
                ['*', 'Asterisk'],
                ['(', 'LeftParenthesis'],
                [')', 'RightParenthesis'],
                ['-', 'Minus'],
                ['_', 'Underscore'],
                ['=', 'Equals'],
                ['+', 'Plus'],
                ['[', 'LeftBracket'],
                ['{', 'LeftBrace'],
                [']', 'RightBracket'],
                ['}', 'RightBrace'],
                ['\\', 'Backslash'],
                ['|', 'VerticalBar'],
                [';', 'Semicolon'],
                [':', 'Colon'],
                ["'", 'SingleQuote'],
                ['"', 'DoubleQuote'],
                [',', 'Comma'],
                ['<', 'LessThan'],
                ['.', 'Period'],
                ['>', 'GreaterThan'],
                ['/', 'ForwardSlash'],
                ['?', 'QuestionMark'],
            ] satisfies readonly (readonly [string, StandardInputKeyType])[]
        ).map(function(entry) {
            return { name: entry[1], text: entry[0], expected: keyEvent(entry[1], entry[0], {}, entry[0]) };
        }),
        function(testContext, row) {
            Assert.equal(parseStandardInput(row.text, { mouse: false }), [row.expected]);
        },
    );

    Test.table(
        'reads an escape before one more key as that key with alt',
        [
            { name: 'lowercase letter', text: '\x1ba', expected: keyEvent('Character', '\x1ba', { alt: true }, 'a') },
            {
                name: 'capital letter',
                text: '\x1bA',
                expected: keyEvent('Character', '\x1bA', { alt: true, shift: true }, 'A'),
            },
            { name: 'digit', text: '\x1b5', expected: keyEvent('Character', '\x1b5', { alt: true }, '5') },
            { name: 'delete', text: '\x1b\x7f', expected: keyEvent('Backspace', '\x1b\x7f', { alt: true }) },
            { name: 'backspace', text: '\x1b\b', expected: keyEvent('Backspace', '\x1b\b', { alt: true }) },
            { name: 'escape', text: '\x1b\x1b', expected: keyEvent('Escape', '\x1b\x1b', { alt: true }) },
            { name: 'space', text: '\x1b ', expected: keyEvent('Space', '\x1b ', { alt: true }, ' ') },
            { name: 'period', text: '\x1b.', expected: keyEvent('Period', '\x1b.', { alt: true }, '.') },
            {
                name: 'control letter',
                text: '\x1b\x01',
                expected: keyEvent('Character', '\x1b\x01', { alt: true, control: true }, 'a'),
            },
            { name: 'escape sequence', text: '\x1b\x1b[A', expected: keyEvent('Up', '\x1b\x1b[A', { alt: true }) },
            {
                name: 'bracket that opens no sequence',
                text: '\x1b[',
                expected: keyEvent('LeftBracket', '\x1b[', { alt: true }, '['),
            },
        ] satisfies readonly KeyRowInterface[],
        function(testContext, row) {
            Assert.equal(parseStandardInput(row.text, { mouse: false }), [row.expected]);
        },
    );

    Test.table(
        'reads a sequence the table lacks as one Unknown key holding it whole',
        [
            { name: 'number nobody assigned', text: '\x1b[99~', expected: keyEvent('Unknown', '\x1b[99~') },
            { name: 'letter nobody assigned', text: '\x1bOZ', expected: keyEvent('Unknown', '\x1bOZ') },
            { name: 'escape N letter', text: '\x1bNa', expected: keyEvent('Unknown', '\x1bNa') },
            {
                name: 'modifier on a number nobody assigned',
                text: '\x1b[99;5~',
                expected: keyEvent('Unknown', '\x1b[99;5~', { control: true }),
            },
            { name: 'bracketed paste start', text: '\x1b[200~', expected: keyEvent('Unknown', '\x1b[200~') },
            { name: "terminal's answer to a query", text: '\x1b[?1;2c', expected: keyEvent('Unknown', '\x1b[?1;2c') },
            { name: 'cursor position report', text: '\x1b[12;40R', expected: keyEvent('Unknown', '\x1b[12;40R') },
            {
                name: 'mouse report nobody asked for',
                text: '\x1b[<0;3;4M',
                expected: keyEvent('Unknown', '\x1b[<0;3;4M'),
            },
        ] satisfies readonly KeyRowInterface[],
        function(testContext, row) {
            Assert.equal(parseStandardInput(row.text, { mouse: false }), [row.expected]);
        },
    );

    Test.table(
        'reads each bit of a mouse report',
        [
            {
                name: 'main button down',
                text: '\x1b[<0;10;5M',
                expected: {
                    kind: 'Press',
                    phase: 'Down',
                    button: 'Main',
                    position: { column: 10, row: 5 },
                    modifierKeys: noModifierKeys,
                    sequence: '\x1b[<0;10;5M',
                },
            },
            {
                name: 'main button up',
                text: '\x1b[<0;10;5m',
                expected: {
                    kind: 'Press',
                    phase: 'Up',
                    button: 'Main',
                    position: { column: 10, row: 5 },
                    modifierKeys: noModifierKeys,
                    sequence: '\x1b[<0;10;5m',
                },
            },
            {
                name: 'middle button down',
                text: '\x1b[<1;1;1M',
                expected: {
                    kind: 'Press',
                    phase: 'Down',
                    button: 'Auxiliary',
                    position: { column: 1, row: 1 },
                    modifierKeys: noModifierKeys,
                    sequence: '\x1b[<1;1;1M',
                },
            },
            {
                name: 'right button down',
                text: '\x1b[<2;1;1M',
                expected: {
                    kind: 'Press',
                    phase: 'Down',
                    button: 'Secondary',
                    position: { column: 1, row: 1 },
                    modifierKeys: noModifierKeys,
                    sequence: '\x1b[<2;1;1M',
                },
            },
            {
                name: 'shift held',
                text: '\x1b[<4;1;1M',
                expected: {
                    kind: 'Press',
                    phase: 'Down',
                    button: 'Main',
                    position: { column: 1, row: 1 },
                    modifierKeys: { ...noModifierKeys, shift: true },
                    sequence: '\x1b[<4;1;1M',
                },
            },
            {
                name: 'alt held',
                text: '\x1b[<8;1;1M',
                expected: {
                    kind: 'Press',
                    phase: 'Down',
                    button: 'Main',
                    position: { column: 1, row: 1 },
                    modifierKeys: { ...noModifierKeys, alt: true },
                    sequence: '\x1b[<8;1;1M',
                },
            },
            {
                name: 'control held',
                text: '\x1b[<16;1;1M',
                expected: {
                    kind: 'Press',
                    phase: 'Down',
                    button: 'Main',
                    position: { column: 1, row: 1 },
                    modifierKeys: { ...noModifierKeys, control: true },
                    sequence: '\x1b[<16;1;1M',
                },
            },
            {
                name: 'every modifier held on the right button',
                text: '\x1b[<30;300;200m',
                expected: {
                    kind: 'Press',
                    phase: 'Up',
                    button: 'Secondary',
                    position: { column: 300, row: 200 },
                    modifierKeys: { alt: true, control: true, shift: true, meta: false },
                    sequence: '\x1b[<30;300;200m',
                },
            },
            {
                name: 'motion with the main button held',
                text: '\x1b[<32;4;2M',
                expected: {
                    kind: 'Drag',
                    button: 'Main',
                    position: { column: 4, row: 2 },
                    modifierKeys: noModifierKeys,
                    sequence: '\x1b[<32;4;2M',
                },
            },
            {
                name: 'motion with the right button held',
                text: '\x1b[<34;4;2M',
                expected: {
                    kind: 'Drag',
                    button: 'Secondary',
                    position: { column: 4, row: 2 },
                    modifierKeys: noModifierKeys,
                    sequence: '\x1b[<34;4;2M',
                },
            },
            {
                name: 'motion with no button held',
                text: '\x1b[<35;4;2M',
                expected: {
                    kind: 'Hover',
                    position: { column: 4, row: 2 },
                    modifierKeys: noModifierKeys,
                    sequence: '\x1b[<35;4;2M',
                },
            },
            {
                name: 'motion with control and no button',
                text: '\x1b[<51;4;2M',
                expected: {
                    kind: 'Hover',
                    position: { column: 4, row: 2 },
                    modifierKeys: { ...noModifierKeys, control: true },
                    sequence: '\x1b[<51;4;2M',
                },
            },
            {
                name: 'wheel up',
                text: '\x1b[<64;7;8M',
                expected: {
                    kind: 'Scroll',
                    direction: 'Up',
                    position: { column: 7, row: 8 },
                    modifierKeys: noModifierKeys,
                    sequence: '\x1b[<64;7;8M',
                },
            },
            {
                name: 'wheel down',
                text: '\x1b[<65;7;8M',
                expected: {
                    kind: 'Scroll',
                    direction: 'Down',
                    position: { column: 7, row: 8 },
                    modifierKeys: noModifierKeys,
                    sequence: '\x1b[<65;7;8M',
                },
            },
            {
                name: 'wheel left',
                text: '\x1b[<66;7;8M',
                expected: {
                    kind: 'Scroll',
                    direction: 'Left',
                    position: { column: 7, row: 8 },
                    modifierKeys: noModifierKeys,
                    sequence: '\x1b[<66;7;8M',
                },
            },
            {
                name: 'wheel right with shift',
                text: '\x1b[<71;7;8M',
                expected: {
                    kind: 'Scroll',
                    direction: 'Right',
                    position: { column: 7, row: 8 },
                    modifierKeys: { ...noModifierKeys, shift: true },
                    sequence: '\x1b[<71;7;8M',
                },
            },
            {
                name: 'press with no button',
                text: '\x1b[<3;1;1M',
                expected: keyEvent('Unknown', '\x1b[<3;1;1M'),
            },
            {
                name: 'back button',
                text: '\x1b[<128;1;1M',
                expected: keyEvent('Unknown', '\x1b[<128;1;1M'),
            },
        ] satisfies readonly {
            readonly name: string;
            readonly text: string;
            readonly expected: StandardInputEventType;
        }[],
        function(testContext, row) {
            Assert.equal(parseStandardInput(row.text, { mouse: true }), [row.expected]);
        },
    );

    Test.case('reads several mouse reports in one chunk as one event each', function() {
        const events = parseStandardInput('\x1b[<35;1;1M\x1b[<0;2;1M\x1b[<32;3;1M\x1b[<0;3;1m', { mouse: true });
        Assert.equal(
            events.map(function(event) {
                return event.kind;
            }),
            ['Hover', 'Press', 'Drag', 'Press'],
        );
        Assert.equal(events[3], {
            kind: 'Press',
            phase: 'Up',
            button: 'Main',
            position: { column: 3, row: 1 },
            modifierKeys: noModifierKeys,
            sequence: '\x1b[<0;3;1m',
        });
    });

    Test.case('reads keys and mouse reports mixed in one chunk in the order they came', function() {
        const events = parseStandardInput('a\x1b[<64;1;1M\x1b[Ab', { mouse: true });
        Assert.equal(events, [
            keyEvent('Character', 'a', {}, 'a'),
            {
                kind: 'Scroll',
                direction: 'Up',
                position: { column: 1, row: 1 },
                modifierKeys: noModifierKeys,
                sequence: '\x1b[<64;1;1M',
            },
            keyEvent('Up', '\x1b[A'),
            keyEvent('Character', 'b', {}, 'b'),
        ]);
    });

    Test.case('reads a paste as one key event for each character', function() {
        Assert.equal(parseStandardInput('Hi 😀\r', { mouse: false }), [
            keyEvent('Character', 'H', { shift: true }, 'H'),
            keyEvent('Character', 'i', {}, 'i'),
            keyEvent('Space', ' ', {}, ' '),
            keyEvent('Character', '😀', {}, '😀'),
            keyEvent('Enter', '\r'),
        ]);
    });

    Test.case('reads escape sequences that arrive together as one key each', function() {
        Assert.equal(parseStandardInput('\x1b[A\x1b[A\x1bOB\x1b', { mouse: false }), [
            keyEvent('Up', '\x1b[A'),
            keyEvent('Up', '\x1b[A'),
            keyEvent('Down', '\x1bOB'),
            keyEvent('Escape', '\x1b'),
        ]);
    });

    Test.case('answers no event for an empty chunk', function() {
        Assert.equal(parseStandardInput('', { mouse: true }), []);
    });
});

Test.group('isStandardInputInterrupt', function() {
    Test.table(
        'answers true for Control+C alone',
        [
            { name: 'control C', text: '\x03', expected: true },
            { name: 'letter c', text: 'c', expected: false },
            { name: 'alt and control C', text: '\x1b\x03', expected: false },
            { name: 'mouse press', text: '\x1b[<0;1;1M', expected: false },
        ],
        function(testContext, row) {
            const events = parseStandardInput(row.text, { mouse: true });
            Assert.count(events, 1);
            Assert.equal(events.map(isStandardInputInterrupt), [row.expected]);
        },
    );
});
