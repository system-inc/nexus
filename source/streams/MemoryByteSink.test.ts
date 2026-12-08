// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { MemoryByteSink } from '@nexus/source/streams/MemoryByteSink';
import { Test } from '@nexus/source/testing/Test';

// Calls a write handed on without the object it came from, as a runner that takes only the function does.
function writeAlone(write: (bytes: Uint8Array) => void, bytes: Uint8Array): void {
    write(bytes);
}

Test.group('MemoryByteSink', function() {
    Test.case('holds nothing before it is written to', function() {
        const sink = new MemoryByteSink();
        Assert.equal(sink.writes, []);
        Assert.equal(sink.bytes(), new Uint8Array(0));
        Assert.equal(sink.text(), '');
    });

    Test.case('keeps each write apart and joins them in order', function() {
        const sink = new MemoryByteSink();
        sink.write(new Uint8Array([1]));
        sink.write(new Uint8Array([]));
        sink.write(new Uint8Array([2, 3]));
        Assert.equal(sink.writes, [new Uint8Array([1]), new Uint8Array([]), new Uint8Array([2, 3])]);
        Assert.equal(sink.bytes(), new Uint8Array([1, 2, 3]));
    });

    Test.case('keeps a copy, so a writer that reuses its buffer changes nothing written', function() {
        const sink = new MemoryByteSink();
        const buffer = new Uint8Array([1, 2]);
        sink.write(buffer);
        buffer[0] = 9;
        Assert.equal(sink.bytes(), new Uint8Array([1, 2]));
    });

    Test.case('reads its bytes as UTF-8, a character split across writes whole', function() {
        const sink = new MemoryByteSink();
        const encoded = utf8ToBytes('naïve ✓');
        sink.write(encoded.subarray(0, 3));
        sink.write(encoded.subarray(3));
        Assert.equal(sink.text(), 'naïve ✓');
    });

    Test.case('keeps its writes when write is handed on alone', function() {
        const sink = new MemoryByteSink();
        writeAlone(sink.write, new Uint8Array([7]));
        Assert.equal(sink.bytes(), new Uint8Array([7]));
    });
});
