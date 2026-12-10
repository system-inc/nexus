// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { MemorySynchronousByteWriter } from '@nexus/source/streams/synchronous-byte-writer/MemorySynchronousByteWriter';
import { Test } from '@nexus/source/testing/Test';

// Calls a write handed on without the object it came from, as a runner that takes only the function does.
function writeAlone(write: (bytes: Uint8Array) => void, bytes: Uint8Array): void {
    write(bytes);
}

Test.group('MemorySynchronousByteWriter', function() {
    Test.case('holds nothing before it is written to', function() {
        const writer = new MemorySynchronousByteWriter();
        Assert.equal(writer.writes, []);
        Assert.equal(writer.bytes(), new Uint8Array(0));
        Assert.equal(writer.text(), '');
    });

    Test.case('keeps each write apart and joins them in order', function() {
        const writer = new MemorySynchronousByteWriter();
        writer.write(new Uint8Array([1]));
        writer.write(new Uint8Array([]));
        writer.write(new Uint8Array([2, 3]));
        Assert.equal(writer.writes, [new Uint8Array([1]), new Uint8Array([]), new Uint8Array([2, 3])]);
        Assert.equal(writer.bytes(), new Uint8Array([1, 2, 3]));
    });

    Test.case('keeps a copy, so a caller that reuses its buffer changes nothing written', function() {
        const writer = new MemorySynchronousByteWriter();
        const buffer = new Uint8Array([1, 2]);
        writer.write(buffer);
        buffer[0] = 9;
        Assert.equal(writer.bytes(), new Uint8Array([1, 2]));
    });

    Test.case('reads its bytes as UTF-8, a character split across writes whole', function() {
        const writer = new MemorySynchronousByteWriter();
        const encoded = utf8ToBytes('naïve ✓');
        writer.write(encoded.subarray(0, 3));
        writer.write(encoded.subarray(3));
        Assert.equal(writer.text(), 'naïve ✓');
    });

    Test.case('keeps its writes when write is handed on alone', function() {
        const writer = new MemorySynchronousByteWriter();
        writeAlone(writer.write, new Uint8Array([7]));
        Assert.equal(writer.bytes(), new Uint8Array([7]));
    });
});
