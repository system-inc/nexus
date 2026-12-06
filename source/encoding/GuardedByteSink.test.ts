// Dependencies - Nexus
import type { ByteSinkInterface } from '@nexus/source/encoding/ByteSink';
import { GuardedByteSink } from '@nexus/source/encoding/GuardedByteSink';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// A sink that keeps what it is given, and throws on the writes whose numbers, counted from 1, are in throwsOn.
class CountingSink implements ByteSinkInterface {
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

Test.case('a sink that never throws gets every write, in order, and no failure is kept', function() {
    const inner = new CountingSink([]);
    const guardedByteSink = new GuardedByteSink(inner);
    guardedByteSink.write(new Uint8Array([1]));
    guardedByteSink.write(new Uint8Array([2, 3]));
    Assert.equal(inner.taken, [[1], [2, 3]]);
    Assert.missing(guardedByteSink.failure);
});

Test.case('a sink that throws once has its throw kept rather than let out', function() {
    const inner = new CountingSink([2]);
    const guardedByteSink = new GuardedByteSink(inner);
    guardedByteSink.write(new Uint8Array([1]));
    // A throw let out here would fail the test, which is the check.
    guardedByteSink.write(new Uint8Array([2]));
    Assert.true(guardedByteSink.failure !== undefined);
    Assert.instanceOf(guardedByteSink.failure.thrown, Error);
    Assert.equal(guardedByteSink.failure.thrown.message, 'write 2 failed');
});

Test.case('after its first throw the sink is given nothing more, though it would take it', function() {
    const inner = new CountingSink([1]);
    const guardedByteSink = new GuardedByteSink(inner);
    guardedByteSink.write(new Uint8Array([1]));
    guardedByteSink.write(new Uint8Array([2]));
    guardedByteSink.write(new Uint8Array([3]));
    Assert.equal(inner.writes, 1);
    Assert.equal(inner.taken, []);
});

Test.case('the first throw is the one kept when the sink would throw again', function() {
    const inner = new CountingSink([1, 2]);
    const guardedByteSink = new GuardedByteSink(inner);
    guardedByteSink.write(new Uint8Array([1]));
    guardedByteSink.write(new Uint8Array([2]));
    Assert.true(guardedByteSink.failure !== undefined);
    Assert.instanceOf(guardedByteSink.failure.thrown, Error);
    Assert.equal(guardedByteSink.failure.thrown.message, 'write 1 failed');
});

// Calls a write handed on without the object it came from, as a runner that takes only the function does.
function writeAlone(write: (bytes: Uint8Array) => void, bytes: Uint8Array): void {
    write(bytes);
}

Test.case('write keeps its sink when handed on alone, as a runner hands it', function() {
    const inner = new CountingSink([]);
    writeAlone(new GuardedByteSink(inner).write, new Uint8Array([9]));
    Assert.equal(inner.taken, [[9]]);
});
