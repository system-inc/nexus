// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { ByteQueue } from '@nexus/source/streams/ByteQueue';
import { Test } from '@nexus/source/testing/Test';

Test.group('ByteQueue', function() {
    Test.group('constructor', function() {
        Test.case('starts empty, on a buffer of 1024 bytes', function() {
            const queue = new ByteQueue();
            Assert.equal(queue.buffer.byteLength, 1024);
            Assert.equal(queue.length, 0);
        });

        Test.case('starts empty, on a buffer of the size it is given', function() {
            const queue = new ByteQueue(2048);
            Assert.equal(queue.buffer.byteLength, 2048);
            Assert.equal(queue.length, 0);
        });
    });

    Test.group('write', function() {
        Test.case('queues bytes written to an empty queue', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2, 3, 4]);

            queue.write(data);

            Assert.equal(queue.length, 4);
            Assert.equal(Array.from(queue.view), [1, 2, 3, 4]);
        });

        Test.case('queues a write behind the bytes already queued', function() {
            const queue = new ByteQueue();
            const data1 = new Uint8Array([1, 2]);
            const data2 = new Uint8Array([3, 4]);

            queue.write(data1);
            queue.write(data2);

            Assert.equal(queue.length, 4);
            Assert.equal(Array.from(queue.view), [1, 2, 3, 4]);
        });

        Test.case('grows its buffer when a write exceeds it', function() {
            const queue = new ByteQueue(4);
            const data = new Uint8Array(10).fill(5);

            queue.write(data);

            Assert.equal(queue.length, 10);
            Assert.true(queue.buffer.byteLength > 4);
            Assert.equal(Array.from(queue.view), Array(10).fill(5));
        });

        Test.case('writes after the queued bytes while they fit there, leaving the space read before them', function() {
            const queue = new ByteQueue(10);

            queue.write(new Uint8Array([1, 2, 3, 4]));
            queue.read(2);
            queue.write(new Uint8Array([5, 6]));

            Assert.equal(queue.length, 4);
            Assert.equal(Array.from(queue.view), [3, 4, 5, 6]);
            Assert.equal(queue.buffer.byteLength, 10);
            Assert.equal(queue.view.byteOffset, 2);
        });

        Test.case('slides the queued bytes to the start, not growing, when that makes room', function() {
            const queue = new ByteQueue(8);

            queue.write(new Uint8Array([1, 2, 3, 4, 5, 6]));
            queue.read(4);
            // Two bytes fit after the window and four were read before it, so four fit once it slides.
            queue.write(new Uint8Array([7, 8, 9, 10]));

            Assert.equal(Array.from(queue.view), [5, 6, 7, 8, 9, 10]);
            Assert.equal(queue.buffer.byteLength, 8);
            Assert.equal(queue.view.byteOffset, 0);
        });

        Test.case('grows to double its buffer when sliding would not make room', function() {
            const queue = new ByteQueue(8);

            queue.write(new Uint8Array([1, 2, 3, 4, 5, 6]));
            queue.read(2);
            // Two bytes fit after the window and two were read before it, so five fit only in a larger buffer.
            queue.write(new Uint8Array([7, 8, 9, 10, 11]));

            Assert.equal(Array.from(queue.view), [3, 4, 5, 6, 7, 8, 9, 10, 11]);
            Assert.equal(queue.buffer.byteLength, 16);
            Assert.equal(queue.view.byteOffset, 0);
        });

        Test.case('grows to just what is needed when that is more than double', function() {
            const queue = new ByteQueue(2);

            queue.write(new Uint8Array([1]));
            queue.write(new Uint8Array([2, 3, 4, 5, 6]));

            Assert.equal(Array.from(queue.view), [1, 2, 3, 4, 5, 6]);
            Assert.equal(queue.buffer.byteLength, 6);
        });
    });

    Test.group('peek', function() {
        Test.case('returns copy of data without consuming it', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2, 3, 4]);
            queue.write(data);

            const peeked = queue.peek(2);

            Assert.equal(Array.from(peeked), [1, 2]);
            Assert.equal(queue.length, 4); // Data not consumed
            Assert.equal(Array.from(queue.view), [1, 2, 3, 4]);
        });

        Test.case('throws a bug when asked for more than is queued', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2]);
            queue.write(data);

            Assert.throws(() => queue.peek(3), {
                name: 'RangeError',
                message: "Can't peek 3 bytes when 2 are queued.",
            });
            Assert.equal(queue.length, 2);
        });

        Test.case('returns empty array when peeking 0 bytes', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2, 3]);
            queue.write(data);

            const peeked = queue.peek(0);

            Assert.equal(peeked.length, 0);
            Assert.equal(queue.length, 3);
        });
    });

    Test.group('read', function() {
        Test.case('answers the front bytes and takes them off the queue', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2, 3, 4]);
            queue.write(data);

            const read = queue.read(2);

            Assert.equal(Array.from(read), [1, 2]);
            Assert.equal(queue.length, 2);
            Assert.equal(Array.from(queue.view), [3, 4]);
        });

        Test.case('throws a bug when asked for more than is queued, taking nothing', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2]);
            queue.write(data);

            Assert.throws(() => queue.read(3), {
                name: 'RangeError',
                message: "Can't read 3 bytes when 2 are queued.",
            });
            Assert.equal(Array.from(queue.view), [1, 2]);
        });

        Test.case('handles reading all data', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2, 3]);
            queue.write(data);

            const read = queue.read(3);

            Assert.equal(Array.from(read), [1, 2, 3]);
            Assert.equal(queue.length, 0);
        });

        Test.case('returns empty array when reading 0 bytes', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2, 3]);
            queue.write(data);

            const read = queue.read(0);

            Assert.equal(read.length, 0);
            Assert.equal(queue.length, 3);
        });
    });

    Test.group('skip', function() {
        Test.case('skips specified number of bytes', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2, 3, 4]);
            queue.write(data);

            queue.skip(2);

            Assert.equal(queue.length, 2);
            Assert.equal(Array.from(queue.view), [3, 4]);
        });

        Test.case('throws a bug when asked to skip more than is queued, skipping nothing', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2]);
            queue.write(data);

            Assert.throws(
                function() {
                    queue.skip(3);
                },
                { name: 'RangeError', message: "Can't skip 3 bytes when 2 are queued." },
            );
            Assert.equal(Array.from(queue.view), [1, 2]);
        });

        Test.case('handles skipping all data', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2, 3]);
            queue.write(data);

            queue.skip(3);

            Assert.equal(queue.length, 0);
        });

        Test.case('handles skipping 0 bytes', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2, 3]);
            queue.write(data);

            queue.skip(0);

            Assert.equal(queue.length, 3);
            Assert.equal(Array.from(queue.view), [1, 2, 3]);
        });
    });

    Test.group('indexOf', function() {
        Test.case('finds where a queued byte sits, counted from the front', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2, 3, 4]);
            queue.write(data);

            Assert.equal(queue.indexOf(3), 2);
            Assert.equal(queue.indexOf(1), 0);
            Assert.equal(queue.indexOf(4), 3);
        });

        Test.case('answers -1 for a byte not queued', function() {
            const queue = new ByteQueue();
            const data = new Uint8Array([1, 2, 3, 4]);
            queue.write(data);

            Assert.equal(queue.indexOf(5), -1);
        });

        Test.case('answers -1 for an empty queue', function() {
            const queue = new ByteQueue();

            Assert.equal(queue.indexOf(1), -1);
        });
    });

    Test.group('length', function() {
        Test.case('is 0 for an empty queue', function() {
            const queue = new ByteQueue();

            Assert.equal(queue.length, 0);
        });

        Test.case('returns correct length after writes', function() {
            const queue = new ByteQueue();

            Assert.equal(queue.length, 0);

            queue.write(new Uint8Array([1, 2]));
            Assert.equal(queue.length, 2);

            queue.write(new Uint8Array([3, 4, 5]));
            Assert.equal(queue.length, 5);
        });

        Test.case('returns correct length after reads', function() {
            const queue = new ByteQueue();
            queue.write(new Uint8Array([1, 2, 3, 4, 5]));

            Assert.equal(queue.length, 5);

            queue.read(2);
            Assert.equal(queue.length, 3);

            queue.skip(1);
            Assert.equal(queue.length, 2);
        });
    });

    Test.group('integration scenarios', function() {
        Test.case('handles mixed read/write operations', function() {
            const queue = new ByteQueue();

            // Write initial data
            queue.write(new Uint8Array([1, 2, 3, 4]));
            Assert.equal(queue.length, 4);

            // Read some data
            const read1 = queue.read(2);
            Assert.equal(Array.from(read1), [1, 2]);
            Assert.equal(queue.length, 2);

            // Write more data
            queue.write(new Uint8Array([5, 6]));
            Assert.equal(queue.length, 4);
            Assert.equal(Array.from(queue.view), [3, 4, 5, 6]);

            // Peek at data
            const peeked = queue.peek(2);
            Assert.equal(Array.from(peeked), [3, 4]);
            Assert.equal(queue.length, 4);

            // Skip some data
            queue.skip(1);
            Assert.equal(queue.length, 3);
            Assert.equal(Array.from(queue.view), [4, 5, 6]);
        });

        Test.case('keeps its queued bytes in order across reads and growth', function() {
            const queue = new ByteQueue(8);

            // Fill the buffer partially
            queue.write(new Uint8Array([1, 2, 3, 4]));

            // Read some to create space at beginning
            queue.read(2);
            Assert.equal(Array.from(queue.view), [3, 4]);

            // Write data that fits in available space
            queue.write(new Uint8Array([5, 6, 7, 8]));
            Assert.equal(Array.from(queue.view), [3, 4, 5, 6, 7, 8]);

            // Write data that requires growth
            queue.write(new Uint8Array([9, 10, 11, 12]));
            Assert.true(queue.buffer.byteLength > 8);
            Assert.equal(Array.from(queue.view), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
        });
    });
});
