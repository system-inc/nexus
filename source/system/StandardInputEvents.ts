/*
 * What a person did at a terminal, read from the text its raw standard input sent: each key, and each press, hover,
 * drag and scroll of a mouse when the terminal reports them. `parseStandardInput` takes one chunk of that text and
 * answers every event in it, in order, reading nothing else, so the escape sequences are proven here without a
 * terminal. StandardInputListening.ts is what puts a terminal in the mode that sends them.
 *
 * A key is named by `key`, a closed set: a key that types nothing (Enter, Up, F5) by its own name, a punctuation key by
 * the name of its mark (QuestionMark), and every other key that types a character as Character. `character` holds what
 * a key types, as typed, for every key that types something, Space and the punctuation keys included, so a caller that
 * edits text reads `character` and a caller that matches a shortcut reads `key` with its modifier keys.
 *
 * Text that isn't one key's sequence, as a paste or keys typed faster than the terminal is read, is one event for each
 * key in it, and a sequence nobody here knows is an Unknown key carrying the text it was, never a throw.
 */

// Every key a terminal's input names. Character is any other key that types a character; Unknown is a sequence this
// file doesn't know, held whole in the event's sequence.
export type StandardInputKeyType =
    | 'Character'
    | 'Unknown'
    | 'Enter'
    | 'Tab'
    | 'Backspace'
    | 'Escape'
    | 'Space'
    | 'Up'
    | 'Down'
    | 'Left'
    | 'Right'
    | 'Clear'
    | 'Home'
    | 'End'
    | 'Insert'
    | 'Delete'
    | 'PageUp'
    | 'PageDown'
    | 'F1'
    | 'F2'
    | 'F3'
    | 'F4'
    | 'F5'
    | 'F6'
    | 'F7'
    | 'F8'
    | 'F9'
    | 'F10'
    | 'F11'
    | 'F12'
    | StandardInputPunctuationKeyType;

// The keys that type a mark, each by the mark's name.
export type StandardInputPunctuationKeyType =
    | 'Tilde'
    | 'GraveAccent'
    | 'ExclamationMark'
    | 'At'
    | 'NumberSign'
    | 'Dollar'
    | 'Percent'
    | 'Caret'
    | 'Ampersand'
    | 'Asterisk'
    | 'LeftParenthesis'
    | 'RightParenthesis'
    | 'Minus'
    | 'Underscore'
    | 'Equals'
    | 'Plus'
    | 'LeftBracket'
    | 'LeftBrace'
    | 'RightBracket'
    | 'RightBrace'
    | 'Backslash'
    | 'VerticalBar'
    | 'Semicolon'
    | 'Colon'
    | 'SingleQuote'
    | 'DoubleQuote'
    | 'Comma'
    | 'LessThan'
    | 'Period'
    | 'GreaterThan'
    | 'ForwardSlash'
    | 'QuestionMark';

/*
 * A mouse's buttons, as a terminal reports them: Main is usually the left button, Secondary the right, and Auxiliary
 * the middle button or the wheel pressed.
 */
export type StandardInputButtonType = 'Main' | 'Secondary' | 'Auxiliary';

// Which way a wheel turned. Left and Right come from a wheel that tilts, or a trackpad swiped sideways.
export type StandardInputScrollDirectionType = 'Up' | 'Down' | 'Left' | 'Right';

// A press going down or coming back up.
export type StandardInputPressPhaseType = 'Down' | 'Up';

/*
 * The modifier keys held during an event. A terminal sends Alt (Option on a Mac set to send it) as an escape before
 * the key, so a key sent that way has alt; meta is only ever set by a sequence's modifier number, which some terminals
 * send for a Super or Command key. A mouse report carries no meta.
 */
export interface StandardInputModifierKeysInterface {
    readonly alt: boolean;
    readonly control: boolean;
    readonly shift: boolean;
    readonly meta: boolean;
}

