/*
 * Listening to a person at a terminal, key by key and, when asked, to their mouse: `listenToStandardInput` puts the
 * terminal's input in raw mode, so each key arrives as it is pressed rather than a line at a time, reads it as UTF-8,
 * and hands every event parseStandardInput reads in it to the caller, with the gestures they complete. It answers a
 * listener whose stop gives the terminal back as it was found.
 *
 * Raw mode turns off the terminal's own handling of Control+C, so it arrives as a key rather than as `SIGINT`, and
 * nothing here ends the program for it. A caller that should end on Control+C watches for it with
 * isStandardInputInterrupt, calls stop, then ends as it would on `SIGINT`.
 *
 * A program ending without stop leaves mouse reporting on, and the terminal then prints the mouse's codes into the
 * shell; Node puts a terminal's mode back as the process exits, but not what was written to it. Call stop before ending.
 */

// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import type { StandardInputEventType } from '@nexus/source/system/standard-streams/StandardInputEvents';
import { parseStandardInput } from '@nexus/source/system/standard-streams/StandardInputEvents';
import type { StandardInputGestureType } from '@nexus/source/system/standard-streams/StandardInputGestures';
import { createStandardInputGestures } from '@nexus/source/system/standard-streams/StandardInputGestures';
import type { ClockAdapterInterface } from '@nexus/source/time/Clock';

/*
 * What listening needs of the input: process.stdin's shape, which a test meets with a stand-in. Its members are
 * spelled as Node spells them (`isTTY`, `isRaw`, `setRawMode`, `readableFlowing`), so process.stdin fits as it is.
 */
export interface StandardInputListeningInputInterface {
    // Whether the input is a terminal, which alone has a raw mode. A pipe is read as it is.
    readonly isTTY?: boolean;
    // Whether the terminal is in raw mode, put back when listening stops.
    readonly isRaw?: boolean;
    // Whether the stream was already flowing to another reader: null before anyone read it, false when paused.
    readonly readableFlowing?: boolean | null;
    readonly setRawMode?: (mode: boolean) => unknown;
    readonly setEncoding: (encoding: 'utf8') => unknown;
    readonly on: (event: 'data', listener: (chunk: string | Uint8Array) => void) => unknown;
    readonly off: (event: 'data', listener: (chunk: string | Uint8Array) => void) => unknown;
    readonly pause: () => unknown;
    readonly resume: () => unknown;
}

// What listening needs of the output: where the codes that turn mouse reporting on and off are written.
export interface StandardInputListeningOutputInterface {
    readonly write: (text: string) => unknown;
}

export interface StandardInputListeningOptionsInterface {
    // Turns mouse reporting on while listening, so presses, motion and the wheel arrive as events. Absent is off.
    readonly mouse?: boolean;
    // Told each event, in the order the terminal sent them.
    readonly handle: (event: StandardInputEventType) => void;
    // Told each gesture, right after the event that completed it. Absent, no gestures are read.
    readonly handleGesture?: (gesture: StandardInputGestureType) => void;
    // Absent is process.stdin.
    readonly input?: StandardInputListeningInputInterface;
    // Absent is process.stdout.
    readonly output?: StandardInputListeningOutputInterface;
    // Where the gestures read the time. Absent is the clock in effect when listening starts.
    readonly clock?: ClockAdapterInterface;
}

// A listener in progress. Stopping twice does nothing the second time.
export interface StandardInputListenerInterface {
    readonly stop: () => void;
}

/*
 * The codes that turn mouse reporting on: 1003 reports every press, release and motion; 1015 asks for urxvt's
 * coordinates, since 1003's own form sends each one as a byte, which past 95 isn't UTF-8; and 1006 asks for SGR's, set last so a terminal that knows both reports in
 * SGR, the one form parseStandardInput reads.
 */
const mouseReportingOn = '\x1b[?1003h\x1b[?1015h\x1b[?1006h';

// The codes that turn each back off, last first.
const mouseReportingOff = '\x1b[?1006l\x1b[?1015l\x1b[?1003l';

export function listenToStandardInput(options: StandardInputListeningOptionsInterface): StandardInputListenerInterface {
    const input = options.input ?? process.stdin;
    const output = options.output ?? process.stdout;
    const mouse = options.mouse === true;
    const gestures =
        options.handleGesture === undefined
            ? undefined
            : createStandardInputGestures(options.clock === undefined ? {} : { clock: options.clock });
    // What was found, to give back on stop.
    const rawModeFound = input.isRaw === true;
    const flowingFound = input.readableFlowing === true;
    const setsRawMode = input.isTTY === true && input.setRawMode !== undefined;

    const listener = function(chunk: string | Uint8Array): void {
        // setEncoding makes every chunk text, decoded across chunk boundaries; bytes come only from a stream that
        // ignored it.
        const text = typeof chunk === 'string' ? chunk : bytesToUtf8(chunk);
        for(const event of parseStandardInput(text, { mouse })) {
            options.handle(event);
            for(const gesture of gestures?.feed(event) ?? []) {
                options.handleGesture?.(gesture);
            }
        }
    };

    if(setsRawMode) {
        input.setRawMode?.(true);
    }
    input.setEncoding('utf8');
    if(mouse) {
        output.write(mouseReportingOn);
    }
    input.on('data', listener);
    // A stream paused by hand, as a question asked before leaves process.stdin, stays paused when a data listener
    // arrives, and would never hand over a key.
    if(input.readableFlowing === false) {
        input.resume();
    }

    let stopped = false;
    return {
        stop: function() {
            if(stopped) {
                return;
            }
            stopped = true;
            input.off('data', listener);
            if(mouse) {
                output.write(mouseReportingOff);
            }
            if(setsRawMode) {
                input.setRawMode?.(rawModeFound);
            }
            // A stream left flowing with no reader keeps the process from ending, so one this call set flowing is paused.
            if(!flowingFound) {
                input.pause();
            }
        },
    };
}
