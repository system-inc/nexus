/*
 * A WebSocket open over a socket connection, its opening handshake done, read a message at a time and written whole,
 * each call answering a value, as SocketConnection's are. Pings are answered and pongs heard inside receive, so a
 * connection someone is receiving on keeps itself alive without its caller seeing either; fragments are put together
 * into the message they make; and the closing handshake runs both ways: a peer's close is answered with its code, and
 * close sends this side's and waits, a bounded time, for the peer's.
 *
 * A frame's head and payload are read whole with readBytes, which takes nothing when a read's own time passes, and the
 * frame under way is kept between receives, so a receive that times out mid-frame leaves the next one to finish it. A
 * failure of the connection, or a peer that breaks the protocol, is kept: the connection is closed and every later call
 * answers it again. A peer that breaks the protocol is first told why with a close frame carrying the code for it.
 */

// Dependencies - Nexus
import { concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { BugError } from '@nexus/source/errors/Bug';
import { refuseUnlessSocketTimeout, type SocketConnectionInterface } from '@nexus/source/protocols/SocketConnection';
import { socketFailure, type SocketFailureKindType } from '@nexus/source/protocols/SocketFailure';
import {
    decodeWebSocketClosePayload,
    decodeWebSocketFrameHead,
    encodeWebSocketClosePayload,
    encodeWebSocketFrame,
    maskWebSocketPayload,
    WebSocketCloseCodes,
    type WebSocketFrameFailureInterface,
    webSocketFrameHeadByteCount,
    type WebSocketFrameHeadInterface,
    type WebSocketFrameInterface,
    WebSocketMessageAssembler,
    type WebSocketMessageType,
} from '@nexus/source/protocols/web-socket-connection/WebSocketFrame';
import { Random } from '@nexus/source/security/Random';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';
import { Clock, type ClockTimerInterface } from '@nexus/source/time/Clock';

/*
 * Why a WebSocket call failed: any of a socket's reasons (SocketFailure.ts), ClosedEarly too for a peer that closed the
 * connection without a close frame, and two of its own:
 * - Rejected: the server answered the opening handshake with a status other than 101, as 404 or 426.
 * - ProtocolError: the peer broke RFC 6455: a frame no WebSocket sends, text that isn't UTF-8, a 101 that isn't a
 *   WebSocket's.
 */
export type WebSocketFailureKindType = SocketFailureKindType | 'Rejected' | 'ProtocolError';

// A failure in the same shape as a socket's, so a socket's failure is a WebSocket's as it is.
export interface WebSocketFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: WebSocketFailureKindType;
    readonly message: string;
    // The system's name for what went wrong, as a socket's failure carries it; undefined for the protocol's own.
    readonly code: string | undefined;
    // For Rejected and a handshake's ProtocolError, the status line the server answered; empty otherwise.
    readonly text: string;
}

export type WebSocketResultType<Fields extends object = object> =
    ({ readonly outcome: 'Success' } & Fields) | WebSocketFailureInterface;

// Which end of the WebSocket this side is: a client masks what it sends, and a server requires that of its client.
export type WebSocketRoleType = 'Client' | 'Server';

// A message received, or the end once the closing handshake is done, with the code and reason the peer's close carried.
export type WebSocketReceiveResultType =
    | { readonly outcome: 'Success'; readonly ended: false; readonly message: WebSocketMessageType }
    | {
          readonly outcome: 'Success';
          readonly ended: true;
          // The peer's close code, undefined when its close carried none, or when the peer closed the connection
          // without answering this side's close.
          readonly closeCode: number | undefined;
          readonly closeReason: string;
      }
    | WebSocketFailureInterface;

export interface WebSocketReceiveOptionsInterface {
    // How long this receive may wait for a whole message, a finite number no less than zero. Its passing answers
    // TimedOut and leaves the connection open, with the frame under way kept for the next receive.
    readonly timeoutInMilliseconds?: number;
}

export interface WebSocketCloseOptionsInterface {
    // The close code to send, 1000 unless given, and the reason, at most 123 bytes of UTF-8.
    readonly code?: number;
    readonly reason?: string;
    // How long to wait for the peer's close before closing the connection without it; 2,000 unless given.
    readonly timeoutInMilliseconds?: number;
}

/*
 * A WebSocket open. Receives go one at a time, since two waiting at once would race for the same frames: a receive begun
 * while another waits is the caller's defect, so it throws. Sends may be made while a receive waits. The connection
 * belongs to whoever opened or was handed it, who closes it when done.
 */
