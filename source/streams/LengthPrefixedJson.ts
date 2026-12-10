/*
 * The `<length>:<json>` framing of JSON values on a byte stream: each frame is a byte count written in decimal, a
 * colon, then exactly that many bytes of UTF-8 JSON. writeLengthPrefixedJson writes the frames and
 * readLengthPrefixedJson reads them back.
 */

// Dependencies - Nexus
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Log } from '@nexus/source/log/Log';
import { decodeJson, encodeJson } from '@nexus/source/serialization/Json';
import { ByteQueue } from '@nexus/source/streams/ByteQueue';

/**
 * Writes each value as one `<length>:<json>` frame, the count first and then the JSON, as two pieces. A value with no
 * JSON representation, as undefined or a function, errors the stream, since no frame could carry it.
 */
export function writeLengthPrefixedJson<ValueType>(): TransformStream<ValueType, Uint8Array> {
    return new TransformStream<ValueType, Uint8Array>({
        transform(value: ValueType, controller: TransformStreamDefaultController<Uint8Array>) {
            // Typed wider than encodeJson's string, since it answers undefined for a value with no JSON representation.
            const json: string | undefined = encodeJson(value);
            if(json === undefined) {
                throw new TypeError('the value has no JSON representation');
            }
            const data = utf8ToBytes(json);
            controller.enqueue(utf8ToBytes(`${data.length.toString()}:`));
            controller.enqueue(data);
        },
    });
}

// Writes the count of bytes a stream ended with that made no whole frame to the log.
function logLeftOver(message: string, leftOverLength: number): void {
    Log.error(message, leftOverLength);
}

/**
 * Splits a byte stream of `<length>:<json>` frames back into the values writeLengthPrefixedJson wrote.
 *
 * The values come out `unknown`: the bytes arrived from outside, so the reader checks what each one
 * is before relying on it, rather than the transform claiming a type it never verified.
 */
export function readLengthPrefixedJson(
    // Where the count of bytes left over at the end goes, the log unless a test passes its own writer to read it.
    writeLeftOver: (message: string, leftOverLength: number) => void = logLeftOver,
): TransformStream<Uint8Array, unknown> {
    const queue = new ByteQueue();
    const colonCharacterCode = ':'.charCodeAt(0);

    // Reads one frame off the front of the queue and hands on its value, answering false while no whole frame is
    // queued.
    function readFrame(controller: TransformStreamDefaultController<unknown>): boolean {
        const prefixSeparatorIndex = queue.indexOf(colonCharacterCode);
        if(prefixSeparatorIndex === -1) {
            return false;
        }

        // The count is only peeked, so a frame whose data has yet to arrive is read whole once it has.
        const prefixString = bytesToUtf8(queue.peek(prefixSeparatorIndex));
        const prefixLength = prefixString.length + 1;
        const match = /^\d+$/.exec(prefixString);
        if(!match) {
            throw new Error('invalid length prefix');
        }
        const dataLength = parseInt(prefixString, 10);

        if(queue.length < prefixLength + dataLength) {
            return false;
        }

        queue.skip(prefixLength);
        const data = queue.read(dataLength);
        // A frame that is not JSON errors the stream, as a bad prefix does.
        const frameParse = decodeJson(bytesToUtf8(data), 'length-prefixed JSON stream frame');
        if(frameParse.outcome === 'Invalid') {
            throw new Error(frameParse.message);
        }
        controller.enqueue(frameParse.value);

        return true;
    }

    // Reads frames until the queue is empty or holds no whole frame.
    function readFrames(controller: TransformStreamDefaultController<unknown>): void {
        while(queue.length > 0) {
            if(!readFrame(controller)) {
                return;
            }
        }
    }

    return new TransformStream<Uint8Array, unknown>({
        transform: function(chunk: Uint8Array, controller: TransformStreamDefaultController<unknown>) {
            queue.write(chunk);
            readFrames(controller);
        },
        flush: function() {
            if(queue.length > 0) {
                writeLeftOver('data left over', queue.length);
            }
        },
    });
}
