/*
 * The frames a WebSocket speaks, RFC 6455 section 5, as plain computations over bytes: a frame's head read and checked,
 * a frame written, a payload masked, a close frame's code and reason, and the messages fragments make. Nothing here
 * reads a socket, so a connection (WebSocketConnection.ts) reads the bytes, and these say what they mean.
 *
 * A peer that breaks the protocol is answered a failure carrying the close code that tells it why, 1002 for a frame no
 * WebSocket sends, 1007 for text that isn't UTF-8, 1009 for a message larger than allowed, so the connection can say so
 * before it closes. A frame this side asks to write that the protocol forbids is the caller's defect, and throws.
 */

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';

// What a frame carries: a piece of a message, a whole one, or one of the three control frames.
export type WebSocketOpcodeType = 'Continuation' | 'Text' | 'Binary' | 'Close' | 'Ping' | 'Pong';

// Whether the peer's frames must come masked, as a server requires of a client's, or unmasked, as a client of a server's.
export type WebSocketMaskingType = 'Masked' | 'Unmasked';

export interface WebSocketFrameInterface {
    // Whether this is the last frame of its message; a control frame is always its own last.
    readonly final: boolean;
    readonly opcode: WebSocketOpcodeType;
    // The payload unmasked, as the application sent it.
    readonly payload: Uint8Array;
}

// A frame's head: everything before its payload.
export interface WebSocketFrameHeadInterface {
    readonly final: boolean;
    readonly opcode: WebSocketOpcodeType;
    // The four bytes the payload is masked with, or undefined for a payload sent as it is.
    readonly maskingKey: Uint8Array<ArrayBuffer> | undefined;
    readonly payloadByteCount: number;
}

export interface WebSocketFrameReadingOptionsInterface {
    readonly peerMasking: WebSocketMaskingType;
    // The longest payload to take, in bytes; a longer one answers TooLarge before any of it is read.
    readonly maximumPayloadBytes: number;
}

// Why the peer's bytes are no WebSocket: ProtocolError for a frame or a message the protocol forbids, TooLarge for one
// longer than allowed.
export interface WebSocketFrameFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: 'ProtocolError' | 'TooLarge';
    readonly message: string;
    // The close code that tells the peer why.
    readonly closeCode: number;
}

// A whole message, its text read as UTF-8 or its bytes as they came.
export type WebSocketMessageType =
    | { readonly kind: 'Text'; readonly text: string }
    | { readonly kind: 'Binary'; readonly bytes: Uint8Array<ArrayBuffer> };

// What a decode of bytes held answers: a whole frame and how many bytes it took, or that more are needed.
export type WebSocketFrameDecodeResultType =
    | {
          readonly outcome: 'Success';
          readonly complete: true;
          readonly frame: WebSocketFrameInterface;
          readonly byteCount: number;
      }
    | { readonly outcome: 'Success'; readonly complete: false }
    | WebSocketFrameFailureInterface;

// What a close frame says: the code, absent when it sent none, and the reason.
export type WebSocketCloseDecodeResultType =
    | { readonly outcome: 'Success'; readonly code: number | undefined; readonly reason: string }
    | WebSocketFrameFailureInterface;

// What a data frame taken into a message answers: the message it completes, or undefined while more are to come.
export type WebSocketMessageAssemblyResultType =
    | { readonly outcome: 'Success'; readonly message: WebSocketMessageType | undefined }
    | WebSocketFrameFailureInterface;

// The close codes RFC 6455 section 7.4.1 names that the failures here send.
export const WebSocketCloseCodes = {
    Normal: 1000,
    GoingAway: 1001,
    ProtocolError: 1002,
    InvalidText: 1007,
    TooLarge: 1009,
} as const;

// The opcode each four bits stand for; any other is reserved and no WebSocket sends it.
const opcodeOfBits: Readonly<Partial<Record<number, WebSocketOpcodeType>>> = {
    0x0: 'Continuation',
    0x1: 'Text',
    0x2: 'Binary',
    0x8: 'Close',
    0x9: 'Ping',
    0xa: 'Pong',
};

const bitsOfOpcode: Readonly<Record<WebSocketOpcodeType, number>> = {
    Continuation: 0x0,
    Text: 0x1,
    Binary: 0x2,
    Close: 0x8,
    Ping: 0x9,
    Pong: 0xa,
};

// The longest payload a control frame may carry, section 5.5.
const controlPayloadMost = 125;

