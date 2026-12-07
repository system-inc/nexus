/*
 * Checks File's named pipes against a real temporary directory: making one, and opening each end without waiting, each
 * failure kind produced by this machine's own system, since the property under test is what the system answers and how
 * the module names it.
 */

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Test } from '@nexus/source/testing/Test';

Test.group('File, named pipes', function() {
    Test.case('creates a named pipe with the permissions asked for, which status names', function(testContext) {
        const path = NodePath.join(testContext.temporaryDirectory(), 'inbox.pipe');

        Assert.equal(File.createNamedPipe(path, { permissions: 0o600 }), { outcome: 'Success' });

        Assert.has(File.status(path), { outcome: 'Success', type: 'NamedPipe', permissions: 0o600 });
    });

    Test.case(
        'fails AlreadyExists where something is, and Missing where the directory above is not',
        function(testContext) {
            const directory = testContext.temporaryDirectory();
            const taken = NodePath.join(directory, 'taken.pipe');
            Assert.succeeded(File.write(taken, 'a file'));
            const homeless = NodePath.join(directory, 'Absent', 'inbox.pipe');

            Assert.equal(File.createNamedPipe(taken), {
                outcome: 'Failure',
                failure: 'AlreadyExists',
                message: `cannot create ${taken}: already exists`,
                path: taken,
                code: 'EEXIST',
            });
            Assert.has(File.createNamedPipe(homeless), { outcome: 'Failure', failure: 'Missing' });
        },
    );

    Test.case('carries what a writer puts in to a reader, and reads nothing when nothing came', function(testContext) {
        const path = NodePath.join(testContext.temporaryDirectory(), 'inbox.pipe');
        Assert.succeeded(File.createNamedPipe(path));
        const reading = File.openPipeForReading(path);
        Assert.succeeded(reading);
        testContext.afterTest(function() {
            reading.pipe.close();
        });
        const writing = File.openPipeForWriting(path);
        Assert.succeeded(writing);
        testContext.afterTest(function() {
            writing.pipe.close();
        });

        Assert.equal(writing.pipe.write('{"sequence":1}\n'), { outcome: 'Success', writtenBytes: 15 });
        const delivered = reading.pipe.read();
        const nothing = reading.pipe.read();

        Assert.succeeded(delivered);
        Assert.equal(new TextDecoder().decode(delivered.bytes), '{"sequence":1}\n');
        Assert.succeeded(nothing);
        Assert.equal(nothing.bytes.byteLength, 0);
    });

    Test.case('fails NoReader to write where nothing reads, unless evenWithoutReader', function(testContext) {
        const path = NodePath.join(testContext.temporaryDirectory(), 'inbox.pipe');
        Assert.succeeded(File.createNamedPipe(path));

        Assert.equal(File.openPipeForWriting(path), {
            outcome: 'Failure',
            failure: 'NoReader',
            message: `cannot write ${path}: no reader`,
            path,
            code: 'ENXIO',
        });
        const held = File.openPipeForWriting(path, { evenWithoutReader: true });
        Assert.succeeded(held);
        testContext.afterTest(function() {
            held.pipe.close();
        });
        Assert.has(held.pipe.write('typed ahead'), { outcome: 'Success', writtenBytes: 11 });
        const reading = File.openPipeForReading(path);
        Assert.succeeded(reading);
        testContext.afterTest(function() {
            reading.pipe.close();
        });
        const typed = reading.pipe.read();
        Assert.succeeded(typed);
        Assert.equal(new TextDecoder().decode(typed.bytes), 'typed ahead');
    });

    Test.case('fails NotNamedPipe for a file, and Missing for nothing, at the path', function(testContext) {
        const directory = testContext.temporaryDirectory();
        const plain = NodePath.join(directory, 'plain.txt');
        Assert.succeeded(File.write(plain, 'mail would vanish into this'));

        Assert.equal(File.openPipeForWriting(plain), {
            outcome: 'Failure',
            failure: 'NotNamedPipe',
            message: `cannot write ${plain}: not a named pipe`,
            path: plain,
            code: undefined,
        });
        Assert.has(File.openPipeForReading(plain), { outcome: 'Failure', failure: 'NotNamedPipe' });
        Assert.has(File.openPipeForWriting(NodePath.join(directory, 'absent.pipe')), {
            outcome: 'Failure',
            failure: 'Missing',
        });
        Assert.equal(File.readText(plain), { outcome: 'Success', text: 'mail would vanish into this' });
    });

    Test.case('fails a write to a full pipe rather than waiting', function(testContext) {
        const path = NodePath.join(testContext.temporaryDirectory(), 'stuck.pipe');
        Assert.succeeded(File.createNamedPipe(path));
        const reading = File.openPipeForReading(path);
        Assert.succeeded(reading);
        testContext.afterTest(function() {
            reading.pipe.close();
        });
        const writing = File.openPipeForWriting(path);
        Assert.succeeded(writing);
        testContext.afterTest(function() {
            writing.pipe.close();
        });
        const filler = new Uint8Array(4096).fill(46);

        let refused: ReturnType<typeof writing.pipe.write> | undefined;
        for(let written = 0; written < 4 * 1024 * 1024 && refused === undefined; written += filler.length) {
            const answer = writing.pipe.write(filler);
            if(answer.outcome === 'Failure') {
                refused = answer;
            }
        }

        Assert.has(Assert.exists(refused, 'a pipe holds less than 4 MiB'), {
            outcome: 'Failure',
            failure: 'Other',
            code: 'EAGAIN',
        });
    });

    Test.case('throws a BugError for a write or a read after close', function(testContext) {
        const path = NodePath.join(testContext.temporaryDirectory(), 'inbox.pipe');
        Assert.succeeded(File.createNamedPipe(path));
        const reading = File.openPipeForReading(path);
        Assert.succeeded(reading);
        const writing = File.openPipeForWriting(path);
        Assert.succeeded(writing);

        writing.pipe.close();
        reading.pipe.close();
        writing.pipe.close();

        Assert.throws(
            function() {
                return writing.pipe.write('late');
            },
            { name: 'BugError' },
        );
        Assert.throws(
            function() {
                return reading.pipe.read();
            },
            { name: 'BugError' },
        );
    });
});
