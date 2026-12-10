// Holds the WebSocket frame computations to RFC 6455: its own examples from section 5.7 byte for byte, the three forms a
// length takes, frames cut short, and every way a peer's frame or message can break the protocol.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import {
    decodeWebSocketClosePayload,
    decodeWebSocketFrame,
    decodeWebSocketFrameHead,
    encodeWebSocketClosePayload,
    encodeWebSocketFrame,
    isWebSocketCloseCodeSendable,
    maskWebSocketPayload,
    webSocketFrameHeadByteCount,
    type WebSocketFrameInterface,
    type WebSocketFrameReadingOptionsInterface,
    WebSocketMessageAssembler,
} from '@nexus/source/protocols/web-socket-connection/WebSocketFrame';
import { Test } from '@nexus/source/testing/Test';

// The masking key section 5.7's masked examples use.
const exampleMaskingKey = new Uint8Array([0x37, 0xfa, 0x21, 0x3d]);

const fromServer: WebSocketFrameReadingOptionsInterface = { peerMasking: 'Unmasked', maximumPayloadBytes: 1_048_576 };
const fromClient: WebSocketFrameReadingOptionsInterface = { peerMasking: 'Masked', maximumPayloadBytes: 1_048_576 };

function textFrame(text: string, final = true): WebSocketFrameInterface {
    return { final, opcode: 'Text', payload: utf8ToBytes(text) };
}

// Decodes bytes that must hold one whole frame, and answers it.
function wholeFrame(bytes: Uint8Array, options: WebSocketFrameReadingOptionsInterface): WebSocketFrameInterface {
    const decoded = decodeWebSocketFrame(bytes, options);
    Assert.succeeded(decoded);
    Assert.true(decoded.complete, 'the bytes hold a whole frame');
    Assert.equal(decoded.byteCount, bytes.length);
    return decoded.frame;
}

Test.group("section 5.7's examples", function() {
    Test.case('a single-frame unmasked text message', function() {
        const bytes = new Uint8Array([0x81, 0x05, 0x48, 0x65, 0x6c, 0x6c, 0x6f]);
        Assert.equal(encodeWebSocketFrame(textFrame('Hello')), bytes);
        Assert.equal(wholeFrame(bytes, fromServer), { final: true, opcode: 'Text', payload: utf8ToBytes('Hello') });
    });

    Test.case('a single-frame masked text message', function() {
        const bytes = new Uint8Array([0x81, 0x85, 0x37, 0xfa, 0x21, 0x3d, 0x7f, 0x9f, 0x4d, 0x51, 0x58]);
        Assert.equal(encodeWebSocketFrame(textFrame('Hello'), exampleMaskingKey), bytes);
        Assert.equal(wholeFrame(bytes, fromClient), { final: true, opcode: 'Text', payload: utf8ToBytes('Hello') });
    });

    Test.case('a fragmented unmasked text message', function() {
        const first = new Uint8Array([0x01, 0x03, 0x48, 0x65, 0x6c]);
        const second = new Uint8Array([0x80, 0x02, 0x6c, 0x6f]);
        Assert.equal(encodeWebSocketFrame(textFrame('Hel', false)), first);
        Assert.equal(encodeWebSocketFrame({ final: true, opcode: 'Continuation', payload: utf8ToBytes('lo') }), second);
        const assembler = new WebSocketMessageAssembler();
        Assert.equal(assembler.take(wholeFrame(first, fromServer)), { outcome: 'Success', message: undefined });
        Assert.equal(assembler.heldByteCount, 3);
        Assert.equal(assembler.take(wholeFrame(second, fromServer)), {
            outcome: 'Success',
            message: { kind: 'Text', text: 'Hello' },
        });
        Assert.equal(assembler.heldByteCount, 0);
    });

    Test.case('an unmasked ping and a masked pong', function() {
        const ping = new Uint8Array([0x89, 0x05, 0x48, 0x65, 0x6c, 0x6c, 0x6f]);
        const pong = new Uint8Array([0x8a, 0x85, 0x37, 0xfa, 0x21, 0x3d, 0x7f, 0x9f, 0x4d, 0x51, 0x58]);
        Assert.equal(encodeWebSocketFrame({ final: true, opcode: 'Ping', payload: utf8ToBytes('Hello') }), ping);
        Assert.equal(
            encodeWebSocketFrame({ final: true, opcode: 'Pong', payload: utf8ToBytes('Hello') }, exampleMaskingKey),
            pong,
        );
        Assert.has(wholeFrame(pong, fromClient), { opcode: 'Pong', payload: utf8ToBytes('Hello') });
    });

    Test.case('256 bytes of binary in one frame, its length in two bytes', function() {
        const payload = new Uint8Array(256).fill(0xab);
        const bytes = encodeWebSocketFrame({ final: true, opcode: 'Binary', payload });
        Assert.equal(bytes.subarray(0, 4), new Uint8Array([0x82, 0x7e, 0x01, 0x00]));
        Assert.equal(bytes.length, 4 + 256);
        Assert.equal(wholeFrame(bytes, fromServer).payload, payload);
    });

    Test.case('64 KiB of binary in one frame, its length in eight bytes', function() {
        const payload = new Uint8Array(65_536).fill(0xcd);
        const bytes = encodeWebSocketFrame({ final: true, opcode: 'Binary', payload });
        Assert.equal(
            bytes.subarray(0, 10),
            new Uint8Array([0x82, 0x7f, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00]),
        );
        Assert.equal(wholeFrame(bytes, fromServer).payload, payload);
    });
});