// The longest reason a close frame may carry: the control frame's most, less the two bytes of its code.
const closeReasonMost = controlPayloadMost - 2;

// Whether the opcode is a control frame's, which may come between the fragments of a message.
export function isWebSocketControlOpcode(opcode: WebSocketOpcodeType): boolean {
    return opcode === 'Close' || opcode === 'Ping' || opcode === 'Pong';
}

/*
 * Whether a close frame may carry the code: those section 7.4.1 defines for an endpoint to send, 1012 to 1014 which the
 * IANA registry added since, and 3000 to 4999 for libraries and applications. 1004 is reserved, and 1005, 1006 and 1015
 * stand for a close without a code, and are never sent.
 */
export function isWebSocketCloseCodeSendable(code: number): boolean {
    if(!Number.isSafeInteger(code)) {
        return false;
    }
    if(code >= 3000 && code <= 4999) {
        return true;
    }
    return code >= 1000 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006;
}

function protocolError(
    message: string,
    closeCode: number = WebSocketCloseCodes.ProtocolError,
): WebSocketFrameFailureInterface {
    return { outcome: 'Failure', failure: 'ProtocolError', message, closeCode };
}

function tooLarge(message: string): WebSocketFrameFailureInterface {
    return { outcome: 'Failure', failure: 'TooLarge', message, closeCode: WebSocketCloseCodes.TooLarge };
}

/*
 * How many bytes a frame's head takes, read from its first two: two, then two or eight more for a longer length, then
 * four for the masking key when the payload is masked.
 */
export function webSocketFrameHeadByteCount(firstTwoBytes: Uint8Array): number {
    const second = firstTwoBytes[1];
    if(firstTwoBytes.length < 2 || second === undefined) {
        throw new RangeError(`a frame's head begins with two bytes, not ${String(firstTwoBytes.length)}`);
    }
    const lengthBits = second & 0x7f;
    const lengthByteCount = lengthBits === 126 ? 2 : lengthBits === 127 ? 8 : 0;
    return 2 + lengthByteCount + ((second & 0x80) === 0 ? 0 : 4);
}

/*
 * Reads a frame's head, all webSocketFrameHeadByteCount says it takes, and checks it against section 5: no reserved bit
 * set, since no extension is agreed; an opcode the protocol has; a control frame whole and short; a payload masked as
 * the peer's side must mask it; a 64-bit length with its highest bit clear; and the payload no longer than allowed.
 */
export function decodeWebSocketFrameHead(
    head: Uint8Array,
    options: WebSocketFrameReadingOptionsInterface,
): { readonly outcome: 'Success'; readonly head: WebSocketFrameHeadInterface } | WebSocketFrameFailureInterface {
    if(head.length < 2 || head.length !== webSocketFrameHeadByteCount(head)) {
        throw new RangeError(`a frame's head of ${String(head.length)} bytes is not the length its first two say`);
    }
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const first = view.getUint8(0);
    const second = view.getUint8(1);
    if((first & 0x70) !== 0) {
        return protocolError('a frame set a reserved bit, though no extension was agreed');
    }
    const opcode = opcodeOfBits[first & 0x0f];
    if(opcode === undefined) {
        return protocolError(`a frame has the reserved opcode ${String(first & 0x0f)}`);
    }
    const final = (first & 0x80) !== 0;
    const masked = (second & 0x80) !== 0;
    if(masked !== (options.peerMasking === 'Masked')) {
        return protocolError(
            options.peerMasking === 'Masked'
                ? 'a client sent a frame unmasked, which a client must mask'
                : 'a server sent a frame masked, which a server must not mask',
        );
    }
    const lengthBits = second & 0x7f;
    let payloadByteCount = lengthBits;
    let offset = 2;
    if(lengthBits === 126) {
        payloadByteCount = view.getUint16(2);
        offset = 4;
    }
    else if(lengthBits === 127) {
        const high = view.getUint32(2);
        if(high >= 0x80_00_00_00) {
            return protocolError('a frame said a 64-bit length with its highest bit set');
        }
        // Any high part past 2^21 is a length past the largest safe integer, longer than any limit allows.
        payloadByteCount = high * 0x1_00_00_00_00 + view.getUint32(6);
        offset = 10;
    }
    if(isWebSocketControlOpcode(opcode)) {
        if(!final) {
            return protocolError(`a ${opcode} frame came fragmented, which a control frame must not be`);
        }
        if(payloadByteCount > controlPayloadMost) {
            return protocolError(
                `a ${opcode} frame carries ${String(payloadByteCount)} bytes, more than a control frame's 125`,
            );
        }
    }
    else if(payloadByteCount > options.maximumPayloadBytes) {
        return tooLarge(
            `a message of more than ${String(options.maximumPayloadBytes)} bytes came, ` +
                `a frame of ${String(payloadByteCount)} bytes`,
        );
    }
    return {
        outcome: 'Success',
        head: {
            final,
            opcode,
            maskingKey: masked ? new Uint8Array(head.subarray(offset, offset + 4)) : undefined,
            payloadByteCount,
        },
    };
}

