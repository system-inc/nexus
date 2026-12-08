// Holds processEventHub to what a hot reload needs: each case holds its hubs on an object of its own rather than on
// globalThis, so nothing it makes outlives it, and a second processEventHub call for the same name is the reload.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { EventHubFeedStartType, EventHubInterface } from '@nexus/source/events/EventHub';
import { processEventHub } from '@nexus/source/events/EventHub';
import { Test } from '@nexus/source/testing/Test';

interface SnapshotEventsInterface {
    snapshot: { readonly version: number };
    tick: void;
}

// A hub's own state, and a later evaluation's reshaped one, which its guard tells apart from the first.
interface GateStateInterface {
    readonly lastVersion: number;
}

interface ReshapedGateStateInterface {
    readonly lastSerialized: string | null;
}

function isGateState(value: unknown): value is GateStateInterface {
    return (
        typeof value === 'object' && value !== null && 'lastVersion' in value && typeof value.lastVersion === 'number'
    );
}

function isReshapedGateState(value: unknown): value is ReshapedGateStateInterface {
    return (
        typeof value === 'object' &&
        value !== null &&
        'lastSerialized' in value &&
        (value.lastSerialized === null || typeof value.lastSerialized === 'string')
    );
}

type SnapshotFeedType = (hub: EventHubInterface<SnapshotEventsInterface>, start: EventHubFeedStartType) => () => void;

// Feeds that record each start, with why, and each stop, in one list, so a case reads the order they came in.
interface FeedRecorderInterface {
    readonly happened: readonly string[];
    // A feed whose starts and stops are recorded under the label.
    readonly feed: (label: string) => SnapshotFeedType;
}

function feedRecorder(): FeedRecorderInterface {
    const happened: string[] = [];
    return {
        happened,
        feed: function(label) {
            return function(hub, start) {
                happened.push(`${label} started, ${start}`);
                return function() {
                    happened.push(`${label} stopped`);
                };
            };
        },
    };
}