// A cell of the terminal, counted from 1, 1 at its top left, as the terminal reports it.
export interface StandardInputPositionInterface {
    readonly column: number;
    readonly row: number;
}

export interface StandardInputKeyEventInterface {
    readonly kind: 'Key';
    readonly key: StandardInputKeyType;
    // What the key types, as typed: 'a', 'A', '?', ' ', 'é'. Undefined for a key that types nothing.
    readonly character: string | undefined;
    readonly modifierKeys: StandardInputModifierKeysInterface;
    // The text the terminal sent for this key.
    readonly sequence: string;
}

export interface StandardInputPressEventInterface {
    readonly kind: 'Press';
    readonly phase: StandardInputPressPhaseType;
    readonly button: StandardInputButtonType;
    readonly position: StandardInputPositionInterface;
    readonly modifierKeys: StandardInputModifierKeysInterface;
    readonly sequence: string;
}

// The pointer moving with no button held.
export interface StandardInputHoverEventInterface {
    readonly kind: 'Hover';
    readonly position: StandardInputPositionInterface;
    readonly modifierKeys: StandardInputModifierKeysInterface;
    readonly sequence: string;
}

// The pointer moving with a button held, one event for each cell it reaches.
export interface StandardInputDragEventInterface {
    readonly kind: 'Drag';
    readonly button: StandardInputButtonType;
    readonly position: StandardInputPositionInterface;
    readonly modifierKeys: StandardInputModifierKeysInterface;
    readonly sequence: string;
}

export interface StandardInputScrollEventInterface {
    readonly kind: 'Scroll';
    readonly direction: StandardInputScrollDirectionType;
    readonly position: StandardInputPositionInterface;
    readonly modifierKeys: StandardInputModifierKeysInterface;
    readonly sequence: string;
}

export type StandardInputEventType =
    | StandardInputKeyEventInterface
    | StandardInputPressEventInterface
    | StandardInputHoverEventInterface
    | StandardInputDragEventInterface
    | StandardInputScrollEventInterface;

export interface StandardInputParseOptionsInterface {
    /*
     * Whether mouse reports are read as mouse events. Only a caller that turned mouse reporting on asks for them; a
     * report that comes anyway is an Unknown key, so a caller never meets a mouse event it didn't ask for.
     */
    readonly mouse: boolean;
}

// What a key with no modifier holds.
const noModifierKeys: StandardInputModifierKeysInterface = { alt: false, control: false, shift: false, meta: false };

// The escape character every sequence starts with.
const escapeCharacter = '\x1b';

// What a key is before its modifiers: its name, and the character it types, when it types one.
interface KeyMeaningInterface {
    readonly key: StandardInputKeyType;
    readonly character: string | undefined;
    readonly modifierKeys: StandardInputModifierKeysInterface;
}

// Each mark a punctuation key types, and its name.
const punctuationKeys: ReadonlyMap<string, StandardInputPunctuationKeyType> = new Map([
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
]);

/*
 * The four control characters past Control+Z, each what Control with a mark sends: the mark's code less 64, as a
 * terminal makes every control character.
 */
const controlPunctuationKeys: ReadonlyMap<string, { readonly key: StandardInputKeyType; readonly character: string }> =
    new Map([
        ['\x1c', { key: 'Backslash', character: '\\' }],
        ['\x1d', { key: 'RightBracket', character: ']' }],
        ['\x1e', { key: 'Caret', character: '^' }],
        ['\x1f', { key: 'Underscore', character: '_' }],
    ]);

/*
 * The key each escape sequence names once its leading escapes and modifier number are taken out, as
 * `functionKeyPattern` takes them, and any modifier the sequence itself implies. Gathered from the sequences xterm,
 * gnome-terminal, rxvt, PuTTY and Cygwin send, by way of Midnight Commander's lib/tty/key.c.
 */
const sequenceKeys: ReadonlyMap<
    string,
    { readonly key: StandardInputKeyType; readonly shift?: boolean; readonly control?: boolean }