/*
 * The payload masked with the key, or unmasked, since masking twice gives back the bytes: each byte exclusive-or'd with
 * the key's byte at its index modulo four, section 5.3. The bytes given are left as they are.
 */
export function maskWebSocketPayload(payload: Uint8Array, maskingKey: Uint8Array): Uint8Array<ArrayBuffer> {
    if(maskingKey.length !== 4) {
        throw new RangeError(`a masking key is four bytes, not ${String(maskingKey.length)}`);
    }
    const masked = new Uint8Array(payload.length);
    for(let index = 0; index < payload.length; index++) {
        masked[index] = (payload[index] ?? 0) ^ (maskingKey[index & 3] ?? 0);
    }
    return masked;
}

/*
 * The bytes of one frame, its payload masked with the key when one is given, as a client must, with the length in the
 * fewest bytes that say it. A control frame that isn't final or carries more than 125 bytes is the caller's defect.
 */
export function encodeWebSocketFrame(frame: WebSocketFrameInterface, maskingKey?: Uint8Array): Uint8Array<ArrayBuffer> {
    if(isWebSocketControlOpcode(frame.opcode)) {
        if(!frame.final) {
            throw new RangeError(`a ${frame.opcode} frame must be final`);
        }
        if(frame.payload.length > controlPayloadMost) {
            throw new RangeError(
                `a ${frame.opcode} frame carries at most 125 bytes, not ${String(frame.payload.length)}`,
            );
        }
    }
    const lengthByteCount = frame.payload.length < 126 ? 0 : frame.payload.length <= 0xff_ff ? 2 : 8;
    const keyByteCount = maskingKey === undefined ? 0 : 4;
    const headByteCount = 2 + lengthByteCount + keyByteCount;
    const bytes = new Uint8Array(headByteCount + frame.payload.length);
    const view = new DataView(bytes.buffer);
    view.setUint8(0, (frame.final ? 0x80 : 0) | bitsOfOpcode[frame.opcode]);
    const maskBit = maskingKey === undefined ? 0 : 0x80;
    if(lengthByteCount === 0) {
        view.setUint8(1, maskBit | frame.payload.length);
    }
    else if(lengthByteCount === 2) {
        view.setUint8(1, maskBit | 126);
        view.setUint16(2, frame.payload.length);
    }
    else {
        view.setUint8(1, maskBit | 127);
        view.setUint32(2, Math.floor(frame.payload.length / 0x1_00_00_00_00));
        view.setUint32(6, frame.payload.length >>> 0);
    }
    if(maskingKey === undefined) {
        bytes.set(frame.payload, headByteCount);
    }
    else {
        bytes.set(maskingKey, 2 + lengthByteCount);
        bytes.set(maskWebSocketPayload(frame.payload, maskingKey), headByteCount);
    }
    return bytes;
}

/*
 * The first frame among bytes held, as a reader that has every byte so far in hand reads one: the frame and how many
 * bytes it took, or complete false while its head or payload is still to come.
 */
export function decodeWebSocketFrame(
    bytes: Uint8Array,
    options: WebSocketFrameReadingOptionsInterface,
): WebSocketFrameDecodeResultType {
    if(bytes.length < 2) {
        return { outcome: 'Success', complete: false };
    }
    const headByteCount = webSocketFrameHeadByteCount(bytes);
    if(bytes.length < headByteCount) {
        return { outcome: 'Success', complete: false };
    }
    const decoded = decodeWebSocketFrameHead(bytes.subarray(0, headByteCount), options);
    if(decoded.outcome === 'Failure') {
        return decoded;
    }
    const byteCount = headByteCount + decoded.head.payloadByteCount;
    if(bytes.length < byteCount) {
        return { outcome: 'Success', complete: false };
    }
    const payload = bytes.subarray(headByteCount, byteCount);
    return {
        outcome: 'Success',
        complete: true,
        frame: {
            final: decoded.head.final,
            opcode: decoded.head.opcode,
            payload:
                decoded.head.maskingKey === undefined
                    ? new Uint8Array(payload)
                    : maskWebSocketPayload(payload, decoded.head.maskingKey),
        },
        byteCount,
    };
}

