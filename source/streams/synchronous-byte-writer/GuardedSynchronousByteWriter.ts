// A synchronous byte writer that keeps the first throw of the one it wraps rather than letting it out, and takes
// nothing more after it.

// Dependencies - Nexus
import { recordIfBug } from '@nexus/source/errors/Bug';
import type { SynchronousByteWriterInterface } from '@nexus/source/streams/SynchronousByteWriter';

export class GuardedSynchronousByteWriter implements SynchronousByteWriterInterface {
    readonly inner: SynchronousByteWriterInterface;
    failure: { readonly thrown: unknown } | undefined = undefined;

    constructor(inner: SynchronousByteWriterInterface) {
        this.inner = inner;
    }

    readonly write = (bytes: Uint8Array): void => {
        if(this.failure !== undefined) {
            return;
        }
        // A runner writes as the output arrives, where a throw reaches no one, so a bug is kept like any other throw:
        // the writer takes nothing more, and whoever reads failure says it.
        try {
            this.inner.write(bytes);
        }
        catch(thrown) {
            // An arrow, to keep this writer in reach.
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
