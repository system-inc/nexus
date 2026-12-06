// Dependencies - Nexus
import { DynamicBuffer } from '@nexus/source/encoding/DynamicBuffer';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('DynamicBuffer', function() {
    Test.group('constructor', function() {
        Test.case('creates buffer with default size of 1024', function() {
            const buffer = new DynamicBuffer();
            Assert.equal(buffer.buffer.byteLength, 1024);
            Assert.equal(buffer.length(), 0);
        });

        Test.case('creates buffer with custom initial size', function() {
            const buffer = new DynamicBuffer(2048);
            Assert.equal(buffer.buffer.byteLength, 2048);
            Assert.equal(buffer.length(), 0);
        });
    });

    Test.group('write', function() {
        Test.case('writes data to empty buffer', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2, 3, 4]);

            buffer.write(data);

            Assert.equal(buffer.length(), 4);
            Assert.equal(Array.from(buffer.view), [1, 2, 3, 4]);
        });

        Test.case('appends data to existing buffer', function() {
            const buffer = new DynamicBuffer();
            const data1 = new Uint8Array([1, 2]);
            const data2 = new Uint8Array([3, 4]);

            buffer.write(data1);
            buffer.write(data2);

            Assert.equal(buffer.length(), 4);
            Assert.equal(Array.from(buffer.view), [1, 2, 3, 4]);
        });

        Test.case('grows buffer when data exceeds capacity', function() {
            const buffer = new DynamicBuffer(4);
            const data = new Uint8Array(10).fill(5);

            buffer.write(data);

            Assert.equal(buffer.length(), 10);
            Assert.true(buffer.buffer.byteLength > 4);
            Assert.equal(Array.from(buffer.view), Array(10).fill(5));
        });

        Test.case('reuses space at beginning after reads', function() {
            const buffer = new DynamicBuffer(10);
            const data1 = new Uint8Array([1, 2, 3, 4]);
            const data2 = new Uint8Array([5, 6]);

            buffer.write(data1);
            buffer.read(2); // Creates space at beginning
            buffer.write(data2);

            Assert.equal(buffer.length(), 4);
            Assert.equal(Array.from(buffer.view), [3, 4, 5, 6]);
        });
    });

    Test.group('peek', function() {
        Test.case('returns copy of data without consuming it', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2, 3, 4]);
            buffer.write(data);

            const peeked = buffer.peek(2);

            Assert.equal(Array.from(peeked), [1, 2]);
            Assert.equal(buffer.length(), 4); // Data not consumed
            Assert.equal(Array.from(buffer.view), [1, 2, 3, 4]);
        });

        Test.case('throws error when requesting more data than available', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2]);
            buffer.write(data);

            Assert.throws(() => buffer.peek(3), { message: /not enough data/u });
        });

        Test.case('returns empty array when peeking 0 bytes', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2, 3]);
            buffer.write(data);

            const peeked = buffer.peek(0);

            Assert.equal(peeked.length, 0);
            Assert.equal(buffer.length(), 3);
        });
    });

    Test.group('read', function() {
        Test.case('returns and consumes data from buffer', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2, 3, 4]);
            buffer.write(data);

            const read = buffer.read(2);

            Assert.equal(Array.from(read), [1, 2]);
            Assert.equal(buffer.length(), 2);
            Assert.equal(Array.from(buffer.view), [3, 4]);
        });

        Test.case('throws error when requesting more data than available', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2]);
            buffer.write(data);

            Assert.throws(() => buffer.read(3), { message: /not enough data/u });
        });

        Test.case('handles reading all data', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2, 3]);
            buffer.write(data);

            const read = buffer.read(3);

            Assert.equal(Array.from(read), [1, 2, 3]);
            Assert.equal(buffer.length(), 0);
        });

        Test.case('returns empty array when reading 0 bytes', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2, 3]);
            buffer.write(data);

            const read = buffer.read(0);

            Assert.equal(read.length, 0);
            Assert.equal(buffer.length(), 3);
        });
    });

    Test.group('skip', function() {
        Test.case('skips specified number of bytes', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2, 3, 4]);
            buffer.write(data);

            buffer.skip(2);

            Assert.equal(buffer.length(), 2);
            Assert.equal(Array.from(buffer.view), [3, 4]);
        });

        Test.case('throws error when skipping more data than available', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2]);
            buffer.write(data);

            Assert.throws(
                function() {
                    buffer.skip(3);
                },
                { message: /not enough data/u },
            );
        });

        Test.case('handles skipping all data', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2, 3]);
            buffer.write(data);

            buffer.skip(3);

            Assert.equal(buffer.length(), 0);
        });

        Test.case('handles skipping 0 bytes', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2, 3]);
            buffer.write(data);

            buffer.skip(0);

            Assert.equal(buffer.length(), 3);
            Assert.equal(Array.from(buffer.view), [1, 2, 3]);
        });
    });

    Test.group('findIndex', function() {
        Test.case('finds index of existing value', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2, 3, 4]);
            buffer.write(data);

            Assert.equal(buffer.findIndex(3), 2);
            Assert.equal(buffer.findIndex(1), 0);
            Assert.equal(buffer.findIndex(4), 3);
        });

        Test.case('returns -1 for non-existing value', function() {
            const buffer = new DynamicBuffer();
            const data = new Uint8Array([1, 2, 3, 4]);
            buffer.write(data);

            Assert.equal(buffer.findIndex(5), -1);
        });

        Test.case('returns -1 for empty buffer', function() {
            const buffer = new DynamicBuffer();

            Assert.equal(buffer.findIndex(1), -1);
        });
    });

    Test.group('length', function() {
        Test.case('returns 0 for empty buffer', function() {
            const buffer = new DynamicBuffer();

            Assert.equal(buffer.length(), 0);
        });

        Test.case('returns correct length after writes', function() {
            const buffer = new DynamicBuffer();

            Assert.equal(buffer.length(), 0);

            buffer.write(new Uint8Array([1, 2]));
            Assert.equal(buffer.length(), 2);

            buffer.write(new Uint8Array([3, 4, 5]));
            Assert.equal(buffer.length(), 5);
        });

        Test.case('returns correct length after reads', function() {
            const buffer = new DynamicBuffer();
            buffer.write(new Uint8Array([1, 2, 3, 4, 5]));

            Assert.equal(buffer.length(), 5);

            buffer.read(2);
            Assert.equal(buffer.length(), 3);

            buffer.skip(1);
            Assert.equal(buffer.length(), 2);
        });
    });

    Test.group('integration scenarios', function() {
        Test.case('handles mixed read/write operations', function() {
            const buffer = new DynamicBuffer();

            // Write initial data
            buffer.write(new Uint8Array([1, 2, 3, 4]));
            Assert.equal(buffer.length(), 4);

            // Read some data
            const read1 = buffer.read(2);
            Assert.equal(Array.from(read1), [1, 2]);
            Assert.equal(buffer.length(), 2);

            // Write more data
            buffer.write(new Uint8Array([5, 6]));
            Assert.equal(buffer.length(), 4);
            Assert.equal(Array.from(buffer.view), [3, 4, 5, 6]);

            // Peek at data
            const peeked = buffer.peek(2);
            Assert.equal(Array.from(peeked), [3, 4]);
            Assert.equal(buffer.length(), 4);

            // Skip some data
            buffer.skip(1);
            Assert.equal(buffer.length(), 3);
            Assert.equal(Array.from(buffer.view), [4, 5, 6]);
        });

        Test.case('handles buffer growth and compaction', function() {
            const buffer = new DynamicBuffer(8);

            // Fill buffer partially
            buffer.write(new Uint8Array([1, 2, 3, 4]));

            // Read some to create space at beginning
            buffer.read(2);
            Assert.equal(Array.from(buffer.view), [3, 4]);

            // Write data that fits in available space
            buffer.write(new Uint8Array([5, 6, 7, 8]));
            Assert.equal(Array.from(buffer.view), [3, 4, 5, 6, 7, 8]);

            // Write data that requires growth
            buffer.write(new Uint8Array([9, 10, 11, 12]));
            Assert.true(buffer.buffer.byteLength > 8);
            Assert.equal(Array.from(buffer.view), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
        });
    });
});
