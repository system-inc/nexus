// Dependencies - Nexus
import { bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';
import { DynamicBuffer } from '@nexus/source/encoding/DynamicBuffer';
import { parseJson } from '@nexus/source/structured-text/json/Json';

export async function readableStreamToBase64(readableStream: ReadableStream<Uint8Array>): Promise<string> {
    // Collect the stream chunks into a buffer
    const chunks: Uint8Array[] = [];
    const reader = readableStream.getReader();

    while(true) {
        const { done, value } = await reader.read();
        if(done) break;
        chunks.push(value);
    }

    // Concatenate all chunks into a single Uint8Array buffer
    const buffer = new Uint8Array(chunks.reduce((accumulated, chunk) => accumulated + chunk.length, 0));
    let offset = 0;
    for(const chunk of chunks) {
        buffer.set(chunk, offset);
        offset += chunk.length;
    }

    // Convert the buffer to a Base64 string
    const base64String = bytesToBase64(buffer);
    return base64String;
}

export function transformJsonToBytes<JsonType>() {
    const textEnoder = new TextEncoder();
    return new TransformStream<JsonType, Uint8Array>({
        transform(chunk: JsonType, controller: TransformStreamDefaultController<Uint8Array>) {
            const json = JSON.stringify(chunk);
            const data = textEnoder.encode(json);
            controller.enqueue(textEnoder.encode(data.length.toString() + ':'));
            controller.enqueue(data);
        },
    });
}

/**
 * Splits a byte stream of `<length>:<json>` frames back into the values `transformJsonToBytes` wrote.
 *
 * The values come out `unknown`: the bytes arrived from outside, so the reader checks what each one
 * is before relying on it, rather than the transform claiming a type it never verified.
 */
export function transformBytesToJson(): TransformStream<Uint8Array, unknown> {
    const buffer = new DynamicBuffer();
    const textDecoder = new TextDecoder();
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
        const prefixString = textDecoder.decode(buffer.peek(prefixSeparatorIndex));
        const prefixLength = prefixString.length + 1;
        const match = prefixString.match(/^\d+$/);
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
        const frameParse = parseJson(textDecoder.decode(data), 'length-prefixed JSON stream frame');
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
                console.error('data left over', buffer.length());
            }
        },
    });
}
