/*
 * Reading a person's keys, and their mouse when asked, as a loop: `readStandardInputEvents` answers each event
 * listenToStandardInput hears, in order, to a `for await` loop, and gives the terminal back as it was found when the
 * loop ends, however it ends. A `break` or a `return` in the loop's body ends it, and so does a throw, since a `for
 * await` loop that leaves early always tells its iterator so, and the iterator's cleanup is where the terminal is given
 * back. A callback that listens can't promise that: a throw in it escapes into the stream's event, past any cleanup of
 * the caller's, and leaves the terminal in raw mode with mouse reporting on.
 *
 * A process that ends inside the loop, by process.exit or an uncaught error elsewhere, never finishes the loop, so the
 * terminal is also given back as the process exits: Node puts back a terminal's mode then, but not what was written to
 * it, and mouse reporting left on prints the mouse's codes into the shell.
 */

// Dependencies - Nexus
import type { StandardInputEventType } from '@nexus/source/system/standard-streams/StandardInputEvents';
import type {
    StandardInputListeningInputInterface,
    StandardInputListeningOutputInterface,
} from '@nexus/source/system/standard-streams/StandardInputListening';
import { listenToStandardInput } from '@nexus/source/system/standard-streams/StandardInputListening';

export interface StandardInputEventReadingOptionsInterface {
    // Turns mouse reporting on while reading, so presses, motion and the wheel arrive as events. Absent is off.
    readonly mouse?: boolean;
    // Absent is process.stdin.
    readonly input?: StandardInputListeningInputInterface;
    // Absent is process.stdout.
    readonly output?: StandardInputListeningOutputInterface;
}

/**
 * Each key and mouse event the person sends, in order, for as long as the loop reading them runs. Raw mode turns off
 * the terminal's own Control+C, so it arrives as a key: a loop that should end on it watches for it with
 * isStandardInputInterrupt and breaks.
 *
 * @example
 * for await(const event of readStandardInputEvents()) {
 *     if(isStandardInputInterrupt(event)) break;
 *     if(event.kind === 'Key' && event.key === 'Up') moveUp();
 * }
 */
export async function* readStandardInputEvents(
    options: StandardInputEventReadingOptionsInterface = {},
): AsyncGenerator<StandardInputEventType, void, undefined> {
    // Events heard and not yet handed to the loop, which may be busy with an earlier one when the next key arrives.
    const heard: StandardInputEventType[] = [];
    // Wakes the loop waiting for its next event, when it is waiting.
    let wake: (() => void) | undefined;
    const listener = listenToStandardInput({
        ...options,
        handle: function(event) {
            heard.push(event);
            wake?.();
        },
    });
    const giveBackOnExit = function(): void {
        listener.stop();
    };
    process.once('exit', giveBackOnExit);
    try {
        while(true) {
            const event = heard.shift();
            if(event !== undefined) {
                yield event;
                continue;
            }
            await new Promise<void>(function(resolve) {
                wake = resolve;
            });
            wake = undefined;
        }
    }
    finally {
        process.off('exit', giveBackOnExit);
        listener.stop();
    }
}
