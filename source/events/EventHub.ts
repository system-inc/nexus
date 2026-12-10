/*
 * One typed emitter for the whole process that survives a hot reload: `processEventHub`, for a live stream many
 * listeners share, as a server's event-source routes do. A development server evaluates a module again when its file
 * changes, and Next evaluates some twice from the start (once for instrumentation, once for the routes), so a hub kept
 * in a module's own variable is a new, empty one each time, and every connection opened before it is orphaned: its
 * heartbeat still flowing, its events never coming.
 *
 * A hub is held on globalThis under its name, so every evaluation that asks for the name gets the one emitter and its
 * listeners. What feeds it, a file watch or a timer, closes over the code of the evaluation that started
 * it, so each evaluation's call hands its own feed, and the latest call's feed is the one that runs: the call stops the
 * feed running from before and starts its own when anyone is listening. The feed runs only while someone listens or
 * holds the hub, so an idle server holds no watches.
 *
 * A hub may carry state of its own across a reload beside its emitter, as a gate that remembers what it last emitted
 * does. Its code reads the state from the hub and replaces it whole, never changing it in place, and the state's shape
 * is the code's: a reload whose code reshaped it would misread the old one, so each call hands a guard that says
 * whether what is held is its shape, and the call starts from its own initial state when the guard refuses.
 *
 * Make each hub once, at the top of its module: each call is read as a new evaluation of that module.
 */

// Dependencies - Nexus
import type { EventEmitterOptionsInterface, EventHandlerType, EventMapType } from '@nexus/source/events/EventEmitter';
import { EventEmitter } from '@nexus/source/events/EventEmitter';

/*
 * Why a hub's feed is starting:
 * - Listened: the first listener or hold arrived on a hub with none.
 * - Reloaded: a new evaluation took the hub while it had listeners, so its feed takes over from the one it stopped. A
 *   feed that pushes what it has at once on this start keeps listeners from waiting out what changed during the reload.
 */
export type EventHubFeedStartType = 'Listened' | 'Reloaded';

export interface EventHubInterface<Events extends EventMapType, State = undefined> {
    // The name the hub is held under.
    readonly name: string;
    // The hub's own state, carried across a reload while its guard takes it; undefined for a hub made with none.
    state: () => State;
    // Replaces the hub's state, for every evaluation whose guard takes the new one.
    setState: (state: State) => void;
    // Hands each emit of the event to the handler until the answered function is called, which is safe to call twice.
    listen: <K extends keyof Events>(event: K, handler: EventHandlerType<Events, K>) => () => void;
    // Hands the payload to every listener of the event; answers whether there was one.
    emit: <K extends keyof Events>(event: K, ...payload: Events[K] extends void ? [] : [Events[K]]) => boolean;
    // Keeps the feed running with no listener, until the answered function is called, which is safe to call twice.
    hold: () => () => void;
    // How many listeners the hub holds, every event together.
    listenerCount: () => number;
}

export interface EventHubOptionsInterface<Events extends EventMapType, State = undefined> {
    // The name the hub is held under for the whole process: the same in every evaluation, unique among hubs, and one
    // name always means one map of events, since nothing at run time can check that a held hub's events are these.
    readonly name: string;
    /*
     * Starts what feeds the hub, and answers how to stop it. It runs when the first listener or hold arrives, and when
     * this evaluation takes over a hub that has users; it stops when the last leaves, and when a later evaluation takes
     * over. Absent, the hub emits only what its callers emit.
     */
    readonly feed?: (hub: EventHubInterface<Events, State>, start: EventHubFeedStartType) => () => void;
    // The emitter's limit, set by the first evaluation, which makes it (see EventEmitterOptionsInterface).
    readonly listenerLimit?: number;
    // Where the emitter reports a handler's throw and an event past its limit, set by the first evaluation.
    readonly reportError?: EventEmitterOptionsInterface['reportError'];
    // Where hubs are held. Absent is globalThis, which is what lets a hub outlive its module; a test hands its own.
    readonly holder?: object;
}

// The state a hub carries across a reload, and how a call knows the state held from before is its own shape.
export interface EventHubStateOptionsInterface<State> {
    // What the hub's state starts as: on the first call for the name, and on a call whose guard refuses what is held.
    readonly initial: State;
    // Whether what the hub holds from an earlier call is this state's shape. Read every field the code reads, since a
    // reload trusts all of it once this answers yes.
    readonly isState: (value: unknown) => value is State;
}

// The options of a hub that carries state of its own.
export interface EventHubWithStateOptionsInterface<Events extends EventMapType, State> extends EventHubOptionsInterface<
    Events,
    State
> {
    readonly state: EventHubStateOptionsInterface<State>;
}

// A hub as it is held, shared by every evaluation that asks for its name.
interface HeldEventHubInterface<Events extends EventMapType> {
    readonly emitter: EventEmitter<Events>;
    // The state last set or started, whose shape only each evaluation's own guard can vouch for, or undefined.
    state: unknown;
    // The latest evaluation's feed, bound to its hub, or undefined when it has none.
    feed: ((start: EventHubFeedStartType) => () => void) | undefined;
    // Stops the feed running now, or undefined when none is.
    stopFeed: (() => void) | undefined;
    // Listeners and holds together, which decide whether the feed runs.
    users: number;
}

// The key a hub is held under: Symbol.for answers one symbol for one text in every module evaluation of the process.
function heldKey(name: string): symbol {
    return Symbol.for(`nexus.EventHub:${name}`);
}

/*
 * Whether a value held under a hub's key is a held hub. Only its shape is checked: its events are a type, which leaves
 * nothing at run time to check, so a name's one map of events is the contract the options name. Its emitter may be
 * another evaluation's EventEmitter class, so it is read by its shape, never by instanceof.
 */