export interface WebSocketConnectionInterface {
    // The next whole message, the end once the peer's close has come, or the failure that ended the connection.
    readonly receive: (options?: WebSocketReceiveOptionsInterface) => Promise<WebSocketReceiveResultType>;
    // Sends text as a text message, or bytes as a binary one, answering once the system has taken it.
    readonly send: (message: string | Uint8Array) => Promise<WebSocketResultType>;
    /*
     * The closing handshake from this side: sends a close frame and waits for the peer's, hearing a receive already
     * waiting take it or reading for it, messages that come first let go, then closes the connection. Settles once the
     * connection is closed, which it is however the handshake went, so it answers nothing: how it went is what every
     * receive after answers, the end with the peer's close code, or why the peer's close didn't come. Closing a
     * connection already closed does nothing more.
     */
    readonly close: (options?: WebSocketCloseOptionsInterface) => Promise<void>;
    // Closes the connection at once, with no closing handshake; a receive waiting answers Stopped.
    readonly terminate: () => void;
    // Whether messages may still be sent: no close frame has gone either way, and the connection hasn't failed.
    readonly isOpen: () => boolean;
}

export interface WebSocketConnectionOptionsInterface {
    readonly role: WebSocketRoleType;
    // Names the peer in every failure's message.
    readonly addressWords: string;
    // The longest message to take, in bytes, its fragments together; a longer one answers TooLarge. 100 MiB unless
    // given.
    readonly maximumMessageBytes?: number;
}

// The longest message taken unless the options say otherwise, the most the platform's own server takes by default.
const defaultMaximumMessageBytes = 104_857_600;

const defaultCloseTimeoutInMilliseconds = 2_000;

// A WebSocket failure of the kind given, saying message.
export function webSocketFailure(
    failure: WebSocketFailureKindType,
    message: string,
    details: { readonly code?: string | undefined; readonly text?: string } = {},
): WebSocketFailureInterface {
    return { outcome: 'Failure', failure, message, code: details.code, text: details.text ?? '' };
}

/*
 * Opens a WebSocket over a socket connection whose opening handshake is done. From here the WebSocket owns the
 * connection, which it closes when the closing handshake ends, when it fails, or when it is terminated.
 */
