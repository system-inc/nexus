// Dependencies - Node
import * as NodeAsyncHooks from 'node:async_hooks';

// These callbacks run inside the runtime's hooks. Keep them synchronous and avoid scheduling more work from them.
export interface AsynchronousTurnObserverInterface {
    readonly created: (resource: object) => void;
    readonly started: (resource: object) => void;
    readonly finished: () => void;
}

export function observeAsynchronousTurns(observer: AsynchronousTurnObserverInterface): () => void {
    const hook = NodeAsyncHooks.createHook({
        init(identifier, type, triggerIdentifier, resource) {
            observer.created(resource);
        },
        before() {
            observer.started(NodeAsyncHooks.executionAsyncResource());
        },
        after: observer.finished,
    });
    hook.enable();
    return function() {
        hook.disable();
    };
}