function isHeldEventHub<Events extends EventMapType>(value: unknown): value is HeldEventHubInterface<Events> {
    return (
        typeof value === 'object' &&
        value !== null &&
        'emitter' in value &&
        typeof value.emitter === 'object' &&
        'users' in value &&
        typeof value.users === 'number'
    );
}

// Takes the hub held under the options' name for this call, as processEventHub below says, reading what state is held
// through readState, which answers it when it is this call's shape and this call's initial state when it isn't.
function takeEventHub<Events extends EventMapType, State>(
    options: EventHubOptionsInterface<Events, State>,
    readState: (heldState: unknown) => State,
): EventHubInterface<Events, State> {
    const holder = options.holder ?? globalThis;
    const key = heldKey(options.name);
    const found: unknown = Reflect.get(holder, key);
    if(found !== undefined && !isHeldEventHub<Events>(found)) {
        throw new TypeError(`something other than an event hub is held under the name ${options.name}`);
    }
    const held: HeldEventHubInterface<Events> = found ?? {
        emitter: new EventEmitter<Events>({
            ...(options.listenerLimit === undefined ? {} : { listenerLimit: options.listenerLimit }),
            ...(options.reportError === undefined ? {} : { reportError: options.reportError }),
        }),
        state: undefined,
        feed: undefined,
        stopFeed: undefined,
        users: 0,
    };
    // A state from before that this call's guard refuses gives way to this call's initial state.
    held.state = readState(held.state);

    // Starts the current feed, for a hub that runs none.
    function startFeed(start: EventHubFeedStartType): void {
        if(held.feed !== undefined && held.stopFeed === undefined) {
            held.stopFeed = held.feed(start);
        }
    }

    function stopFeed(): void {
        const stop = held.stopFeed;
        held.stopFeed = undefined;
        stop?.();
    }

    // One more user, starting the feed for the first; answers the function that lets it go, once. A feed that throws
    // as it starts, a bug, leaves the count as it was.
    function addUser(): () => void {
        if(held.users === 0) {
            startFeed('Listened');
        }
        held.users += 1;
        let released = false;
        return function() {
            if(released) {
                return;
            }
            released = true;
            held.users -= 1;
            if(held.users === 0) {
                stopFeed();
            }
        };
    }

    const hub: EventHubInterface<Events, State> = {
        name: options.name,
        // Read through this call's guard each time, so code from before a reload that reshaped the state reads its own
        // initial state rather than a shape it was not written for.
        state: function() {
            return readState(held.state);
        },
        setState: function(state) {
            held.state = state;
        },
        listen: function(event, handler) {
            // On before the feed starts, so the first listener hears what a feed emits as it starts.
            held.emitter.on(event, handler);
            let release: (() => void) | undefined;
            try {
                release = addUser();
            }
            finally {
                // A feed that threw as it started leaves no listener behind.
                if(release === undefined) {
                    held.emitter.off(event, handler);
                }
            }
            return function() {
                held.emitter.off(event, handler);
                release();
            };
        },
        emit: function(event, ...payload) {
            return held.emitter.emit(event, ...payload);
        },
        hold: addUser,
        listenerCount: function() {
            return held.emitter.listenerCount();
        },
    };

    // This call takes the hub: the feed from before stops, as it closes over the code being replaced, and this call's
    // starts in its place when anyone is using the hub.
    stopFeed();
    const feed = options.feed;
    held.feed =
        feed === undefined
            ? undefined
            : function(start) {
                  return feed(hub, start);
              };
    if(held.users > 0) {
        startFeed('Reloaded');
    }
    Reflect.set(holder, key, held);
    return hub;
}

/**
 * The hub held under the name, made now when it is the first ask, with this call's feed in charge of it.
 *
 * @example
 * const ReportsHub = processEventHub<{ snapshot: ReportsSnapshotInterface }>({
 *     name: 'ahra.reports',
 *     feed: function(hub, start) {
 *         const timer = Clock.scheduleRepeating(() => hub.emit('snapshot', getReportsSnapshot()), 30_000);
 *         if(start === 'Reloaded') hub.emit('snapshot', getReportsSnapshot());
 *         return () => timer.cancel();
 *     },
 * });
 * const stopListening = ReportsHub.listen('snapshot', send);
 *
 * @example
 * // A hub with state of its own, which its feed reads and replaces through the hub.
 * const ReportsHub = processEventHub<{ snapshot: ReportsSnapshotInterface }, { lastSent: string | null }>({
 *     name: 'ahra.reports',
 *     state: { initial: { lastSent: null }, isState: isReportsGate },
 *     feed: function(hub) { ... if(serialized !== hub.state().lastSent) hub.setState({ lastSent: serialized }); ... },
 * });
 */
export function processEventHub<Events extends EventMapType>(
    options: EventHubOptionsInterface<Events>,
): EventHubInterface<Events>;
export function processEventHub<Events extends EventMapType, State>(
    options: EventHubWithStateOptionsInterface<Events, State>,
): EventHubInterface<Events, State>;
export function processEventHub<Events extends EventMapType, State>(
    options: EventHubOptionsInterface<Events> | EventHubWithStateOptionsInterface<Events, State>,
): EventHubInterface<Events> | EventHubInterface<Events, State> {
    if('state' in options) {
        const stateOptions = options.state;
        return takeEventHub(options, function(heldState) {
            return stateOptions.isState(heldState) ? heldState : stateOptions.initial;
        });
    }
    return takeEventHub(options, function() {
        return undefined;
    });
}
