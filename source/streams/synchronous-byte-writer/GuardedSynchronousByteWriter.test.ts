// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { SynchronousByteWriterInterface } from '@nexus/source/streams/SynchronousByteWriter';
import { GuardedSynchronousByteWriter } from '@nexus/source/streams/synchronous-byte-writer/GuardedSynchronousByteWriter';
import { Test } from '@nexus/source/testing/Test';

// A writer that keeps what it is given, and throws on the writes whose numbers, counted from 1, are in throwsOn.
class CountingWriter implements SynchronousByteWriterInterface {
    readonly throwsOn: ReadonlySet<number>;
    readonly taken: number[][] = [];
    writes = 0;

    constructor(throwsOn: readonly number[]) {
        this.throwsOn = new Set(throwsOn);
    }

    readonly write = (bytes: Uint8Array): void => {
        this.writes++;
        if(this.throwsOn.has(this.writes)) {
            throw new Error(`write ${String(this.writes)} failed`);
        }
        this.taken.push([...bytes]);
    };
}

Test.case('a writer that never throws gets every write, in order, and no failure is kept', function() {
    const inner = new CountingWriter([]);
    const guardedSynchronousByteWriter = new GuardedSynchronousByteWriter(inner);
    guardedSynchronousByteWriter.write(new Uint8Array([1]));
    guardedSynchronousByteWriter.write(new Uint8Array([2, 3]));
    Assert.equal(inner.taken, [[1], [2, 3]]);
    Assert.missing(guardedSynchronousByteWriter.failure);
});

Test.case('a writer that throws once has its throw kept rather than let out', function() {
    const inner = new CountingWriter([2]);
    const guardedSynchronousByteWriter = new GuardedSynchronousByteWriter(inner);
    guardedSynchronousByteWriter.write(new Uint8Array([1]));
    // A throw let out here would fail the test, which is the check.
    guardedSynchronousByteWriter.write(new Uint8Array([2]));
    Assert.true(guardedSynchronousByteWriter.failure !== undefined);
    Assert.instanceOf(guardedSynchronousByteWriter.failure.thrown, Error);
    Assert.equal(guardedSynchronousByteWriter.failure.thrown.message, 'write 2 failed');
});

Test.case('after its first throw the writer is given nothing more, though it would take it', function() {
    const inner = new CountingWriter([1]);
    const guardedSynchronousByteWriter = new GuardedSynchronousByteWriter(inner);
    guardedSynchronousByteWriter.write(new Uint8Array([1]));
    guardedSynchronousByteWriter.write(new Uint8Array([2]));
    guardedSynchronousByteWriter.write(new Uint8Array([3]));
    Assert.equal(inner.writes, 1);
    Assert.equal(inner.taken, []);
});

Test.case('the first throw is the one kept when the writer would throw again', function() {
    const inner = new CountingWriter([1, 2]);
    const guardedSynchronousByteWriter = new GuardedSynchronousByteWriter(inner);
    guardedSynchronousByteWriter.write(new Uint8Array([1]));
    guardedSynchronousByteWriter.write(new Uint8Array([2]));
    Assert.true(guardedSynchronousByteWriter.failure !== undefined);
    Assert.instanceOf(guardedSynchronousByteWriter.failure.thrown, Error);
    Assert.equal(guardedSynchronousByteWriter.failure.thrown.message, 'write 1 failed');
});

// Calls a write handed on without the object it came from, as a runner that takes only the function does.
function writeAlone(write: (bytes: Uint8Array) => void, bytes: Uint8Array): void {
    write(bytes);
}

Test.case('write keeps its writer when handed on alone, as a runner hands it', function() {
    const inner = new CountingWriter([]);
    writeAlone(new GuardedSynchronousByteWriter(inner).write, new Uint8Array([9]));
    Assert.equal(inner.taken, [[9]]);
});