Test.group('processEventHub', function() {
    Test.case('hands each emit to its listeners, and a listener stopped hears no more', function() {
        const holder = {};
        const hub = processEventHub<SnapshotEventsInterface>({ name: 'test.hub', holder });
        const heard: number[] = [];

        const stopListening = hub.listen('snapshot', function(snapshot) {
            heard.push(snapshot.version);
        });
        hub.emit('snapshot', { version: 1 });
        stopListening();
        hub.emit('snapshot', { version: 2 });

        Assert.equal(heard, [1]);
        Assert.equal(hub.listenerCount(), 0);
    });

    Test.case('starts its feed for the first listener and stops it after the last', function() {
        const holder = {};
        const recorder = feedRecorder();
        const hub = processEventHub<SnapshotEventsInterface>({
            name: 'test.hub',
            holder,
            feed: recorder.feed('feed'),
        });
        Assert.equal(recorder.happened, [], 'a hub nobody listens to runs no feed');

        const stopFirst = hub.listen('tick', function() {
            // Only the feed's starts and stops are read.
        });
        const stopSecond = hub.listen('snapshot', function() {
            // Only the feed's starts and stops are read.
        });
        stopFirst();
        Assert.equal(recorder.happened, ['feed started, Listened'], 'one feed for any number of listeners');

        stopSecond();
        stopSecond();
        Assert.equal(recorder.happened, ['feed started, Listened', 'feed stopped'], 'a stop called twice counts once');
    });

    Test.case('hands the feed the hub to emit on', function() {
        const holder = {};
        const heard: number[] = [];
        const hub = processEventHub<SnapshotEventsInterface>({
            name: 'test.hub',
            holder,
            feed: function(fedHub) {
                fedHub.emit('snapshot', { version: 7 });
                return function() {
                    // Nothing to stop: the feed emitted once as it started.
                };
            },
        });

        hub.listen('snapshot', function(snapshot) {
            heard.push(snapshot.version);
        })();

        Assert.equal(heard, [7], 'a listener hears what the feed emits as it starts');
    });

    Test.case('a reload stops the old feed and starts its own, and the listeners from before hear it', function() {
        const holder = {};
        const recorder = feedRecorder();
        const before = processEventHub<SnapshotEventsInterface>({
            name: 'test.hub',
            holder,
            feed: recorder.feed('old'),
        });
        const heard: number[] = [];
        const stopListening = before.listen('snapshot', function(snapshot) {
            heard.push(snapshot.version);
        });

        const after = processEventHub<SnapshotEventsInterface>({
            name: 'test.hub',
            holder,
            feed: recorder.feed('new'),
        });
        after.emit('snapshot', { version: 1 });
        before.emit('snapshot', { version: 2 });

        Assert.equal(recorder.happened, ['old started, Listened', 'old stopped', 'new started, Reloaded']);
        Assert.equal(heard, [1, 2], 'one emitter across both, so code from either evaluation reaches every listener');
        Assert.equal(after.listenerCount(), 1);

        // The listener from before the reload leaves through the hub it came in by, and the feed running now stops.
        stopListening();
        Assert.equal(recorder.happened.at(-1), 'new stopped');
    });

    Test.case('a reload with nobody listening starts nothing, and the next listener starts the new feed', function() {
        const holder = {};
        const recorder = feedRecorder();
        processEventHub<SnapshotEventsInterface>({ name: 'test.hub', holder, feed: recorder.feed('old') });
        const after = processEventHub<SnapshotEventsInterface>({
            name: 'test.hub',
            holder,
            feed: recorder.feed('new'),
        });
        Assert.equal(recorder.happened, []);

        after.listen('tick', function() {
            // Only the feed's start is read.
        })();

        Assert.equal(recorder.happened, ['new started, Listened', 'new stopped']);
    });

    Test.case('a hold keeps the feed running with no listener, across a reload, until it is let go', function() {
        const holder = {};
        const recorder = feedRecorder();
        const before = processEventHub<SnapshotEventsInterface>({
            name: 'test.hub',
            holder,
            feed: recorder.feed('old'),
        });
        const release = before.hold();
        processEventHub<SnapshotEventsInterface>({ name: 'test.hub', holder, feed: recorder.feed('new') });

        release();
        release();

        Assert.equal(recorder.happened, [
            'old started, Listened',
            'old stopped',
            'new started, Reloaded',
            'new stopped',
        ]);
    });

    Test.case('keeps hubs of different names apart', function() {
        const holder = {};
        const reports = processEventHub<SnapshotEventsInterface>({ name: 'test.reports', holder });
        const messages = processEventHub<SnapshotEventsInterface>({ name: 'test.messages', holder });
        const heard: string[] = [];
        reports.listen('tick', function() {
            heard.push('reports');
        });
        messages.emit('tick');

        Assert.equal(heard, []);
    });

    Test.case('takes a listener back off when the feed it started throws, and lets the throw go on up', function() {
        const holder = {};
        const hub = processEventHub<SnapshotEventsInterface>({
            name: 'test.hub',
            holder,
            feed: function() {
                throw new TypeError('the feed is wrong');
            },
        });

        Assert.throws(
            () =>
                hub.listen('tick', function() {
                    // Never heard: the listen throws.
                }),
            { name: 'TypeError', message: /the feed is wrong/u },
        );
        Assert.equal(hub.listenerCount(), 0);
    });

    Test.case('carries its state across a reload whose guard takes what was held', function() {
        const holder = {};
        const before = processEventHub<SnapshotEventsInterface, GateStateInterface>({
            name: 'test.hub',
            holder,
            state: { initial: { lastVersion: 0 }, isState: isGateState },
        });
        const stopListening = before.listen('tick', function() {
            // Only the count of listeners is read.
        });
        before.setState({ lastVersion: 3 });

        const after = processEventHub<SnapshotEventsInterface, GateStateInterface>({
            name: 'test.hub',
            holder,
            state: { initial: { lastVersion: 0 }, isState: isGateState },
        });

        Assert.equal(after.state(), { lastVersion: 3 }, 'the state the first evaluation left');
        after.setState({ lastVersion: 4 });
        Assert.equal(before.state(), { lastVersion: 4 }, 'one state, so what either sets the other reads');
        Assert.equal(after.listenerCount(), 1, 'the listener from before is still on the emitter');
        stopListening();
    });

    Test.case('starts its state fresh on a reload whose guard refuses what was held', function() {
        const holder = {};
        const before = processEventHub<SnapshotEventsInterface, GateStateInterface>({
            name: 'test.hub',
            holder,
            state: { initial: { lastVersion: 0 }, isState: isGateState },
        });
        const heard: number[] = [];
        before.listen('snapshot', function(snapshot) {
            heard.push(snapshot.version);
        });
        before.setState({ lastVersion: 3 });

        const after = processEventHub<SnapshotEventsInterface, ReshapedGateStateInterface>({
            name: 'test.hub',
            holder,
            state: { initial: { lastSerialized: null }, isState: isReshapedGateState },
        });
        after.emit('snapshot', { version: 1 });

        Assert.equal(after.state(), { lastSerialized: null }, 'the new evaluation starts from its own initial state');
        Assert.equal(before.state(), { lastVersion: 0 }, 'the code from before reads its own shape, never the new one');
        Assert.equal(heard, [1], 'the listener from before still hears the hub');
        Assert.equal(after.listenerCount(), 1);
    });

    Test.case('hands its state to the feed through the hub', function() {
        const holder = {};
        const fedVersions: number[] = [];
        processEventHub<SnapshotEventsInterface, GateStateInterface>({
            name: 'test.hub',
            holder,
            state: { initial: { lastVersion: 5 }, isState: isGateState },
        });
        const after = processEventHub<SnapshotEventsInterface, GateStateInterface>({
            name: 'test.hub',
            holder,
            state: { initial: { lastVersion: 0 }, isState: isGateState },
            feed: function(fedHub) {
                fedVersions.push(fedHub.state().lastVersion);
                return function() {
                    // Nothing to stop: the feed read the state once as it started.
                };
            },
        });

        after.listen('tick', function() {
            // Only the feed's start is read.
        })();

        Assert.equal(fedVersions, [5]);
    });

    Test.case('a reload with no state lets go of the state held from before', function() {
        const holder = {};
        processEventHub<SnapshotEventsInterface, GateStateInterface>({
            name: 'test.hub',
            holder,
            state: { initial: { lastVersion: 5 }, isState: isGateState },
        });
        processEventHub<SnapshotEventsInterface>({ name: 'test.hub', holder });
        const after = processEventHub<SnapshotEventsInterface, GateStateInterface>({
            name: 'test.hub',
            holder,
            state: { initial: { lastVersion: 0 }, isState: isGateState },
        });

        Assert.equal(after.state(), { lastVersion: 0 });
    });

    Test.case('passes its listener limit to the emitter it makes', function(testContext) {
        const reportError = testContext.fake<[string, unknown], undefined>(function() {
            return undefined;
        });
        const hub = processEventHub<SnapshotEventsInterface>({
            name: 'test.hub',
            holder: {},
            listenerLimit: 1,
            reportError,
        });
        hub.listen('tick', function() {
            // Only the limit's report is read.
        });
        hub.listen('tick', function() {
            // Only the limit's report is read.
        });

        Assert.equal(reportError.calls[0]?.[0], '"tick" holds 2 listeners, past its limit of 1');
    });
});
