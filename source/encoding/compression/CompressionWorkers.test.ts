// The threads a Zstandard compress starts: each piece moved to a thread and back as a whole frame, and every thread ended.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { decompress } from '@nexus/source/encoding/compression/Compression';
import { zstandardParameters } from '@nexus/source/encoding/compression/CompressionFormat';
import { startCompressionWorkers } from '@nexus/source/encoding/compression/CompressionWorkers';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// Dependencies - Local Components
import { RepeatedCompressionText } from './tests/CompressionSamples';

Test.group('startCompressionWorkers', function() {
    Test.case(
        'compresses pieces on several threads, each into a whole frame, moving their bytes',
        async function(testContext) {
            const workers = startCompressionWorkers(3, zstandardParameters({ format: 'Zstandard', level: 3 }));
            testContext.afterTest(workers.terminate);
            const texts = ['first', 'second', RepeatedCompressionText, 'fourth', 'fifth'];
            const pieces = texts.map(function(text) {
                return utf8ToBytes(text);
            });
            const compressed = await Promise.all(
                pieces.map(function(piece) {
                    return workers.compress(piece);
                }),
            );
            for(const [index, piece] of pieces.entries()) {
                // The piece's bytes went to the thread rather than being copied, so the caller's are gone.
                Assert.equal(piece.buffer.byteLength, 0);
                const answer = compressed[index];
                Assert.has(answer, { outcome: 'Compressed' });
                if(answer?.outcome !== 'Compressed') return;
                const restored = decompress(answer.frame, { format: 'Zstandard', maximumBytes: 1024 * 1024 });
                Assert.succeeded(restored);
                Assert.equal(restored.bytes, utf8ToBytes(texts[index] ?? ''));
            }
        },
    );

    Test.case('answers why a thread could not compress, as zstd refusing a parameter', async function(testContext) {
        // 99999 names no parameter of zstd's, so zstdCompressSync throws on the thread.
        const workers = startCompressionWorkers(1, { 99999: 1 });
        testContext.afterTest(workers.terminate);
        const answer = await workers.compress(utf8ToBytes('anything'));
        Assert.has(answer, { outcome: 'Thrown' });
        if(answer.outcome !== 'Thrown') return;
        Assert.true(answer.thrown.message.startsWith('zstd could not compress a piece: '));
    });

    Test.case('answers Thrown for every piece not yet done once terminated, and for any after', async function() {
        const workers = startCompressionWorkers(1, zstandardParameters({ format: 'Zstandard', level: 19 }));
        const pending = [
            workers.compress(utf8ToBytes(RepeatedCompressionText)),
            workers.compress(utf8ToBytes('waits')),
        ];
        await workers.terminate();
        const answers = await Promise.all(pending);
        Assert.has(answers[1], { outcome: 'Thrown' });
        const after = await workers.compress(utf8ToBytes('too late'));
        Assert.has(after, { outcome: 'Thrown' });
        // A second terminate does nothing more.
        await workers.terminate();
    });
});