Test.group('lengths', function() {
    Test.table(
        'writes each length in the fewest bytes that say it, and reads it back',
        [
            { name: '125, the most in seven bits', length: 125, headByteCount: 2 },
            { name: '126, the least in two bytes', length: 126, headByteCount: 4 },
            { name: '65535, the most in two bytes', length: 65_535, headByteCount: 4 },
            { name: '65536, the least in eight bytes', length: 65_536, headByteCount: 10 },
        ],
        function(testContext, row) {
            const payload = new Uint8Array(row.length).fill(7);
            const bytes = encodeWebSocketFrame({ final: true, opcode: 'Binary', payload }, exampleMaskingKey);
            Assert.equal(webSocketFrameHeadByteCount(bytes), row.headByteCount + 4);
            Assert.equal(wholeFrame(bytes, fromClient).payload, payload);
        },
    );

    Test.case('answers complete false for every cut of a frame short of its end', function() {
        const bytes = encodeWebSocketFrame(
            { final: true, opcode: 'Binary', payload: new Uint8Array(300).fill(1) },
            exampleMaskingKey,
        );
        for(let length = 0; length < bytes.length; length++) {
            Assert.equal(decodeWebSocketFrame(bytes.subarray(0, length), fromClient), {
                outcome: 'Success',
                complete: false,
            });
        }
        Assert.has(decodeWebSocketFrame(bytes, fromClient), { complete: true, byteCount: bytes.length });
    });

    Test.case('reads only the first frame of bytes that hold two', function() {
        const first = encodeWebSocketFrame(textFrame('one'));
        const bytes = new Uint8Array([...first, ...encodeWebSocketFrame(textFrame('two'))]);
        Assert.has(decodeWebSocketFrame(bytes, fromServer), { complete: true, byteCount: first.length });
    });
});

Test.group('a frame that breaks the protocol', function() {
    Test.table(
        'answers ProtocolError with close code 1002',
        [
            { name: 'a reserved bit set', head: [0xc1, 0x00], options: fromServer },
            { name: 'a reserved opcode', head: [0x83, 0x00], options: fromServer },
            { name: 'a fragmented ping', head: [0x09, 0x00], options: fromServer },
            { name: 'a ping of 126 bytes', head: [0x89, 0x7e, 0x00, 0x7e], options: fromServer },
            { name: 'an unmasked frame from a client', head: [0x81, 0x00], options: fromClient },
            { name: 'a masked frame from a server', head: [0x81, 0x80, 1, 2, 3, 4], options: fromServer },
            {
                name: 'a 64-bit length with its highest bit set',
                head: [0x82, 0x7f, 0x80, 0, 0, 0, 0, 0, 0, 0],
                options: fromServer,
            },
        ],
        function(testContext, row) {
            Assert.has(decodeWebSocketFrameHead(new Uint8Array(row.head), row.options), {
                outcome: 'Failure',
                failure: 'ProtocolError',
                closeCode: 1002,
            });
        },
    );

    Test.case('answers TooLarge with close code 1009 before reading a payload longer than allowed', function() {
        const head = encodeWebSocketFrame({ final: true, opcode: 'Binary', payload: new Uint8Array(17) }).subarray(
            0,
            2,
        );
        Assert.has(decodeWebSocketFrameHead(head, { peerMasking: 'Unmasked', maximumPayloadBytes: 16 }), {
            outcome: 'Failure',
            failure: 'TooLarge',
            closeCode: 1009,
        });
        Assert.succeeded(decodeWebSocketFrameHead(head, { peerMasking: 'Unmasked', maximumPayloadBytes: 17 }));
    });

    Test.case('throws for a control frame this side asks to write that the protocol forbids', function() {
        Assert.throws(function() {
            encodeWebSocketFrame({ final: false, opcode: 'Ping', payload: new Uint8Array(0) });
        });
        Assert.throws(function() {
            encodeWebSocketFrame({ final: true, opcode: 'Close', payload: new Uint8Array(126) });
        });
        Assert.throws(function() {
            maskWebSocketPayload(new Uint8Array(1), new Uint8Array(3));
        });
    });
});

