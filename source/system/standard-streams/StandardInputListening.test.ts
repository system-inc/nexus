// Holds listenToStandardInput to what it does to a terminal and gives back, with stand-ins for the terminal's input and
// output that record every call, never this process's own.

// Dependencies - Node
import * as NodeEvents from 'node:events';

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import type { StandardInputEventType } from '@nexus/source/system/standard-streams/StandardInputEvents';
import type { StandardInputGestureType } from '@nexus/source/system/standard-streams/StandardInputGestures';
import { listenToStandardInput } from '@nexus/source/system/standard-streams/StandardInputListening';
import { Test } from '@nexus/source/testing/Test';

// A terminal's input and output as listening meets them, with what was done to each.
interface FakeTerminalInterface {
    readonly input: {
        isTTY: boolean;
        isRaw: boolean;
        readableFlowing: boolean | null;
        readonly setRawMode: (mode: boolean) => void;
        readonly setEncoding: (encoding: 'utf8') => void;
        readonly on: (event: 'data', listener: (chunk: string | Uint8Array) => void) => void;
        readonly off: (event: 'data', listener: (chunk: string | Uint8Array) => void) => void;
        readonly pause: () => void;
        readonly resume: () => void;
    };
    readonly output: { readonly write: (text: string) => void };
    // Sends a chunk as the terminal would.
    readonly send: (chunk: string | Uint8Array) => void;
    readonly listenerCount: () => number;
    readonly rawModes: boolean[];
    readonly encodings: string[];
    readonly written: string[];
    readonly pauses: { count: number };
}

function fakeTerminal(found: {
    readonly isTTY: boolean;
    readonly isRaw: boolean;
    readonly flowing: boolean | null;
}): FakeTerminalInterface {
    const emitter = new NodeEvents.EventEmitter();
    const rawModes: boolean[] = [];
    const encodings: string[] = [];
    const written: string[] = [];
    const pauses = { count: 0 };
    const input: FakeTerminalInterface['input'] = {
        isTTY: found.isTTY,
        isRaw: found.isRaw,
        readableFlowing: found.flowing,
        setRawMode: function(mode) {
            rawModes.push(mode);
            input.isRaw = mode;
        },
        setEncoding: function(encoding) {
            encodings.push(encoding);
        },
        // As a Node stream does, a data listener sets the stream flowing unless it was paused by hand.
        on: function(event, listener) {
            emitter.on(event, listener);
            if(input.readableFlowing !== false) {
                input.readableFlowing = true;
            }
        },
        off: function(event, listener) {
            emitter.off(event, listener);
        },
        pause: function() {
            pauses.count += 1;
            input.readableFlowing = false;
        },
        resume: function() {
            input.readableFlowing = true;
        },
    };
    return {
        input,
        output: {
            write: function(text) {
                written.push(text);
            },
        },
        send: function(chunk) {
            emitter.emit('data', chunk);
        },
        listenerCount: function() {
            return emitter.listenerCount('data');
        },
        rawModes,
        encodings,
        written,
        pauses,
    };
}

// The handler of a case that watches what listening does to the terminal rather than what it hears.
function ignoreEvent(): void {
    // Nothing: the case's assertions read the stand-in terminal.
}