> = new Map([
    // xterm and gnome-terminal: escape, O, letter.
    ['OP', { key: 'F1' }],
    ['OQ', { key: 'F2' }],
    ['OR', { key: 'F3' }],
    ['OS', { key: 'F4' }],
    // xterm with a modifier: escape, [, 1, ;, modifier, letter, for F1 to F4.
    ['[P', { key: 'F1' }],
    ['[Q', { key: 'F2' }],
    ['[R', { key: 'F3' }],
    ['[S', { key: 'F4' }],
    // xterm and rxvt: escape, [, number, ~.
    ['[11~', { key: 'F1' }],
    ['[12~', { key: 'F2' }],
    ['[13~', { key: 'F3' }],
    ['[14~', { key: 'F4' }],
    // Cygwin, and libuv on Windows.
    ['[[A', { key: 'F1' }],
    ['[[B', { key: 'F2' }],
    ['[[C', { key: 'F3' }],
    ['[[D', { key: 'F4' }],
    ['[[E', { key: 'F5' }],
    // Every terminal: escape, [, number, ~, where F11 skips a number.
    ['[15~', { key: 'F5' }],
    ['[17~', { key: 'F6' }],
    ['[18~', { key: 'F7' }],
    ['[19~', { key: 'F8' }],
    ['[20~', { key: 'F9' }],
    ['[21~', { key: 'F10' }],
    ['[23~', { key: 'F11' }],
    ['[24~', { key: 'F12' }],
    // xterm: escape, [, letter.
    ['[A', { key: 'Up' }],
    ['[B', { key: 'Down' }],
    ['[C', { key: 'Right' }],
    ['[D', { key: 'Left' }],
    ['[E', { key: 'Clear' }],
    ['[F', { key: 'End' }],
    ['[H', { key: 'Home' }],
    // xterm and gnome-terminal in application mode: escape, O, letter.
    ['OA', { key: 'Up' }],
    ['OB', { key: 'Down' }],
    ['OC', { key: 'Right' }],
    ['OD', { key: 'Left' }],
    ['OE', { key: 'Clear' }],
    ['OF', { key: 'End' }],
    ['OH', { key: 'Home' }],
    // xterm and rxvt: escape, [, number, ~.
    ['[1~', { key: 'Home' }],
    ['[2~', { key: 'Insert' }],
    ['[3~', { key: 'Delete' }],
    ['[4~', { key: 'End' }],
    ['[5~', { key: 'PageUp' }],
    ['[6~', { key: 'PageDown' }],
    // PuTTY.
    ['[[5~', { key: 'PageUp' }],
    ['[[6~', { key: 'PageDown' }],
    // rxvt.
    ['[7~', { key: 'Home' }],
    ['[8~', { key: 'End' }],
    // rxvt with Shift: a lowercase letter, or $ in place of ~.
    ['[a', { key: 'Up', shift: true }],
    ['[b', { key: 'Down', shift: true }],
    ['[c', { key: 'Right', shift: true }],
    ['[d', { key: 'Left', shift: true }],
    ['[e', { key: 'Clear', shift: true }],
    ['[2$', { key: 'Insert', shift: true }],
    ['[3$', { key: 'Delete', shift: true }],
    ['[5$', { key: 'PageUp', shift: true }],
    ['[6$', { key: 'PageDown', shift: true }],
    ['[7$', { key: 'Home', shift: true }],
    ['[8$', { key: 'End', shift: true }],
    // rxvt with Control: escape, O, lowercase letter, or ^ in place of ~.
    ['Oa', { key: 'Up', control: true }],
    ['Ob', { key: 'Down', control: true }],
    ['Oc', { key: 'Right', control: true }],
    ['Od', { key: 'Left', control: true }],
    ['Oe', { key: 'Clear', control: true }],
    ['[2^', { key: 'Insert', control: true }],
    ['[3^', { key: 'Delete', control: true }],
    ['[5^', { key: 'PageUp', control: true }],
    ['[6^', { key: 'PageDown', control: true }],
    ['[7^', { key: 'Home', control: true }],
    ['[8^', { key: 'End', control: true }],
    // Shift+Tab, which every terminal sends as a back tab.
    ['[Z', { key: 'Tab', shift: true }],
]);

