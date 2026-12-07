// Passes a tool's words on line by line, with the project's root taken out of each, to what runTool keeps and to the
// step's standard error.

// Dependencies - Nexus
import { concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type { ByteSinkInterface } from '@nexus/source/encoding/ByteSink';
import type { TailBuffer } from '@nexus/source/encoding/TailBuffer';
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { relativeToRoots } from '@nexus/source/steward/report/StewardReportRoots';

// How long a line runTool holds back while it waits for the line to end. A root split across two writes is taken out
// only once the line is whole, and a line longer than this is passed on as it stands.
const lineHeldMost = 64 * 1024;

export class StewardCommandRootLines implements ByteSinkInterface {
    readonly roots: readonly string[];
    readonly kept: TailBuffer;
    readonly person: ByteSinkInterface;
    pending: Uint8Array = new Uint8Array(0);
    // The first failure the person's stream threw, kept rather than said, since the stream it would be said on is the
    // one that failed. Absent while every write has reached it.
    personFailure: unknown = undefined;

    constructor(roots: readonly string[], kept: TailBuffer, person: ByteSinkInterface) {
        this.roots = roots;
        this.kept = kept;
        this.person = person;
    }

    write(bytes: Uint8Array): void {
        let pending = concatenateBytes([this.pending, bytes]);
        for(;;) {
            const newline = pending.indexOf(0x0a);
            if(newline < 0) {
                break;
            }
            this.pass(pending.subarray(0, newline + 1));
            pending = pending.subarray(newline + 1);
        }
        this.pending = pending.slice();
        if(this.pending.length > lineHeldMost) {
            this.pass(this.pending);
            this.pending = new Uint8Array(0);
        }
    }

    // Passes on a last line the tool left unended.
    flush(): void {
        if(this.pending.length > 0) {
            this.pass(this.pending);
            this.pending = new Uint8Array(0);
        }
    }

    pass(line: Uint8Array): void {
        const relative = utf8ToBytes(relativeToRoots(new TextDecoder().decode(line), this.roots));
        this.kept.write(relative);
        // A standard error that can't be written to loses only the copy a person would have read; the result still
        // holds the words.
        try {
            this.person.write(relative);
        }
        catch(error) {
            rethrowIfBug(error);
            // The words are kept above.
            this.personFailure ??= error;
        }
    }
}
