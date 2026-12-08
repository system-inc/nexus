// Holds readStandardInputEvents to the terminal it gives back, however its loop ends, with a stand-in terminal that
// records what was done to it, never this process's own.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { readStandardInputEvents } from '@nexus/source/system/standard-streams/StandardInputEventReading';
import { isStandardInputInterrupt } from '@nexus/source/system/standard-streams/StandardInputEvents';
import { Test } from '@nexus/source/testing/Test';

// A terminal's input and output as reading meets them, with what was done to each.
interface FakeTerminalInterface {
    readonly input: {
        readonly isTTY: true;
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
    // Sends a chunk as the terminal would, to every reader listening.
    readonly send: (chunk: string) => void;
    readonly listeners: Set<(chunk: string | Uint8Array) => void>;
    readonly rawModes: boolean[];
    readonly written: string[];
}

function fakeTerminal(): FakeTerminalInterface {
    const listeners = new Set<(chunk: string | Uint8Array) => void>();
    const rawModes: boolean[] = [];
    const written: string[] = [];
    const input: FakeTerminalInterface['input'] = {
        isTTY: true,
        isRaw: false,
        readableFlowing: null,
        setRawMode: function(mode) {
            rawModes.push(mode);
            input.isRaw = mode;
        },
        setEncoding: function() {
            // Every chunk the case sends is already text.
        },
        on: function(event, listener) {
            listeners.add(listener);
            input.readableFlowing = true;
        },
        off: function(event, listener) {
            listeners.delete(listener);
        },
        pause: function() {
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
            for(const listener of listeners) {
                listener(chunk);
            }
        },
        listeners,
        rawModes,
        written,
    };
}

Test.group('readStandardInputEvents', function() {
    Test.case('answers each event in order, those sent while the loop was busy included', async function() {
        const terminal = fakeTerminal();
        const sequences: string[] = [];
        setImmediate(function() {
            terminal.send('a');
        });

        for await(const event of readStandardInputEvents({ input: terminal.input, output: terminal.output })) {
            sequences.push(event.sequence);
            if(event.sequence === 'a') {
                // Sent while the loop is busy with its first event, so they wait for it.
                terminal.send('bc');
                setImmediate(function() {
                    terminal.send('\x03');
                });
            }
            if(isStandardInputInterrupt(event)) {
                break;
            }
        }

        Assert.equal(sequences, ['a', 'b', 'c', '\x03']);
    });

    Test.case('gives the terminal back when the loop breaks', async function() {
        const terminal = fakeTerminal();
        const sequences: string[] = [];
        setImmediate(function() {
            terminal.send('aq');
        });

        for await(const event of readStandardInputEvents({
            mouse: true,
            input: terminal.input,
            output: terminal.output,
        })) {
            sequences.push(event.sequence);
            Assert.equal(terminal.rawModes, [true], 'in raw mode while the loop runs');
            if(event.sequence === 'q') {
                break;
            }
        }

        Assert.equal(sequences, ['a', 'q']);
        Assert.equal(terminal.rawModes, [true, false]);
        Assert.equal(terminal.written, ['\x1b[?1003h\x1b[?1015h\x1b[?1006h', '\x1b[?1006l\x1b[?1015l\x1b[?1003l']);
        Assert.equal(terminal.listeners.size, 0);
        Assert.equal(terminal.input.readableFlowing, false);
    });

    Test.case('gives the terminal back when the loop throws, and lets the throw go on up', async function() {
        const terminal = fakeTerminal();
        const exitListenersBefore = process.listenerCount('exit');
        setImmediate(function() {
            terminal.send('ax');
        });

        await Assert.rejects(
            (async function() {
                for await(const event of readStandardInputEvents({ input: terminal.input, output: terminal.output })) {
                    Assert.equal(process.listenerCount('exit'), exitListenersBefore + 1, 'given back on exit too');
                    if(event.sequence === 'x') {
                        throw new TypeError(`no handler for ${event.sequence}`);
                    }
                }
            })(),
            { name: 'TypeError', message: /no handler for x/u },
        );

        Assert.equal(terminal.rawModes, [true, false]);
        Assert.equal(terminal.listeners.size, 0);
        Assert.equal(process.listenerCount('exit'), exitListenersBefore, 'the exit listener goes with the loop');
    });

    Test.case('touches the terminal only once the loop asks for its first event', async function() {
        const terminal = fakeTerminal();

        const events = readStandardInputEvents({ input: terminal.input, output: terminal.output });
        Assert.equal(terminal.rawModes, []);

        const first = events.next();
        terminal.send('k');
        const answered = await first;
        Assert.equal(answered.done === false ? answered.value.sequence : 'done', 'k');
        await events.return();

        Assert.equal(terminal.rawModes, [true, false]);
    });
});