Test.group('listenToStandardInput', function() {
    Test.case('puts a terminal in raw mode as UTF-8 and gives it back as found on stop', function() {
        const terminal = fakeTerminal({ isTTY: true, isRaw: false, flowing: null });
        const listener = listenToStandardInput({
            handle: ignoreEvent,
            input: terminal.input,
            output: terminal.output,
        });
        Assert.equal(terminal.rawModes, [true]);
        Assert.equal(terminal.encodings, ['utf8']);
        Assert.equal(terminal.listenerCount(), 1);
        listener.stop();
        Assert.equal(terminal.rawModes, [true, false]);
        Assert.equal(terminal.listenerCount(), 0);
        Assert.equal(terminal.pauses.count, 1, 'a stream this call set flowing is paused, so the process may end');
        Assert.equal(terminal.written, [], 'nothing is written when the mouse was not asked for');
    });

    Test.case('leaves a terminal found in raw mode in raw mode, and a stream found flowing flowing', function() {
        const terminal = fakeTerminal({ isTTY: true, isRaw: true, flowing: true });
        listenToStandardInput({ handle: ignoreEvent, input: terminal.input, output: terminal.output }).stop();
        Assert.equal(terminal.rawModes, [true, true]);
        Assert.equal(terminal.pauses.count, 0);
    });

    Test.case('sets flowing a stream a question left paused, and pauses it again on stop', function() {
        const terminal = fakeTerminal({ isTTY: true, isRaw: false, flowing: false });
        const listener = listenToStandardInput({
            handle: ignoreEvent,
            input: terminal.input,
            output: terminal.output,
        });
        Assert.equal(terminal.input.readableFlowing, true, 'a paused stream would never hand over a key');

        listener.stop();

        Assert.equal(terminal.input.readableFlowing, false);
    });

    Test.case('reads a pipe without a raw mode', function() {
        const terminal = fakeTerminal({ isTTY: false, isRaw: false, flowing: null });
        const events: StandardInputEventType[] = [];
        const listener = listenToStandardInput({
            handle: function(event) {
                events.push(event);
            },
            input: terminal.input,
            output: terminal.output,
        });
        terminal.send('ok');
        listener.stop();
        Assert.equal(terminal.rawModes, []);
        Assert.count(events, 2);
    });

    Test.case('hands every event in each chunk to the caller in order', function() {
        const terminal = fakeTerminal({ isTTY: true, isRaw: false, flowing: null });
        const sequences: string[] = [];
        const listener = listenToStandardInput({
            handle: function(event) {
                sequences.push(event.sequence);
            },
            input: terminal.input,
            output: terminal.output,
        });
        terminal.send('ab');
        terminal.send('\x1b[A');
        terminal.send(utf8ToBytes('é'));
        terminal.send('\x03');
        listener.stop();
        terminal.send('c');
        Assert.equal(sequences, ['a', 'b', '\x1b[A', 'é', '\x03'], 'nothing is heard after stop');
    });

    Test.case('turns mouse reporting on when asked, reads its reports, and turns it off on stop', function() {
        const terminal = fakeTerminal({ isTTY: true, isRaw: false, flowing: null });
        const kinds: string[] = [];
        const listener = listenToStandardInput({
            mouse: true,
            handle: function(event) {
                kinds.push(event.kind);
            },
            input: terminal.input,
            output: terminal.output,
        });
        Assert.equal(terminal.written, ['\x1b[?1003h\x1b[?1015h\x1b[?1006h']);
        terminal.send('\x1b[<0;1;1M\x1b[<0;1;1m');
        listener.stop();
        Assert.equal(kinds, ['Press', 'Press']);
        Assert.equal(terminal.written, ['\x1b[?1003h\x1b[?1015h\x1b[?1006h', '\x1b[?1006l\x1b[?1015l\x1b[?1003l']);
    });

    Test.case('reads mouse reports as Unknown keys when the mouse was not asked for', function() {
        const terminal = fakeTerminal({ isTTY: true, isRaw: false, flowing: null });
        const keys: string[] = [];
        const listener = listenToStandardInput({
            handle: function(event) {
                keys.push(event.kind === 'Key' ? event.key : event.kind);
            },
            input: terminal.input,
            output: terminal.output,
        });
        terminal.send('\x1b[<0;1;1M');
        listener.stop();
        Assert.equal(keys, ['Unknown']);
    });

    Test.case(
        'hands each gesture right after the event that completed it, timed by the clock given',
        function(testContext) {
            const terminal = fakeTerminal({ isTTY: true, isRaw: false, flowing: null });
            const heard: string[] = [];
            const listener = listenToStandardInput({
                mouse: true,
                handle: function(event) {
                    heard.push(event.kind);
                },
                handleGesture: function(gesture: StandardInputGestureType) {
                    heard.push(gesture.kind === 'Press' ? `Press ${String(gesture.count)}` : gesture.kind);
                },
                input: terminal.input,
                output: terminal.output,
                clock: testContext.clock,
            });
            terminal.send('\x1b[<0;1;1M\x1b[<0;1;1m');
            testContext.clock.advance(100);
            terminal.send('\x1b[<0;1;1M\x1b[<0;1;1m');
            listener.stop();
            Assert.equal(heard, ['Press', 'Press', 'Press 1', 'Press', 'Press', 'Press 2']);
        },
    );

    Test.case('stops only once', function() {
        const terminal = fakeTerminal({ isTTY: true, isRaw: false, flowing: null });
        const listener = listenToStandardInput({
            mouse: true,
            handle: ignoreEvent,
            input: terminal.input,
            output: terminal.output,
        });
        listener.stop();
        listener.stop();
        Assert.equal(terminal.rawModes, [true, false]);
        Assert.count(terminal.written, 2);
        Assert.equal(terminal.pauses.count, 1);
    });
});
