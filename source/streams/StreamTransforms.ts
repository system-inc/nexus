// Dependencies - Nexus
import { bytesToBase64, bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { decodeJson, encodeJson } from '@nexus/source/serialization/Json';
import { DynamicBuffer } from '@nexus/source/streams/DynamicBuffer';
import { StandardError } from '@nexus/source/system/standard-streams/StandardError';

export async function readableStreamToBase64(readableStream: ReadableStream<Uint8Array>): Promise<string> {
    // Collect the stream chunks into a buffer
    const chunks: Uint8Array[] = [];
    const reader = readableStream.getReader();

    while(true) {
        const { done, value } = await reader.read();
        if(done) break;
        chunks.push(value);
    }

    return bytesToBase64(concatenateBytes(chunks));
}

export function transformJsonToBytes<JsonType>() {
    return new TransformStream<JsonType, Uint8Array>({
        transform(chunk: JsonType, controller: TransformStreamDefaultController<Uint8Array>) {
            const json = encodeJson(chunk);
            const data = utf8ToBytes(json ?? '');
            controller.enqueue(utf8ToBytes(`${data.length.toString()}:`));
            controller.enqueue(data);
        },
    });
}

// Writes the bytes a stream ended with that made no whole frame to the console.
function consoleLeftOver(message: string, leftOverLength: number): void {
    StandardError.writeValues(message, leftOverLength);
}

/**
 * Splits a byte stream of `<length>:<json>` frames back into the values `transformJsonToBytes` wrote.
 *
 * The values come out `unknown`: the bytes arrived from outside, so the reader checks what each one
 * is before relying on it, rather than the transform claiming a type it never verified.
 */
export function transformBytesToJson(
    // Where the count of bytes left over at the end goes, the console unless a test passes its own writer to read it.
    writeLeftOver: (message: string, leftOverLength: number) => void = consoleLeftOver,
): TransformStream<Uint8Array, unknown> {
    const buffer = new DynamicBuffer();
    const colonCharacterCode = ':'.charCodeAt(0);

    function readNext(controller: TransformStreamDefaultController<unknown>): boolean {
        // Byte format is <length>:<data>, with length being a string
        // find the length prefix separator (colon)
        const prefixSeparatorIndex = buffer.findIndex(colonCharacterCode);
        if(prefixSeparatorIndex === -1) {
            // Wait for more data
            return false;
        }

        // Get the length string
        // only peek at the prefix, incase we need to wait for all the data to arrive
        const prefixString = bytesToUtf8(buffer.peek(prefixSeparatorIndex));
        const prefixLength = prefixString.length + 1;
        const match = /^\d+$/.exec(prefixString);
        if(!match) {
            throw new Error('invalid length prefix');
        }
        const dataLength = parseInt(prefixString, 10);

        // Check that the complete data is in the buffer
        if(buffer.length() < prefixLength + dataLength) {
            // Wait for more data
            return false;
        }

        // Get our data from the buffer
        // skip the length prefix and separator, since we already read it via peek
        buffer.skip(prefixLength);
        // Read the data
        const data = buffer.read(dataLength);
        // Push the message to the stream; a frame that is not JSON errors the stream, as a bad prefix does
        const frameParse = decodeJson(bytesToUtf8(data), 'length-prefixed JSON stream frame');
        if(frameParse.outcome === 'Invalid') {
            throw new Error(frameParse.message);
        }
        controller.enqueue(frameParse.value);

        return true;
    }

    function read(controller: TransformStreamDefaultController<unknown>) {
        // Read messages until we run out of data
        while(readNext(controller) && buffer.length() > 0) {
            /* empty */
        }
    }

    return new TransformStream<Uint8Array, unknown>({
        transform: function(chunk: Uint8Array, controller: TransformStreamDefaultController<unknown>) {
            // Write the chunk to our buffer
            buffer.write(chunk);
            // Try to read messages from the buffer
            read(controller);
        },
        flush: function() {
            if(buffer.length() > 0) {
                writeLeftOver('data left over', buffer.length());
            }
        },
    });
}
