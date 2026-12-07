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

// Every sequence the key table knows, as a row: the key and the modifiers the sequence itself implies.
interface EscapeTableRowInterface {
    readonly name: string;
    readonly text: string;
    readonly key: StandardInputKeyType;
    readonly modifiers?: Partial<StandardInputModifierKeysInterface>;
}

const escapeTableRows: readonly EscapeTableRowInterface[] = [
    { name: 'F1 from ESC OP', text: '\x1bOP', key: 'F1' },
    { name: 'F2 from ESC OQ', text: '\x1bOQ', key: 'F2' },
    { name: 'F3 from ESC OR', text: '\x1bOR', key: 'F3' },
    { name: 'F4 from ESC OS', text: '\x1bOS', key: 'F4' },
    { name: 'F1 from ESC [1;1P', text: '\x1b[1;1P', key: 'F1' },
    { name: 'F2 from ESC [1;1Q', text: '\x1b[1;1Q', key: 'F2' },
    { name: 'F3 from ESC [1;1R', text: '\x1b[1;1R', key: 'F3' },
    { name: 'F4 from ESC [1;1S', text: '\x1b[1;1S', key: 'F4' },
    { name: 'F1 from ESC [11~', text: '\x1b[11~', key: 'F1' },
    { name: 'F2 from ESC [12~', text: '\x1b[12~', key: 'F2' },
    { name: 'F3 from ESC [13~', text: '\x1b[13~', key: 'F3' },
    { name: 'F4 from ESC [14~', text: '\x1b[14~', key: 'F4' },
    { name: 'F1 from ESC [[A', text: '\x1b[[A', key: 'F1' },
    { name: 'F2 from ESC [[B', text: '\x1b[[B', key: 'F2' },
    { name: 'F3 from ESC [[C', text: '\x1b[[C', key: 'F3' },
    { name: 'F4 from ESC [[D', text: '\x1b[[D', key: 'F4' },
    { name: 'F5 from ESC [[E', text: '\x1b[[E', key: 'F5' },
    { name: 'F5 from ESC [15~', text: '\x1b[15~', key: 'F5' },
    { name: 'F6 from ESC [17~', text: '\x1b[17~', key: 'F6' },
    { name: 'F7 from ESC [18~', text: '\x1b[18~', key: 'F7' },
    { name: 'F8 from ESC [19~', text: '\x1b[19~', key: 'F8' },
    { name: 'F9 from ESC [20~', text: '\x1b[20~', key: 'F9' },
    { name: 'F10 from ESC [21~', text: '\x1b[21~', key: 'F10' },
    { name: 'F11 from ESC [23~', text: '\x1b[23~', key: 'F11' },
    { name: 'F12 from ESC [24~', text: '\x1b[24~', key: 'F12' },
    { name: 'Up from ESC [A', text: '\x1b[A', key: 'Up' },
    { name: 'Down from ESC [B', text: '\x1b[B', key: 'Down' },
    { name: 'Right from ESC [C', text: '\x1b[C', key: 'Right' },
    { name: 'Left from ESC [D', text: '\x1b[D', key: 'Left' },
    { name: 'Clear from ESC [E', text: '\x1b[E', key: 'Clear' },
    { name: 'End from ESC [F', text: '\x1b[F', key: 'End' },
    { name: 'Home from ESC [H', text: '\x1b[H', key: 'Home' },
    { name: 'Up from ESC OA', text: '\x1bOA', key: 'Up' },
    { name: 'Down from ESC OB', text: '\x1bOB', key: 'Down' },
    { name: 'Right from ESC OC', text: '\x1bOC', key: 'Right' },
    { name: 'Left from ESC OD', text: '\x1bOD', key: 'Left' },
    { name: 'Clear from ESC OE', text: '\x1bOE', key: 'Clear' },
    { name: 'End from ESC OF', text: '\x1bOF', key: 'End' },
    { name: 'Home from ESC OH', text: '\x1bOH', key: 'Home' },
    { name: 'Home from ESC [1~', text: '\x1b[1~', key: 'Home' },
    { name: 'Insert from ESC [2~', text: '\x1b[2~', key: 'Insert' },
    { name: 'Delete from ESC [3~', text: '\x1b[3~', key: 'Delete' },
    { name: 'End from ESC [4~', text: '\x1b[4~', key: 'End' },
    { name: 'PageUp from ESC [5~', text: '\x1b[5~', key: 'PageUp' },
    { name: 'PageDown from ESC [6~', text: '\x1b[6~', key: 'PageDown' },
    { name: 'PageUp from ESC [[5~', text: '\x1b[[5~', key: 'PageUp' },
    { name: 'PageDown from ESC [[6~', text: '\x1b[[6~', key: 'PageDown' },
    { name: 'Home from ESC [7~', text: '\x1b[7~', key: 'Home' },
    { name: 'End from ESC [8~', text: '\x1b[8~', key: 'End' },
    { name: 'Up from ESC [a', text: '\x1b[a', key: 'Up', modifiers: { shift: true } },
    { name: 'Down from ESC [b', text: '\x1b[b', key: 'Down', modifiers: { shift: true } },
    { name: 'Right from ESC [c', text: '\x1b[c', key: 'Right', modifiers: { shift: true } },
    { name: 'Left from ESC [d', text: '\x1b[d', key: 'Left', modifiers: { shift: true } },
    { name: 'Clear from ESC [e', text: '\x1b[e', key: 'Clear', modifiers: { shift: true } },
    { name: 'Insert from ESC [2$', text: '\x1b[2$', key: 'Insert', modifiers: { shift: true } },
    { name: 'Delete from ESC [3$', text: '\x1b[3$', key: 'Delete', modifiers: { shift: true } },
    { name: 'PageUp from ESC [5$', text: '\x1b[5$', key: 'PageUp', modifiers: { shift: true } },
    { name: 'PageDown from ESC [6$', text: '\x1b[6$', key: 'PageDown', modifiers: { shift: true } },
    { name: 'Home from ESC [7$', text: '\x1b[7$', key: 'Home', modifiers: { shift: true } },
    { name: 'End from ESC [8$', text: '\x1b[8$', key: 'End', modifiers: { shift: true } },
    { name: 'Up from ESC Oa', text: '\x1bOa', key: 'Up', modifiers: { control: true } },
    { name: 'Down from ESC Ob', text: '\x1bOb', key: 'Down', modifiers: { control: true } },
    { name: 'Right from ESC Oc', text: '\x1bOc', key: 'Right', modifiers: { control: true } },
    { name: 'Left from ESC Od', text: '\x1bOd', key: 'Left', modifiers: { control: true } },
    { name: 'Clear from ESC Oe', text: '\x1bOe', key: 'Clear', modifiers: { control: true } },
    { name: 'Insert from ESC [2^', text: '\x1b[2^', key: 'Insert', modifiers: { control: true } },
    { name: 'Delete from ESC [3^', text: '\x1b[3^', key: 'Delete', modifiers: { control: true } },
    { name: 'PageUp from ESC [5^', text: '\x1b[5^', key: 'PageUp', modifiers: { control: true } },
    { name: 'PageDown from ESC [6^', text: '\x1b[6^', key: 'PageDown', modifiers: { control: true } },
    { name: 'Home from ESC [7^', text: '\x1b[7^', key: 'Home', modifiers: { control: true } },
    { name: 'End from ESC [8^', text: '\x1b[8^', key: 'End', modifiers: { control: true } },
    { name: 'Tab from ESC [Z', text: '\x1b[Z', key: 'Tab', modifiers: { shift: true } },
];

