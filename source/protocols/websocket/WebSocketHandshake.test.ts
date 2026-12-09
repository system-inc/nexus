// Holds the opening handshake to RFC 6455 section 4: the accept for section 1.3's own key, the request a client writes,
// what a server answers each request, and what a client accepts as a server's answer.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import {
    checkWebSocketUpgradeAnswer,
    webSocketAccept,
    webSocketClientRequest,
    webSocketKey,
    webSocketRejectionStatus,
    webSocketUpgradeAnswer,
} from '@nexus/source/protocols/websocket/WebSocketHandshake';
import { Test } from '@nexus/source/testing/Test';

// Section 1.3's example key, and the accept it gives.
const exampleKey = 'dGhlIHNhbXBsZSBub25jZQ==';
const exampleAccept = 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=';

function upgradeHeaders(changes: Readonly<Record<string, string | undefined>> = {}): Headers {
    const headers = new Headers({
        Host: 'server.example.com',
        Upgrade: 'websocket',
        Connection: 'Upgrade',
        'Sec-WebSocket-Key': exampleKey,
        'Sec-WebSocket-Version': '13',
    });
    for(const [name, value] of Object.entries(changes)) {
        if(value === undefined) {
            headers.delete(name);
        }
        else {
            headers.set(name, value);
        }
    }
    return headers;
}

