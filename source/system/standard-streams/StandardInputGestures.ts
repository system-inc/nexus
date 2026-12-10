/*
 * What a run of mouse events means together: a press that went down and came back up, the second, third or fourth such
 * press in quick succession, and the start and end of a drag. `createStandardInputGestures` answers a reader that is
 * fed each event parseStandardInput answered, in order, and answers the gestures that event completes. It holds what it
 * has seen and reads the time from the clock it is given, so a test moves the clock by hand.
 */

// Dependencies - Nexus
import type {
    StandardInputButtonType,
    StandardInputEventType,
    StandardInputModifierKeysInterface,
    StandardInputPositionInterface,
    StandardInputPressEventInterface,
} from '@nexus/source/system/standard-streams/StandardInputEvents';
import type { ClockAdapterInterface } from '@nexus/source/time/Clock';
import { currentClock } from '@nexus/source/time/Clock';

// How many presses in quick succession a press completes: 2 is a double press, 3 a triple, 4 a quadruple.
export type StandardInputPressCountType = 1 | 2 | 3 | 4;

/*
 * A press, answered when it comes back up, a drag's release included. count says where it falls in a run of quick
 * presses of one button, so a caller that wants every press takes them all and one that wants a double press takes
 * count 2.
 */
export interface StandardInputPressGestureInterface {
    readonly kind: 'Press';
    readonly count: StandardInputPressCountType;
    readonly button: StandardInputButtonType;
    // Where the press came back up.
    readonly position: StandardInputPositionInterface;
    readonly modifierKeys: StandardInputModifierKeysInterface;
}

// A drag's start, answered with the first motion after a press went down, where and how that press went down.
export interface StandardInputDragStartGestureInterface {
    readonly kind: 'DragStart';
    readonly button: StandardInputButtonType;
    readonly position: StandardInputPositionInterface;
    readonly modifierKeys: StandardInputModifierKeysInterface;
}

// A drag's end, answered when its press comes back up, where it came up.
export interface StandardInputDragEndGestureInterface {
    readonly kind: 'DragEnd';
    readonly button: StandardInputButtonType;
    readonly position: StandardInputPositionInterface;
    readonly modifierKeys: StandardInputModifierKeysInterface;
}

export type StandardInputGestureType =
    StandardInputPressGestureInterface | StandardInputDragStartGestureInterface | StandardInputDragEndGestureInterface;

export interface StandardInputGesturesOptionsInterface {
    // Where the time of each event is read. Absent is the clock in effect when the reader is made.
    readonly clock?: ClockAdapterInterface;
}

export interface StandardInputGesturesInterface {
    // The gestures the event completes, in the order they happened; none for most events.
    readonly feed: (event: StandardInputEventType) => StandardInputGestureType[];
}

/*
 * A press that comes back up sooner than this after the last one, of the same button, counts as the next in a run, as
 * the framework's StandardInputEventManager counted a double press. The run stops at four, and the press after a fourth
 * starts a new one.
 */
const quickPressMilliseconds = 200;

// The count of the press after one of this count in a run: the next, or 1 after a fourth, which starts a new run.
function nextPressCount(count: StandardInputPressCountType): StandardInputPressCountType {
    switch(count) {
        case 1:
            return 2;
        case 2:
            return 3;
        case 3:
            return 4;
        case 4:
            return 1;
    }
}

export function createStandardInputGestures(
    options: StandardInputGesturesOptionsInterface = {},
): StandardInputGesturesInterface {
    const clock = options.clock ?? currentClock();
    // The press that went down and hasn't come up or moved yet, which a motion turns into a drag's start.
    let pressDown: StandardInputPressEventInterface | undefined;
    // Whether a drag is under way, so its press coming up ends it.
    let dragging = false;
    // The last press that came up, when on the clock's elapsed time, and its place in its run.
    let lastPress:
        | {
              readonly button: StandardInputButtonType;
              readonly atInMilliseconds: number;
              readonly count: StandardInputPressCountType;
          }
        | undefined;

    return {
        feed: function(event) {
            if(event.kind === 'Press' && event.phase === 'Down') {
                pressDown = event;
                return [];
            }
            if(event.kind === 'Press') {
                // Read on elapsed time, since what counts is how long passed between presses, which the machine
                // setting its clock doesn't change.
                const elapsedInMilliseconds = clock.elapsedInMilliseconds();
                const count =
                    lastPress !== undefined &&
                    lastPress.button === event.button &&
                    elapsedInMilliseconds - lastPress.atInMilliseconds < quickPressMilliseconds
                        ? nextPressCount(lastPress.count)
                        : 1;
                lastPress = { button: event.button, atInMilliseconds: elapsedInMilliseconds, count };
                pressDown = undefined;
                const gestures: StandardInputGestureType[] = [
                    {
                        kind: 'Press',
                        count,
                        button: event.button,
                        position: event.position,
                        modifierKeys: event.modifierKeys,
                    },
                ];
                if(dragging) {
                    dragging = false;
                    gestures.push({
                        kind: 'DragEnd',
                        button: event.button,
                        position: event.position,
                        modifierKeys: event.modifierKeys,
                    });
                }
                return gestures;
            }
            // A drag the reader never saw go down, as one that began before it was fed, has no start to answer.
            if(event.kind === 'Drag' && pressDown !== undefined) {
                const dragStart: StandardInputDragStartGestureInterface = {
                    kind: 'DragStart',
                    button: pressDown.button,
                    position: pressDown.position,
                    modifierKeys: pressDown.modifierKeys,
                };
                pressDown = undefined;
                dragging = true;
                return [dragStart];
            }
            return [];
        },
    };
}
