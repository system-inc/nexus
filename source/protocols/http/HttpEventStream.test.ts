// Holds readHttpEventStream to the frames it hands over and the outcome it answers, reading bodies an adapter hands
// back from pieces this file writes, so no connection is made.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { Http } from '@nexus/source/protocols/Http';
import {
    httpEventStreamFrameFromBlock,
    type HttpEventStreamFrameInterface,
    readHttpEventStream,
} from '@nexus/source/protocols/http/HttpEventStream';
import type { HttpRequestStreamedBodyInterface } from '@nexus/source/protocols/http/HttpRequest';
import { Test } from '@nexus/source/testing/Test';

// A streamed body whose pieces are the texts given, then an end, or the error given in place of the end.
async function streamedBodyOf(pieces: readonly string[], ending?: Error): Promise<HttpRequestStreamedBodyInterface> {
    const answer = await Http.requestStream('https://example.com/events', {
        http: {
            fetch: async function() {
                // One piece a pull, since an error clears whatever is still queued, as a connection cut off would.
                let next = 0;
                const stream = new ReadableStream<Uint8Array>({
                    pull: function(controller) {
                        const piece = pieces[next];
                        next += 1;
                        if(piece !== undefined) {
                            controller.enqueue(utf8ToBytes(piece));
                        }
                        else if(ending === undefined) {
                            controller.close();
                        }
                        else {
                            controller.error(ending);
                        }
                    },
                });
                return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
            },
        },
    });
    Assert.succeeded(answer);
    return answer.body;
}

Test.group('httpEventStreamFrameFromBlock', function() {
    Test.case('reads the event name, joined data lines and id', function() {
        Assert.equal(httpEventStreamFrameFromBlock('event: update\ndata: one\ndata: two\nid: 7'), {
            event: 'update',
            data: 'one\ntwo',
            id: '7',
        });
    });

    Test.case('answers null for a heartbeat comment, which carries no data', function() {
        Assert.equal(httpEventStreamFrameFromBlock(': still here'), null);
    });
});

Test.group('readHttpEventStream', function() {
    Test.case(
        'hands over each frame, across pieces and line endings, and answers Success at the end',
        async function() {
            const body = await streamedBodyOf(['data: first\r\n\r\nevent: named\nda', 'ta: second\n\n: heartbeat\n\n']);
            const frames: HttpEventStreamFrameInterface[] = [];
            let piecesHeard = 0;
            const result = await readHttpEventStream(
                body,
                function(frame) {
                    frames.push(frame);
                    return true;
                },
                function() {
                    piecesHeard += 1;
                },
            );
            Assert.succeeded(result);
            Assert.equal(frames, [
                { event: 'message', data: 'first', id: null },
                { event: 'named', data: 'second', id: null },
            ]);
            Assert.equal(piecesHeard, 2);
        },
    );

    Test.case('stops at the frame onFrame answers false to, and releases the body', async function() {
        const body = await streamedBodyOf(['data: one\n\ndata: two\n\ndata: three\n\n']);
        const frames: string[] = [];
        const result = await readHttpEventStream(body, function(frame) {
            frames.push(frame.data);
            return frame.data !== 'two';
        });
        Assert.succeeded(result);
        Assert.equal(frames, ['one', 'two']);
        const after = await body.read();
        Assert.succeeded(after);
        Assert.true(after.ended);
    });

    Test.case('answers BodyInterrupted, after the frames that arrived, when the body is cut off', async function() {
        const body = await streamedBodyOf(['data: arrived\n\n'], new TypeError('terminated'));
        const frames: string[] = [];
        const result = await readHttpEventStream(body, function(frame) {
            frames.push(frame.data);
            return true;
        });
        Assert.failed(result, { message: "https://example.com's answer was cut off: failed" });
        Assert.equal(result.failure, 'BodyInterrupted');
        Assert.equal(frames, ['arrived']);
    });

    Test.case('throws on a bug in onFrame rather than answering it as a failure', async function() {
        const body = await streamedBodyOf(['data: one\n\n']);
        await Assert.rejects(
            readHttpEventStream(body, function() {
                throw new RangeError('a bug in the handler');
            }),
            { name: 'RangeError', message: 'a bug in the handler' },
        );
    });
});
