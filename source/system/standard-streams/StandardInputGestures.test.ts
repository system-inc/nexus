// Holds createStandardInputGestures to the presses, runs of presses and drags a stream of mouse events makes, with the
// case's own clock moved by hand between them.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type {
    StandardInputButtonType,
    StandardInputEventType,
    StandardInputModifierKeysInterface,
} from '@nexus/source/system/standard-streams/StandardInputEvents';
import { parseStandardInput } from '@nexus/source/system/standard-streams/StandardInputEvents';
import type { StandardInputGestureType } from '@nexus/source/system/standard-streams/StandardInputGestures';
import { createStandardInputGestures } from '@nexus/source/system/standard-streams/StandardInputGestures';
import type { ClockManualAdapter } from '@nexus/source/testing/ClockManualAdapter';
import { Test } from '@nexus/source/testing/Test';

const noModifierKeys: StandardInputModifierKeysInterface = { alt: false, control: false, shift: false, meta: false };

// The one event a mouse report reads as.
function mouseEvent(report: string): StandardInputEventType {
    const events = parseStandardInput(report, { mouse: true });
    const event = events[0];
    Assert.count(events, 1);
    return Assert.exists(event);
}

// What a press of the main button at a column of row 1 answers when it comes up.
function pressGesture(
    count: 1 | 2 | 3 | 4,
    column: number,
    button: StandardInputButtonType = 'Main',
): StandardInputGestureType {
    return { kind: 'Press', count, button, position: { column, row: 1 }, modifierKeys: noModifierKeys };
}

// Feeds each report, moving the clock by its wait first, and answers every gesture fed back, in order.
function feedAll(
    clock: ClockManualAdapter,
    steps: readonly { readonly waitInMilliseconds: number; readonly report: string }[],
): StandardInputGestureType[] {
    const gestures = createStandardInputGestures({ clock });
    return steps.flatMap(function(step) {
        clock.advance(step.waitInMilliseconds);
        return gestures.feed(mouseEvent(step.report));
    });
}

// A click of the main button at column 1, row 1: down, then up after the wait.
function click(waitInMilliseconds: number): { readonly waitInMilliseconds: number; readonly report: string }[] {
    return [
        { waitInMilliseconds, report: '\x1b[<0;1;1M' },
        { waitInMilliseconds: 0, report: '\x1b[<0;1;1m' },
    ];
}

Test.group('createStandardInputGestures', function() {
    Test.case('answers a press when it comes back up, not when it goes down', function(testContext) {
        const gestures = createStandardInputGestures({ clock: testContext.clock });
        Assert.equal(gestures.feed(mouseEvent('\x1b[<2;5;1M')), []);
        Assert.equal(gestures.feed(mouseEvent('\x1b[<2;6;1m')), [pressGesture(1, 6, 'Secondary')]);
    });

    Test.table(
        'counts a press up sooner than 200 milliseconds after the last as the next in a run',
        [
            { name: 'second press at 199 milliseconds', waitInMilliseconds: 199, expectedCount: 2 },
            { name: 'second press at 200 milliseconds', waitInMilliseconds: 200, expectedCount: 1 },
            { name: 'second press at once', waitInMilliseconds: 0, expectedCount: 2 },
        ] satisfies readonly {
            readonly name: string;
            readonly waitInMilliseconds: number;
            readonly expectedCount: 1 | 2;
        }[],
        function(testContext, row) {
            Assert.equal(feedAll(testContext.clock, [...click(0), ...click(row.waitInMilliseconds)]), [
                pressGesture(1, 1),
                pressGesture(row.expectedCount, 1),
            ]);
        },
    );

    Test.case('counts a run up to a quadruple press, and starts a new run with the fifth', function(testContext) {
        Assert.equal(
            feedAll(testContext.clock, [
                ...click(0),
                ...click(100),
                ...click(100),
                ...click(100),
                ...click(100),
                ...click(100),
            ]),
            [
                pressGesture(1, 1),
                pressGesture(2, 1),
                pressGesture(3, 1),
                pressGesture(4, 1),
                pressGesture(1, 1),
                pressGesture(2, 1),
            ],
        );
    });

    Test.case('measures a run from each press up, not from its first', function(testContext) {
        Assert.equal(feedAll(testContext.clock, [...click(0), ...click(150), ...click(150)]), [
            pressGesture(1, 1),
            pressGesture(2, 1),
            pressGesture(3, 1),
        ]);
    });

    Test.case('starts a new run when another button is pressed', function(testContext) {
        Assert.equal(
            feedAll(testContext.clock, [
                ...click(0),
                { waitInMilliseconds: 50, report: '\x1b[<2;1;1M' },
                { waitInMilliseconds: 0, report: '\x1b[<2;1;1m' },
            ]),
            [pressGesture(1, 1), pressGesture(1, 1, 'Secondary')],
        );
    });

    Test.case('starts a drag at the first motion after a press, where the press went down', function(testContext) {
        Assert.equal(
            feedAll(testContext.clock, [
                { waitInMilliseconds: 0, report: '\x1b[<16;3;4M' },
                { waitInMilliseconds: 10, report: '\x1b[<48;4;4M' },
                { waitInMilliseconds: 10, report: '\x1b[<48;5;4M' },
                { waitInMilliseconds: 10, report: '\x1b[<0;6;4m' },
            ]),
            [
                {
                    kind: 'DragStart',
                    button: 'Main',
                    position: { column: 3, row: 4 },
                    modifierKeys: { ...noModifierKeys, control: true },
                },
                {
                    kind: 'Press',
                    count: 1,
                    button: 'Main',
                    position: { column: 6, row: 4 },
                    modifierKeys: noModifierKeys,
                },
                { kind: 'DragEnd', button: 'Main', position: { column: 6, row: 4 }, modifierKeys: noModifierKeys },
            ],
        );
    });

    Test.case('answers no drag start for motion it never saw go down', function(testContext) {
        Assert.equal(
            feedAll(testContext.clock, [
                { waitInMilliseconds: 0, report: '\x1b[<32;4;4M' },
                { waitInMilliseconds: 0, report: '\x1b[<0;5;4m' },
            ]),
            [
                {
                    kind: 'Press',
                    count: 1,
                    button: 'Main',
                    position: { column: 5, row: 4 },
                    modifierKeys: noModifierKeys,
                },
            ],
        );
    });

    Test.case('ends a drag only once', function(testContext) {
        Assert.equal(
            feedAll(testContext.clock, [
                { waitInMilliseconds: 0, report: '\x1b[<0;1;1M' },
                { waitInMilliseconds: 0, report: '\x1b[<32;2;1M' },
                { waitInMilliseconds: 0, report: '\x1b[<0;2;1m' },
                { waitInMilliseconds: 500, report: '\x1b[<0;2;1M' },
                { waitInMilliseconds: 0, report: '\x1b[<0;2;1m' },
            ]).map(function(gesture) {
                return gesture.kind;
            }),
            ['DragStart', 'Press', 'DragEnd', 'Press'],
        );
    });

    Test.case('answers nothing for keys, hovering and the wheel', function(testContext) {
        const gestures = createStandardInputGestures({ clock: testContext.clock });
        const events = parseStandardInput('a\x1b[A\x1b[<35;1;1M\x1b[<64;1;1M', { mouse: true });
        Assert.count(events, 4);
        Assert.equal(events.flatMap(gestures.feed), []);
    });
});