export function openWebSocketConnection(
    socketConnection: SocketConnectionInterface,
    options: WebSocketConnectionOptionsInterface,
): WebSocketConnectionInterface {
    const maximumMessageBytes = options.maximumMessageBytes ?? defaultMaximumMessageBytes;
    if(!Number.isSafeInteger(maximumMessageBytes) || maximumMessageBytes < 0) {
        throw new RangeError(
            `maximumMessageBytes must be a whole number no less than zero, not ${String(maximumMessageBytes)}`,
        );
    }
    const peerMasking = options.role === 'Server' ? 'Masked' : 'Unmasked';
    const assembler = new WebSocketMessageAssembler();
    // The frame under way, kept between receives: its first two bytes once read, then its head once whole.
    let firstTwoBytes: Uint8Array | undefined;
    let pendingHead: WebSocketFrameHeadInterface | undefined;
    let receiving = false;
    let closeSent = false;
    // The peer's close once it has come, which every receive after answers.
    let peerClose: { readonly closeCode: number | undefined; readonly closeReason: string } | undefined;
    // The failure that ended the connection, kept for every call after it.
    let failure: WebSocketFailureInterface | undefined;
    let finished = false;
    const whenFinished = Promise.withResolvers<void>();

    // Closes the socket connection, once, which a read waiting on it answers Stopped.
    function finish(): void {
        if(finished) {
            return;
        }
        finished = true;
        socketConnection.close();
        whenFinished.resolve();
    }

    function failWith(ending: WebSocketFailureInterface): WebSocketFailureInterface {
        failure ??= ending;
        finish();
        return failure;
    }

    // A frame's bytes as this side sends them: a client masks each frame with a key of its own, section 5.3, which
    // section 10.3 requires be unpredictable, so it draws from the platform's cryptographic source always.
    function frameBytes(frame: WebSocketFrameInterface): Uint8Array<ArrayBuffer> {
        return encodeWebSocketFrame(
            frame,
            options.role === 'Client' ? Random.bytes(4, RandomNativeAdapter.fillBytes) : undefined,
        );
    }

    async function write(frame: WebSocketFrameInterface): Promise<WebSocketResultType> {
        const written = await socketConnection.write(frameBytes(frame));
        return written.outcome === 'Failure' ? failWith(written) : { outcome: 'Success' };
    }

    /*
     * Sends this side's close frame, once. A write that fails is kept as the connection's failure, as every write here
     * is, so a caller that must answer it reads that failure.
     */
    async function sendClose(code: number | undefined, reason: string): Promise<void> {
        closeSent = true;
        const written = await socketConnection.write(
            frameBytes({ final: true, opcode: 'Close', payload: encodeWebSocketClosePayload(code, reason) }),
        );
        if(written.outcome === 'Failure') {
            failWith(written);
        }
    }

    // Answers a peer that broke the protocol: tells it why with a close frame, unless this side's has gone, and closes.
    async function failProtocol(frameFailure: WebSocketFrameFailureInterface): Promise<WebSocketFailureInterface> {
        failure ??= webSocketFailure(
            frameFailure.failure,
            `the WebSocket from ${options.addressWords} failed: ${frameFailure.message}`,
        );
        // The connection fails with the protocol's failure, kept above, whether or not the peer heard why.
        if(!closeSent && !finished) {
            await sendClose(frameFailure.closeCode, '');
        }
        return failWith(failure);
    }

    /*
     * count bytes of the frame under way, or the end when the peer closed the connection before the first of them, or a
     * failure. A read's own time passing takes nothing and is answered without being kept; any other failure is the
     * connection's. The deadline is on the clock's elapsed reading, as every deadline here is, so the machine setting
     * its clock neither cuts a read short nor lets it run on.
     */
    async function readFrameBytes(
        count: number,
        deadlineInMilliseconds: number | undefined,
    ): Promise<Uint8Array | 'Ended' | WebSocketFailureInterface> {
        const read = await socketConnection.readBytes(
            count,
            deadlineInMilliseconds === undefined
                ? {}
                : {
                      timeoutInMilliseconds: Math.max(0, deadlineInMilliseconds - Clock.elapsedInMilliseconds()),
                  },
        );
        if(read.outcome === 'Failure') {
            return read.failure === 'TimedOut' && failure === undefined ? read : failWith(read);
        }
        return read.ended ? 'Ended' : read.bytes;
    }

    function interruptedMidFrame(): WebSocketFailureInterface {
        return failWith(
            socketFailure('ClosedEarly', `${options.addressWords} closed the connection in the middle of a frame`),
        );
    }

    // The next frame, its payload unmasked, or the end when the peer closed the connection between frames, or a failure.
    async function nextFrame(
        deadlineInMilliseconds: number | undefined,
    ): Promise<WebSocketFrameInterface | 'Ended' | WebSocketFailureInterface> {
        if(firstTwoBytes === undefined) {
            const read = await readFrameBytes(2, deadlineInMilliseconds);
            if(!(read instanceof Uint8Array)) {
                return read;
            }
            firstTwoBytes = read;
        }
        if(pendingHead === undefined) {
            const headByteCount = webSocketFrameHeadByteCount(firstTwoBytes);
            let head = firstTwoBytes;
            if(headByteCount > 2) {
                const rest = await readFrameBytes(headByteCount - 2, deadlineInMilliseconds);
                if(rest === 'Ended') {
                    return interruptedMidFrame();
                }
                if(!(rest instanceof Uint8Array)) {
                    return rest;
                }
                head = concatenateBytes([firstTwoBytes, rest]);
            }
            const decoded = decodeWebSocketFrameHead(head, {
                peerMasking,
                // A data frame's payload joins the fragments already held, which together may be no longer than allowed.
                maximumPayloadBytes: Math.max(0, maximumMessageBytes - assembler.heldByteCount),
            });
            if(decoded.outcome === 'Failure') {
                return failProtocol(decoded);
            }
            pendingHead = decoded.head;
        }
        let payload: Uint8Array = new Uint8Array(0);
        if(pendingHead.payloadByteCount > 0) {
            const read = await readFrameBytes(pendingHead.payloadByteCount, deadlineInMilliseconds);
            if(read === 'Ended') {
                return interruptedMidFrame();
            }
            if(!(read instanceof Uint8Array)) {
                return read;
            }
            payload = read;
        }
        const head = pendingHead;
        firstTwoBytes = undefined;
        pendingHead = undefined;
        return {
            final: head.final,
            opcode: head.opcode,
            payload: head.maskingKey === undefined ? payload : maskWebSocketPayload(payload, head.maskingKey),
        };
    }

    // Reads frames until a whole message, answering control frames on the way, or the end, or a failure.
    async function receiveMessage(deadlineInMilliseconds: number | undefined): Promise<WebSocketReceiveResultType> {
        while(true) {
            if(peerClose !== undefined) {
                return { outcome: 'Success', ended: true, ...peerClose };
            }
            if(failure !== undefined) {
                return failure;
            }
            const frame = await nextFrame(deadlineInMilliseconds);
            if(frame === 'Ended') {
                // A peer that closes the connection once this side's close has gone has closed, if without answering.
                if(closeSent) {
                    peerClose = { closeCode: undefined, closeReason: '' };
                    finish();
                    continue;
                }
                return failWith(
                    socketFailure('ClosedEarly', `${options.addressWords} closed the connection without a close frame`),
                );
            }
            if('outcome' in frame) {
                return frame;
            }
            if(frame.opcode === 'Ping') {
                // A ping is answered with its own payload, section 5.5.2, until this side has said it is closing.
                if(!closeSent) {
                    const answered = await write({ final: true, opcode: 'Pong', payload: frame.payload });
                    if(answered.outcome === 'Failure') {
                        return answered;
                    }
                }
                continue;
            }
            if(frame.opcode === 'Pong') {
                continue;
            }
            if(frame.opcode === 'Close') {
                const decoded = decodeWebSocketClosePayload(frame.payload);
                if(decoded.outcome === 'Failure') {
                    return failProtocol(decoded);
                }
                peerClose = { closeCode: decoded.code, closeReason: decoded.reason };
                /*
                 * A close is answered with the code it carried, section 5.5.1, unless this side's has gone already. The
                 * peer has closed, so the end is answered whether or not the answer reached it.
                 */
                if(!closeSent) {
                    await sendClose(decoded.code, '');
                }
                finish();
                continue;
            }
            const assembled = assembler.take(frame);
            if(assembled.outcome === 'Failure') {
                return failProtocol(assembled);
            }
            if(assembled.message !== undefined) {
                return { outcome: 'Success', ended: false, message: assembled.message };
            }
        }
    }

    function refuseWhileReceiving(): void {
        if(receiving) {
            throw new BugError(
                `a receive on the WebSocket to ${options.addressWords} began while another waited; ` +
                    'receive one message at a time',
            );
        }
    }

    return {
        receive: async function(receiveOptions = {}) {
            refuseUnlessSocketTimeout(receiveOptions.timeoutInMilliseconds);
            refuseWhileReceiving();
            receiving = true;
            try {
                return await receiveMessage(
                    receiveOptions.timeoutInMilliseconds === undefined
                        ? undefined
                        : Clock.elapsedInMilliseconds() + receiveOptions.timeoutInMilliseconds,
                );
            }
            finally {
                receiving = false;
            }
        },
        send: async function(message) {
            if(failure !== undefined) {
                return failure;
            }
            if(closeSent || finished) {
                return socketFailure('Stopped', `the WebSocket to ${options.addressWords} is closing`);
            }
            return write(
                typeof message === 'string'
                    ? { final: true, opcode: 'Text', payload: utf8ToBytes(message) }
                    : { final: true, opcode: 'Binary', payload: message },
            );
        },
        close: async function(closeOptions = {}) {
            const timeoutInMilliseconds = closeOptions.timeoutInMilliseconds ?? defaultCloseTimeoutInMilliseconds;
            refuseUnlessSocketTimeout(timeoutInMilliseconds);
            const code = closeOptions.code ?? WebSocketCloseCodes.Normal;
            const reason = closeOptions.reason ?? '';
            // Encoded first, so a code or a reason that can't be sent is refused even on a connection already closed.
            encodeWebSocketClosePayload(code, reason);
            if(finished) {
                return;
            }
            if(!closeSent) {
                await sendClose(code, reason);
                // A close frame that couldn't be written is kept as the connection's failure, which closed it.
                if(failure !== undefined) {
                    return;
                }
            }
            if(receiving) {
                // The receive waiting takes the peer's close, which finishes the connection; this waits for that.
                let timer: ClockTimerInterface | undefined;
                await Promise.race([
                    whenFinished.promise,
                    new Promise<void>(function(resolve) {
                        timer = Clock.schedule(resolve, timeoutInMilliseconds);
                    }),
                ]);
                timer?.cancel();
            }
            else {
                receiving = true;
                try {
                    const deadlineInMilliseconds = Clock.elapsedInMilliseconds() + timeoutInMilliseconds;
                    while(true) {
                        const received = await receiveMessage(deadlineInMilliseconds);
                        if(received.outcome === 'Failure' || received.ended) {
                            break;
                        }
                    }
                }
                finally {
                    receiving = false;
                }
            }
            // A peer that never answered leaves its silence as the connection's failure, for a receive to answer.
            if(peerClose === undefined) {
                failWith(
                    socketFailure(
                        'TimedOut',
                        `${options.addressWords} didn't answer the close in ${String(timeoutInMilliseconds)} ms`,
                    ),
                );
            }
        },
        terminate: function() {
            if(!finished) {
                failWith(socketFailure('Stopped', `the WebSocket to ${options.addressWords} was closed`));
            }
        },
        isOpen: function() {
            return !closeSent && !finished;
        },
    };
}