function answerHeaders(changes: Readonly<Record<string, string | undefined>> = {}): Headers {
    const headers = new Headers({ Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Accept': exampleAccept });
    for(const [name, value] of Object.entries(changes)) {
        if(value === undefined) {
            headers.delete(name);
        }
        else {
            headers.set(name, value);
        }
    }
    return headers;
}

Test.group('keys', function() {
    Test.case("answers section 1.3's key with its accept", function() {
        Assert.equal(webSocketAccept(exampleKey), exampleAccept);
    });

    Test.case('draws a key of sixteen bytes in base64', function() {
        Assert.equal(
            webSocketKey(function(bytes) {
                bytes.set(utf8ToBytes('the sample nonce'));
            }),
            exampleKey,
        );
        Assert.matches(webSocketKey(), /^[A-Za-z0-9+/]{22}==$/u);
    });
});

Test.group('the client request', function() {
    Test.case('asks the URL path and query at its host, with the key and version 13', function() {
        Assert.equal(
            webSocketClientRequest(new URL('ws://example.com:8080/chat?room=1'), exampleKey, { Origin: 'here' }),
            'GET /chat?room=1 HTTP/1.1\r\nHost: example.com:8080\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
                `Sec-WebSocket-Key: ${exampleKey}\r\nSec-WebSocket-Version: 13\r\nOrigin: here\r\n\r\n`,
        );
    });

    Test.case('throws for a header the handshake writes itself, or one holding a line break', function() {
        Assert.throws(function() {
            webSocketClientRequest(new URL('ws://example.com/'), exampleKey, { Host: 'elsewhere' });
        });
        Assert.throws(function() {
            webSocketClientRequest(new URL('ws://example.com/'), exampleKey, { 'X-Note': 'one\r\nInjected: yes' });
        });
        Assert.throws(function() {
            webSocketClientRequest(new URL('ws://example.com/'), exampleKey, { 'Sec-WebSocket-Protocol': 'chat' });
        });
    });

    Test.case('offers subprotocols in the order given', function() {
        Assert.contains(
            webSocketClientRequest(new URL('ws://example.com/'), exampleKey, {}, ['codex-app-server', 'client.ahra']),
            '\r\nSec-WebSocket-Protocol: codex-app-server, client.ahra\r\n',
        );
    });

    Test.case('throws for a subprotocol that is no HTTP token, or one offered twice', function() {
        Assert.throws(function() {
            webSocketClientRequest(new URL('ws://example.com/'), exampleKey, {}, ['two words']);
        });
        Assert.throws(function() {
            webSocketClientRequest(new URL('ws://example.com/'), exampleKey, {}, ['chat', 'chat']);
        });
    });
});

Test.group('the server answer', function() {
    Test.case('answers 101 with the key accept', function() {
        Assert.equal(webSocketUpgradeAnswer('GET', upgradeHeaders({ Connection: 'keep-alive, Upgrade' })), {
            outcome: 'Success',
            answer:
                'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
                `Sec-WebSocket-Accept: ${exampleAccept}\r\n\r\n`,
        });
    });

    Test.table(
        'refuses a request that is no WebSocket opening',
        [
            { name: 'a POST', method: 'POST', changes: {}, status: '400' },
            { name: 'an upgrade to another protocol', method: 'GET', changes: { Upgrade: 'h2c' }, status: '400' },
            { name: 'no Connection: Upgrade', method: 'GET', changes: { Connection: 'keep-alive' }, status: '400' },
            { name: 'another version', method: 'GET', changes: { 'Sec-WebSocket-Version': '8' }, status: '426' },
            { name: 'no key', method: 'GET', changes: { 'Sec-WebSocket-Key': undefined }, status: '400' },
            {
                name: 'a key of other than sixteen bytes',
                method: 'GET',
                changes: { 'Sec-WebSocket-Key': 'c2hvcnQ=' },
                status: '400',
            },
        ],
        function(testContext, row) {
            const answer = webSocketUpgradeAnswer(row.method, upgradeHeaders(row.changes));
            Assert.failed(answer);
            Assert.startsWith(answer.answer, `HTTP/1.1 ${row.status} `);
        },
    );
});

Test.group('checking the server answer', function() {
    Test.case('accepts a 101 with the key accept', function() {
        Assert.equal(
            checkWebSocketUpgradeAnswer(
                { startLine: 'HTTP/1.1 101 Switching Protocols', headers: answerHeaders() },
                exampleKey,
                'server',
            ),
            { outcome: 'Success', protocol: undefined },
        );
    });

    Test.case('answers the subprotocol the server chose from those offered', function() {
        Assert.equal(
            checkWebSocketUpgradeAnswer(
                {
                    startLine: 'HTTP/1.1 101 Switching Protocols',
                    headers: answerHeaders({ 'Sec-WebSocket-Protocol': 'chat' }),
                },
                exampleKey,
                'server',
                ['superchat', 'chat'],
            ),
            { outcome: 'Success', protocol: 'chat' },
        );
        Assert.has(
            checkWebSocketUpgradeAnswer(
                {
                    startLine: 'HTTP/1.1 101 Switching Protocols',
                    headers: answerHeaders({ 'Sec-WebSocket-Protocol': 'other' }),
                },
                exampleKey,
                'server',
                ['superchat', 'chat'],
            ),
            { outcome: 'Failure', failure: 'ProtocolError' },
        );
    });

    Test.case('reads the status a server refused the handshake with', function() {
        Assert.equal(webSocketRejectionStatus({ failure: 'Rejected', text: 'HTTP/1.1 401 Unauthorized' }), 401);
        Assert.equal(webSocketRejectionStatus({ failure: 'Refused', text: '' }), undefined);
    });

    Test.case('answers Rejected for another status, carrying its status line', function() {
        Assert.equal(
            checkWebSocketUpgradeAnswer(
                { startLine: 'HTTP/1.1 404 Not Found', headers: new Headers() },
                exampleKey,
                'server',
            ),
            {
                outcome: 'Failure',
                failure: 'Rejected',
                message: 'server refused to open a WebSocket: HTTP/1.1 404 Not Found',
                text: 'HTTP/1.1 404 Not Found',
            },
        );
    });

    Test.table(
        'answers ProtocolError for a 101 that is no WebSocket answer',
        [
            { name: 'another accept', changes: { 'Sec-WebSocket-Accept': 'AAAAAAAAAAAAAAAAAAAAAAAAAAA=' } },
            { name: 'no upgrade to websocket', changes: { Upgrade: undefined } },
            { name: 'no Connection: Upgrade', changes: { Connection: undefined } },
            { name: 'an extension not asked for', changes: { 'Sec-WebSocket-Extensions': 'permessage-deflate' } },
            { name: 'a subprotocol not asked for', changes: { 'Sec-WebSocket-Protocol': 'chat' } },
        ],
        function(testContext, row) {
            Assert.has(
                checkWebSocketUpgradeAnswer(
                    { startLine: 'HTTP/1.1 101 Switching Protocols', headers: answerHeaders(row.changes) },
                    exampleKey,
                    'server',
                ),
                { outcome: 'Failure', failure: 'ProtocolError' },
            );
        },
    );
});
