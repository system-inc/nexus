// A byte sink that keeps the first throw of the one it wraps rather than letting it out, and takes nothing more after
// it.

// Dependencies - Nexus
import type { ByteSinkInterface } from '@nexus/source/encoding/ByteSink';
import { recordIfBug } from '@nexus/source/errors/Bug';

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
        // A runner writes as the output arrives, where a throw reaches no one, so a bug is kept like any other throw:
        // the sink takes nothing more, and whoever reads failure says it.
        try {
            this.inner.write(bytes);
        }
        catch(thrown) {
            // An arrow, to keep this sink in reach.
            if(
                recordIfBug(thrown, (bug) => {
                    this.failure = { thrown: bug };
                })
            ) {
                return;
            }
            this.failure = { thrown };
        }
    };
}