Test.group('messages from fragments', function() {
    Test.case('puts together a message whose fragments split a character', function() {
        const bytes = utf8ToBytes('✓ done');
        const assembler = new WebSocketMessageAssembler();
        Assert.has(assembler.take({ final: false, opcode: 'Text', payload: bytes.subarray(0, 1) }), {
            message: undefined,
        });
        Assert.has(assembler.take({ final: false, opcode: 'Continuation', payload: bytes.subarray(1, 2) }), {
            message: undefined,
        });
        Assert.equal(assembler.take({ final: true, opcode: 'Continuation', payload: bytes.subarray(2) }), {
            outcome: 'Success',
            message: { kind: 'Text', text: '✓ done' },
        });
    });

    Test.case('answers a binary message as its bytes', function() {
        const assembler = new WebSocketMessageAssembler();
        Assert.has(assembler.take({ final: false, opcode: 'Binary', payload: new Uint8Array([1, 2]) }), {
            message: undefined,
        });
        Assert.equal(assembler.take({ final: true, opcode: 'Continuation', payload: new Uint8Array([3]) }), {
            outcome: 'Success',
            message: { kind: 'Binary', bytes: new Uint8Array([1, 2, 3]) },
        });
    });

    Test.case('answers ProtocolError for a continuation with no message to continue', function() {
        Assert.has(
            new WebSocketMessageAssembler().take({ final: true, opcode: 'Continuation', payload: new Uint8Array(0) }),
            {
                failure: 'ProtocolError',
                closeCode: 1002,
            },
        );
    });

    Test.case('answers ProtocolError for a new message begun before the last was finished', function() {
        const assembler = new WebSocketMessageAssembler();
        Assert.has(assembler.take(textFrame('first', false)), { message: undefined });
        Assert.has(assembler.take(textFrame('second')), { failure: 'ProtocolError', closeCode: 1002 });
    });

    Test.case('answers ProtocolError with close code 1007 for text that is not UTF-8', function() {
        Assert.has(
            new WebSocketMessageAssembler().take({
                final: true,
                opcode: 'Text',
                payload: new Uint8Array([0x61, 0xff]),
            }),
            { failure: 'ProtocolError', closeCode: 1007 },
        );
    });

    Test.case('throws for a control frame, which is the reader to answer', function() {
        Assert.throws(function() {
            return new WebSocketMessageAssembler().take({ final: true, opcode: 'Ping', payload: new Uint8Array(0) });
        });
    });
});

Test.group('close frames', function() {
    Test.case('writes a code and a reason, and reads them back', function() {
        const payload = encodeWebSocketClosePayload(4000, 'done ✓');
        Assert.equal(payload.subarray(0, 2), new Uint8Array([0x0f, 0xa0]));
        Assert.equal(decodeWebSocketClosePayload(payload), { outcome: 'Success', code: 4000, reason: 'done ✓' });
        Assert.equal(decodeWebSocketClosePayload(encodeWebSocketClosePayload()), {
            outcome: 'Success',
            code: undefined,
            reason: '',
        });
    });

    Test.table(
        'answers ProtocolError for a close that no endpoint sends',
        [
            { name: 'one byte, half a code', payload: [0x03], closeCode: 1002 },
            { name: '1005, which stands for no code', payload: [0x03, 0xed], closeCode: 1002 },
            { name: '999, below every code', payload: [0x03, 0xe7], closeCode: 1002 },
            { name: '5000, above every code', payload: [0x13, 0x88], closeCode: 1002 },
            { name: 'a reason that is not UTF-8', payload: [0x03, 0xe8, 0xff], closeCode: 1007 },
        ],
        function(testContext, row) {
            Assert.has(decodeWebSocketClosePayload(new Uint8Array(row.payload)), {
                failure: 'ProtocolError',
                closeCode: row.closeCode,
            });
        },
    );

    Test.case('says which codes an endpoint may send', function() {
        Assert.equal(
            [1000, 1001, 1004, 1005, 1006, 1011, 1014, 1015, 2999, 3000, 4999, 5000].map(isWebSocketCloseCodeSendable),
            [true, true, false, false, false, true, true, false, false, true, true, false],
        );
    });

    Test.case('throws for a close this side asks to send that it may not', function() {
        Assert.throws(function() {
            encodeWebSocketClosePayload(1006);
        });
        Assert.throws(function() {
            encodeWebSocketClosePayload(undefined, 'a reason without a code');
        });
        Assert.throws(function() {
            encodeWebSocketClosePayload(1000, 'x'.repeat(124));
        });
    });
});