/*
 * A close frame's payload: the code in two bytes and the reason as UTF-8, or nothing for a close without a code. A code
 * no endpoint may send, a reason without a code, and a reason longer than 123 bytes are the caller's defect.
 */
export function encodeWebSocketClosePayload(code?: number, reason = ''): Uint8Array<ArrayBuffer> {
    if(code === undefined) {
        if(reason !== '') {
            throw new RangeError('a close frame carries a reason only after a code');
        }
        return new Uint8Array(0);
    }
    if(!isWebSocketCloseCodeSendable(code)) {
        throw new RangeError(`${String(code)} is not a close code an endpoint may send`);
    }
    const reasonBytes = utf8ToBytes(reason);
    if(reasonBytes.length > closeReasonMost) {
        throw new RangeError(`a close reason is at most 123 bytes, not ${String(reasonBytes.length)}`);
    }
    const payload = new Uint8Array(2 + reasonBytes.length);
    new DataView(payload.buffer).setUint16(0, code);
    payload.set(reasonBytes, 2);
    return payload;
}

// What a close frame's payload says: nothing, or a code a peer may send and a reason that is UTF-8.
export function decodeWebSocketClosePayload(payload: Uint8Array): WebSocketCloseDecodeResultType {
    if(payload.length === 0) {
        return { outcome: 'Success', code: undefined, reason: '' };
    }
    if(payload.length === 1) {
        return protocolError('a close frame carries one byte, half a code');
    }
    const code = new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint16(0);
    if(!isWebSocketCloseCodeSendable(code)) {
        return protocolError(`a close frame carries ${String(code)}, which is not a code an endpoint may send`);
    }
    const reason = bytesToUtf8(payload.subarray(2), { invalidBytes: 'Refuse', byteOrderMark: 'Keep' });
    if(reason === undefined) {
        return protocolError('a close frame carries a reason that is not UTF-8', WebSocketCloseCodes.InvalidText);
    }
    return { outcome: 'Success', code, reason };
}

/*
 * Puts data frames together into messages, section 5.4: a Text or Binary frame begins a message, Continuation frames
 * carry it on, and the final frame completes it. Control frames come between fragments and are the reader's to answer,
 * so taking one here is the caller's defect. A message's text is checked as UTF-8 once it is whole.
 */
export class WebSocketMessageAssembler {
    // The kind of the message being put together, undefined between messages.
    private kind: 'Text' | 'Binary' | undefined;
    private readonly fragments: Uint8Array[] = [];
    private fragmentByteCount = 0;

    // How many bytes the fragments of the message held so far carry, so a reader can bound the next frame's payload.
    get heldByteCount(): number {
        return this.fragmentByteCount;
    }

    // Takes the next data frame, answering the message it completes, or undefined while more are to come.
    take(frame: WebSocketFrameInterface): WebSocketMessageAssemblyResultType {
        if(frame.opcode === 'Continuation') {
            if(this.kind === undefined) {
                return protocolError('a continuation frame came with no message to continue');
            }
        }
        else if(frame.opcode === 'Text' || frame.opcode === 'Binary') {
            if(this.kind !== undefined) {
                return protocolError(`a ${frame.opcode} frame began a message before the last one was finished`);
            }
            this.kind = frame.opcode;
        }
        else {
            throw new RangeError(`a ${frame.opcode} frame is the reader's to answer, not part of a message`);
        }
        this.fragments.push(frame.payload);
        this.fragmentByteCount += frame.payload.length;
        if(!frame.final) {
            return { outcome: 'Success', message: undefined };
        }
        const kind = this.kind;
        const bytes = concatenateBytes(this.fragments);
        this.kind = undefined;
        this.fragments.length = 0;
        this.fragmentByteCount = 0;
        if(kind === 'Binary') {
            return { outcome: 'Success', message: { kind: 'Binary', bytes } };
        }
        // A byte order mark is a character of the text like any other, so it is kept.
        const text = bytesToUtf8(bytes, { invalidBytes: 'Refuse', byteOrderMark: 'Keep' });
        if(text === undefined) {
            return protocolError('a text message is not UTF-8', WebSocketCloseCodes.InvalidText);
        }
        return { outcome: 'Success', message: { kind: 'Text', text } };
    }
}