// One key event, read from text that sends one key.
interface KeyRowInterface {
    readonly name: string;
    readonly text: string;
    readonly expected: StandardInputKeyEventInterface;
}

Test.group('parseStandardInput', function() {
    Test.table('reads every sequence in the key table', escapeTableRows, function(testContext, row) {
        Assert.equal(parseStandardInput(row.text, { mouse: false }), [keyEvent(row.key, row.text, row.modifiers)]);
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
        [
            { name: 'Tilde', text: '~', key: 'Tilde' },
            { name: 'GraveAccent', text: '`', key: 'GraveAccent' },
            { name: 'ExclamationMark', text: '!', key: 'ExclamationMark' },
            { name: 'At', text: '@', key: 'At' },
            { name: 'NumberSign', text: '#', key: 'NumberSign' },
            { name: 'Dollar', text: '$', key: 'Dollar' },
            { name: 'Percent', text: '%', key: 'Percent' },
            { name: 'Caret', text: '^', key: 'Caret' },
            { name: 'Ampersand', text: '&', key: 'Ampersand' },
            { name: 'Asterisk', text: '*', key: 'Asterisk' },
            { name: 'LeftParenthesis', text: '(', key: 'LeftParenthesis' },
            { name: 'RightParenthesis', text: ')', key: 'RightParenthesis' },
            { name: 'Minus', text: '-', key: 'Minus' },
            { name: 'Underscore', text: '_', key: 'Underscore' },
            { name: 'Equals', text: '=', key: 'Equals' },
            { name: 'Plus', text: '+', key: 'Plus' },
            { name: 'LeftBracket', text: '[', key: 'LeftBracket' },
            { name: 'LeftBrace', text: '{', key: 'LeftBrace' },
            { name: 'RightBracket', text: ']', key: 'RightBracket' },
            { name: 'RightBrace', text: '}', key: 'RightBrace' },
            { name: 'Backslash', text: '\\', key: 'Backslash' },
            { name: 'VerticalBar', text: '|', key: 'VerticalBar' },
            { name: 'Semicolon', text: ';', key: 'Semicolon' },
            { name: 'Colon', text: ':', key: 'Colon' },
            { name: 'SingleQuote', text: "'", key: 'SingleQuote' },
            { name: 'DoubleQuote', text: '"', key: 'DoubleQuote' },
            { name: 'Comma', text: ',', key: 'Comma' },
            { name: 'LessThan', text: '<', key: 'LessThan' },
            { name: 'Period', text: '.', key: 'Period' },
            { name: 'GreaterThan', text: '>', key: 'GreaterThan' },
            { name: 'ForwardSlash', text: '/', key: 'ForwardSlash' },
            { name: 'QuestionMark', text: '?', key: 'QuestionMark' },
        ] satisfies readonly EscapeTableRowInterface[],
        function(testContext, row) {
            Assert.equal(parseStandardInput(row.text, { mouse: false }), [keyEvent(row.key, row.text, {}, row.text)]);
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
