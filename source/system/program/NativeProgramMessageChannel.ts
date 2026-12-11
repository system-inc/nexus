/*
 * Node's message channel between a process and a child it forked, as Program takes it
 * (ProgramProcessMessageChannelInterface in ProgramTypes.ts), for either side: the parent's ChildProcess, and the
 * child's own process. Node sends each value as a line of JSON, raises 'message' for each that arrives and 'disconnect'
 * when the channel closes, and holds what arrives while no 'message' listener is attached, handing it all out at once
 * when one is.
 */

// Dependencies - Node
import type * as NodeChildProcess from 'node:child_process';

// Dependencies - Nexus
import type { JsonType } from '@nexus/source/serialization/JsonTypes';
import type {
    ProgramMessageListenerInterface,
    ProgramProcessMessageChannelInterface,
} from '@nexus/source/system/ProgramTypes';

// Either end of a Node message channel, the two sharing what is used here.
type NativeMessageEndpointType = NodeChildProcess.ChildProcess | NodeJS.Process;

/*
 * A value as it crosses the channel, wrapped in an object: Node's JSON carries a null as well as any other value, but
 * its typings take only an object, a string, a number or a boolean to send.
 */
interface NativeMessageInterface {
    readonly value: JsonType;
}

/*
 * The channel at the endpoint. Node's listeners are attached while somebody listens, since in a child they keep its
 * process open, and let go a turn after the last listener leaves, never inside its call: Node hands every value it held
 * out in one pass, and a value handed out after its listener left would be lost. One that arrives in that gap is held
 * here for the next listener.
 */
export function nativeMessageChannel(endpoint: NativeMessageEndpointType): ProgramProcessMessageChannelInterface {
    let listener: ProgramMessageListenerInterface | undefined;
    const held: JsonType[] = [];
    let attached = false;
    // Node's JSON serialization carries JSON values alone, and the other end is this same channel, so what arrives is
    // one value, wrapped.
    const onMessage = function(message: NativeMessageInterface): void {
        if(listener === undefined) held.push(message.value);
        else listener.heard(message.value);
    };
    const onDisconnect = function(): void {
        detach();
        listener?.closed();
    };
    function detach(): void {
        if(!attached) return;
        attached = false;
        endpoint.off('message', onMessage);
        endpoint.off('disconnect', onDisconnect);
    }
    return {
        send: function(value) {
            return new Promise(function(resolve) {
                if(!endpoint.connected || endpoint.send === undefined) {
                    resolve({ outcome: 'Failure' });
                    return;
                }
                // With a callback, Node hands a failed send to it rather than throwing or raising 'error'.
                const message: NativeMessageInterface = { value };
                endpoint.send(message, undefined, undefined, function(error: Error | null) {
                    resolve(error === null ? { outcome: 'Success' } : { outcome: 'Failure' });
                });
            });
        },
        listen: function(given) {
            listener = given;
            if(!attached && endpoint.connected) {
                attached = true;
                endpoint.on('message', onMessage);
                endpoint.on('disconnect', onDisconnect);
            }
            // What was held, and a channel already closed, are said a turn later, never inside the call.
            queueMicrotask(function() {
                const values = held.splice(0);
                for(const [index, value] of values.entries()) {
                    // A listener that leaves while they are handed out leaves the rest held for the next.
                    if(listener !== given) {
                        held.unshift(...values.slice(index));
                        return;
                    }
                    given.heard(value);
                }
                if(listener === given && !endpoint.connected) given.closed();
            });
            return function() {
                if(listener !== given) return;
                listener = undefined;
                queueMicrotask(function() {
                    if(listener === undefined) detach();
                });
            };
        },
        close: function() {
            if(endpoint.connected) endpoint.disconnect?.();
        },
    };
}