/*
 * The shapes a key's escape sequence takes, from Midnight Commander's lib/tty/key.c:
 *   escape letter; escape [ letter; escape [ modifier letter; escape [ 1 ; modifier letter;
 *   escape [ number character; escape [ number ; modifier character; escape O letter; escape O modifier letter;
 *   escape O 1 ; modifier letter; escape N letter; escape [ [ number ; modifier character;
 *   escape [ [ 1 ; modifier letter; escape escape [ number character; escape escape O letter.
 * The character is usually ~, and rxvt also sends $ and ^. The modifier, when there is one, is 1 more than the sum of
 * Shift 1, Alt 2, Control 4 and Meta 8. Groups: 1 the introducer, 2 the number, 3 its modifier, 4 the closing
 * character, 5 a letter's modifier, 6 the letter. Sticky, so it matches only where the parser stands.
 */
// eslint-disable-next-line no-control-regex -- a key's sequence begins with the escape character, so matching it is the point
const functionKeyPattern = /\x1b+(O|N|\[|\[\[)(?:(\d+)(?:;(\d+))?([~^$])|(?:1;)?(\d+)?([a-zA-Z]))/y;

/*
 * A mouse report in SGR form, which mode 1006 asks for: escape [ <, the button code, the column and the row, then M
 * for a press or any motion, or m for a release. Sticky, as functionKeyPattern is.
 */
// eslint-disable-next-line no-control-regex -- a mouse report begins with the escape character, so matching it is the point
const mouseReportPattern = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/y;

/*
 * Any control sequence ECMA-48 allows: escape [, parameter bytes, intermediate bytes, one final byte. One that names no
 * key, as a terminal's answer to a query or a mouse report nobody asked for, is held whole as one Unknown key rather
 * than read as the separate characters it is made of.
 */
// eslint-disable-next-line no-control-regex -- a control sequence begins with the escape character, so matching it is the point
const controlSequencePattern = /\x1b\[[0-?]*[ -/]*[@-~]/y;

// The bits of a mouse report's button code, as xterm defines them.
const mouseButtonBits = 0b11;
const mouseShiftBit = 1 << 2;
const mouseAltBit = 1 << 3;
const mouseControlBit = 1 << 4;
const mouseMotionBit = 1 << 5;
const mouseWheelBit = 1 << 6;
// Set for buttons 8 to 11, the back and forward buttons some mice have, which no event here names.
const mouseExtraButtonsBit = 1 << 7;
// Each button code's button. A terminal numbers the middle button 1 and the right button 2, and 3 is no button, as
// motion with nothing held reports.
const mouseButtons: readonly StandardInputButtonType[] = ['Main', 'Auxiliary', 'Secondary'];

// Each wheel's button code, the button bits of a report with the wheel bit set.
const scrollDirections: readonly StandardInputScrollDirectionType[] = ['Up', 'Down', 'Left', 'Right'];

// The bits of a key sequence's modifier number, less one, as xterm defines them.
const keyShiftBit = 1;
const keyAltBit = 2;
const keyControlBit = 4;
const keyMetaBit = 8;

// What one character means as a key, by itself: Control+letter as the letter with control, a capital as itself with shift.
function characterMeaning(character: string): KeyMeaningInterface {
    switch(character) {
        // A terminal in raw mode sends carriage return for Enter; line feed is Control+J, and what a pipe sends for it.
        case '\r':
        case '\n':
            return { key: 'Enter', character: undefined, modifierKeys: noModifierKeys };
        case '\t':
            return { key: 'Tab', character: undefined, modifierKeys: noModifierKeys };
        // Delete is what most terminals send for Backspace, and backspace itself is Control+H.
        case '\b':
        case '\x7f':
            return { key: 'Backspace', character: undefined, modifierKeys: noModifierKeys };
        case escapeCharacter:
            return { key: 'Escape', character: undefined, modifierKeys: noModifierKeys };
        case ' ':
            return { key: 'Space', character: ' ', modifierKeys: noModifierKeys };
        // Control+Space and Control+@ both send the null character.
        case '\x00':
            return { key: 'Space', character: ' ', modifierKeys: { ...noModifierKeys, control: true } };
    }
    const code = character.codePointAt(0) ?? 0;
    // Control+A to Control+Z send 1 to 26; the ones that also name a key were answered above.
    if(code >= 0x01 && code <= 0x1a) {
        return {
            key: 'Character',
            character: String.fromCodePoint(code + 0x60),
            modifierKeys: { ...noModifierKeys, control: true },
        };
    }
    const controlPunctuation = controlPunctuationKeys.get(character);
    if(controlPunctuation !== undefined) {
        return { ...controlPunctuation, modifierKeys: { ...noModifierKeys, control: true } };
    }
    // The C1 control characters type nothing and name no key.
    if(code >= 0x80 && code <= 0x9f) {
        return { key: 'Unknown', character: undefined, modifierKeys: noModifierKeys };
    }
    if(character >= 'A' && character <= 'Z') {
        return { key: 'Character', character, modifierKeys: { ...noModifierKeys, shift: true } };
    }
    return { key: punctuationKeys.get(character) ?? 'Character', character, modifierKeys: noModifierKeys };
}

// A key event, from what the key means and the text that sent it.
function keyEvent(meaning: KeyMeaningInterface, sequence: string): StandardInputKeyEventInterface {
    return {
        kind: 'Key',
        key: meaning.key,
        character: meaning.character,
        modifierKeys: meaning.modifierKeys,
        sequence,
    };
}

// The Unknown key a sequence nobody here knows becomes.
function unknownKeyEvent(sequence: string): StandardInputKeyEventInterface {
    return keyEvent({ key: 'Unknown', character: undefined, modifierKeys: noModifierKeys }, sequence);
}

// The key event a match of functionKeyPattern names, with the modifiers its number and its leading escapes carry.
function functionKeyEvent(match: RegExpExecArray): StandardInputKeyEventInterface {
    // The sequence put back together without its leading escapes, its modifier number, or a 1; that means nothing.
    const code = (match[1] ?? '') + (match[2] ?? '') + (match[4] ?? '') + (match[6] ?? '');
    const modifier = Number(match[3] ?? match[5] ?? '1') - 1;
    const known = sequenceKeys.get(code);
    // An escape before the sequence's own is Alt, as an escape before any other key is.
    const escapedTwice = match[0].startsWith(escapeCharacter + escapeCharacter);
    return keyEvent(
        {
            key: known?.key ?? 'Unknown',
            character: undefined,
            modifierKeys: {
                alt: (modifier & keyAltBit) !== 0 || escapedTwice,
                control: (modifier & keyControlBit) !== 0 || known?.control === true,
                shift: (modifier & keyShiftBit) !== 0 || known?.shift === true,
                meta: (modifier & keyMetaBit) !== 0,
            },
        },
        match[0],
    );
}

// The mouse event a match of mouseReportPattern reports, or an Unknown key for a report that names no button here.
function mouseEvent(match: RegExpExecArray): StandardInputEventType {
    const code = Number(match[1]);
    const position = { column: Number(match[2]), row: Number(match[3]) };
    const modifierKeys = {
        alt: (code & mouseAltBit) !== 0,
        control: (code & mouseControlBit) !== 0,
        shift: (code & mouseShiftBit) !== 0,
        meta: false,
    };
    if((code & mouseExtraButtonsBit) !== 0) {
        return unknownKeyEvent(match[0]);
    }
    if((code & mouseWheelBit) !== 0) {
        return {
            kind: 'Scroll',
            // The button bits are 0 to 3, each a direction, so the fallback is never taken.
            direction: scrollDirections[code & mouseButtonBits] ?? 'Down',
            position,
            modifierKeys,
            sequence: match[0],
        };
    }
    const button = mouseButtons[code & mouseButtonBits];
    if((code & mouseMotionBit) !== 0) {
        if(button === undefined) {
            return { kind: 'Hover', position, modifierKeys, sequence: match[0] };
        }
        return { kind: 'Drag', button, position, modifierKeys, sequence: match[0] };
    }
    // A press or release with no button is the older X10 form's release, which SGR reports never send.
    if(button === undefined) {
        return unknownKeyEvent(match[0]);
    }
    return {
        kind: 'Press',
        phase: match[4] === 'M' ? 'Down' : 'Up',
        button,
        position,
        modifierKeys,
        sequence: match[0],
    };
}

// Matches a sticky pattern where the parser stands, or answers null.
function matchAt(pattern: RegExp, text: string, index: number): RegExpExecArray | null {
    pattern.lastIndex = index;
    return pattern.exec(text);
}

// The one event that starts with the escape at index, and how many characters of the text it took.
function escapedEvent(
    text: string,
    index: number,
    options: StandardInputParseOptionsInterface,
): { readonly event: StandardInputEventType; readonly length: number } {
    const mouseReport = options.mouse ? matchAt(mouseReportPattern, text, index) : null;
    if(mouseReport !== null) {
        return { event: mouseEvent(mouseReport), length: mouseReport[0].length };
    }
    const functionKey = matchAt(functionKeyPattern, text, index);
    if(functionKey !== null) {
        return { event: functionKeyEvent(functionKey), length: functionKey[0].length };
    }
    const controlSequence = matchAt(controlSequencePattern, text, index);
    if(controlSequence !== null) {
        return { event: unknownKeyEvent(controlSequence[0]), length: controlSequence[0].length };
    }
    // An escape before one more key is that key with Alt: Alt+A, Alt+Backspace, Alt+Escape.
    const nextCode = text.codePointAt(index + 1);
    if(nextCode !== undefined) {
        const nextCharacter = String.fromCodePoint(nextCode);
        const meaning = characterMeaning(nextCharacter);
        const sequence = escapeCharacter + nextCharacter;
        return {
            event: keyEvent({ ...meaning, modifierKeys: { ...meaning.modifierKeys, alt: true } }, sequence),
            length: sequence.length,
        };
    }
    return { event: keyEvent(characterMeaning(escapeCharacter), escapeCharacter), length: 1 };
}

/*
 * Every event in one chunk of a terminal's raw input, in the order it was sent. A chunk is read whole and on its own,
 * so a sequence split across two chunks reads as the keys its halves are; a terminal writes each sequence in one write,
 * which a reader takes in one chunk.
 */
export function parseStandardInput(
    text: string,
    options: StandardInputParseOptionsInterface,
): StandardInputEventType[] {
    const events: StandardInputEventType[] = [];
    let index = 0;
    while(index < text.length) {
        if(text[index] === escapeCharacter) {
            const escaped = escapedEvent(text, index, options);
            events.push(escaped.event);
            index += escaped.length;
            continue;
        }
        // One character at a time by code point, so a character outside the Basic Multilingual Plane stays whole.
        const character = String.fromCodePoint(text.codePointAt(index) ?? 0);
        events.push(keyEvent(characterMeaning(character), character));
        index += character.length;
    }
    return events;
}

/*
 * Whether the event is Control+C. A terminal in raw mode sends it as the character 3 rather than sending the program
 * `SIGINT`, so a program that should end on Control+C watches for it, stops listening to give the terminal back, and
 * ends as it would on `SIGINT`.
 */
export function isStandardInputInterrupt(event: StandardInputEventType): boolean {
    return event.kind === 'Key' && event.sequence === '\x03';
}
