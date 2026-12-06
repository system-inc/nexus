// A byte sink that keeps the first throw of the one it wraps rather than letting it out, and takes nothing more after
// it.

// Dependencies - Nexus
import type { ByteSinkInterface } from '@nexus/source/encoding/ByteSink';

export class GuardedByteSink implements ByteSinkInterface {
    readonly inner: ByteSinkInterface;
    failure: { readonly thrown: unknown } | undefined = undefined;

    constructor(inner: ByteSinkInterface) {
        this.inner = inner;
    }

    readonly write = (bytes: Uint8Array): void => {
        if(this.failure !== undefined) {
            return;
        }
        try {
            this.inner.write(bytes);
        }
        catch(thrown) {
            this.failure = { thrown };
        }
    };
}
