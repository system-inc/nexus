// Dependencies - Nexus
import { arrayFromLength } from '@nexus/source/collections/Array';
import { noOperation } from '@nexus/source/coordination/Function';
import { bytesToBase64, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import {
    readableStreamToBase64,
    transformBytesToJson,
    transformJsonToBytes,
} from '@nexus/source/encoding/StreamTransforms';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('StreamTransforms', function() {
    Test.group('readableStreamToBase64', function() {
        Test.case('converts empty stream to empty base64 string', async function() {
            const stream = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.close();
                },
            });

            const result = await readableStreamToBase64(stream);
            Assert.equal(result, '');
        });

        Test.case('converts simple text stream to base64', async function() {
            const testData = 'Hello, World!';
            const stream = new ReadableStream<Uint8Array>({
                start(controller) {
                    const encoder = new TextEncoder();
                    controller.enqueue(encoder.encode(testData));
                    controller.close();
                },
            });

            const result = await readableStreamToBase64(stream);
            const expected = bytesToBase64(utf8ToBytes(testData));
            Assert.equal(result, expected);
        });

        Test.case('handles stream with multiple chunks', async function() {
            const chunks = ['Hello', ', ', 'World', '!'];
            const stream = new ReadableStream<Uint8Array>({
                start(controller) {
                    const encoder = new TextEncoder();
                    chunks.forEach(function(chunk) {
                        controller.enqueue(encoder.encode(chunk));
                    });
                    controller.close();
                },
            });

            const result = await readableStreamToBase64(stream);
            const expected = bytesToBase64(utf8ToBytes(chunks.join('')));
            Assert.equal(result, expected);
        });

        Test.case('handles binary data stream', async function() {
            const binaryData = new Uint8Array([0, 1, 2, 3, 255, 254, 253]);
            const stream = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(binaryData);
                    controller.close();
                },
            });

            const result = await readableStreamToBase64(stream);
            const expected = bytesToBase64(binaryData);
            Assert.equal(result, expected);
        });

        Test.case('handles large data stream', async function() {
            const largeData = new Uint8Array(10000).fill(42);
            const stream = new ReadableStream<Uint8Array>({
                start(controller) {
                    // Split into multiple chunks
                    for(let chunkStartIndex = 0; chunkStartIndex < largeData.length; chunkStartIndex += 1000) {
                        controller.enqueue(largeData.slice(chunkStartIndex, chunkStartIndex + 1000));
                    }
                    controller.close();
                },
            });

            const result = await readableStreamToBase64(stream);
            const expected = bytesToBase64(largeData);
            Assert.equal(result, expected);
        });

        Test.case('handles stream with mixed chunk sizes', async function() {
            const data1 = new Uint8Array([1, 2]);
            const data2 = new Uint8Array([3, 4, 5, 6, 7]);
            const data3 = new Uint8Array([8]);
            const data4 = new Uint8Array([9, 10, 11, 12]);

            const stream = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(data1);
                    controller.enqueue(data2);
                    controller.enqueue(data3);
                    controller.enqueue(data4);
                    controller.close();
                },
            });

            const result = await readableStreamToBase64(stream);
            const combined = new Uint8Array(12);
            combined.set(data1, 0);
            combined.set(data2, 2);
            combined.set(data3, 7);
            combined.set(data4, 8);
            const expected = bytesToBase64(combined);
            Assert.equal(result, expected);
        });
    });

    Test.group('transformJsonToBytes', function() {
        Test.case('transforms simple JSON object to bytes with length prefix', async function() {
            const input = { message: 'hello' };
            const transform = transformJsonToBytes<typeof input>();

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(input);
                    controller.close();
                },
            });

            const transformed = readable.pipeThrough(transform);
            const chunks: Uint8Array[] = [];
            const reader = transformed.getReader();

            while(true) {
                const { done, value } = await reader.read();
                if(done) break;
                chunks.push(value);
            }

            const decoder = new TextDecoder();
            const result = chunks.map((chunk) => decoder.decode(chunk)).join('');
            const expectedJson = JSON.stringify(input);
            const expectedLength = expectedJson.length;
            const expected = `${expectedLength}:${expectedJson}`;

            Assert.equal(result, expected);
        });

        Test.case('handles multiple JSON objects', async function() {
            const inputs = [
                { id: 1, name: 'Alice' },
                { id: 2, name: 'Bob' },
                { id: 3, name: 'Charlie' },
            ];
            const transform = transformJsonToBytes<(typeof inputs)[0]>();

            const readable = new ReadableStream({
                start(controller) {
                    inputs.forEach(function(input) {
                        controller.enqueue(input);
                    });
                    controller.close();
                },
            });

            const transformed = readable.pipeThrough(transform);
            const chunks: Uint8Array[] = [];
            const reader = transformed.getReader();

            while(true) {
                const { done, value } = await reader.read();
                if(done) break;
                chunks.push(value);
            }

            const decoder = new TextDecoder();
            const result = chunks.map((chunk) => decoder.decode(chunk)).join('');

            let expected = '';
            inputs.forEach(function(input) {
                const json = JSON.stringify(input);
                expected += `${json.length}:${json}`;
            });

            Assert.equal(result, expected);
        });

        Test.case('handles complex nested JSON objects', async function() {
            const input = {
                user: {
                    id: 123,
                    profile: {
                        name: 'John Doe',
                        settings: {
                            theme: 'dark',
                            notifications: true,
                        },
                    },
                },
                data: [1, 2, 3, { nested: 'value' }],
            };
            const transform = transformJsonToBytes<typeof input>();

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(input);
                    controller.close();
                },
            });

            const transformed = readable.pipeThrough(transform);
            const chunks: Uint8Array[] = [];
            const reader = transformed.getReader();

            while(true) {
                const { done, value } = await reader.read();
                if(done) break;
                chunks.push(value);
            }

            const decoder = new TextDecoder();
            const result = chunks.map((chunk) => decoder.decode(chunk)).join('');
            const expectedJson = JSON.stringify(input);
            const expected = `${expectedJson.length}:${expectedJson}`;

            Assert.equal(result, expected);
        });

        Test.case('handles empty objects and arrays', async function() {
            const inputs = [{}, [], { empty: {} }, { emptyArray: [] }];
            const transform = transformJsonToBytes<Record<string, unknown> | unknown[]>();

            const readable = new ReadableStream({
                start(controller) {
                    inputs.forEach(function(input) {
                        controller.enqueue(input);
                    });
                    controller.close();
                },
            });

            const transformed = readable.pipeThrough(transform);
            const chunks: Uint8Array[] = [];
            const reader = transformed.getReader();

            while(true) {
                const { done, value } = await reader.read();
                if(done) break;
                chunks.push(value);
            }

            const decoder = new TextDecoder();
            const result = chunks.map((chunk) => decoder.decode(chunk)).join('');

            let expected = '';
            inputs.forEach(function(input) {
                const json = JSON.stringify(input);
                expected += `${json.length}:${json}`;
            });

            Assert.equal(result, expected);
        });
    });

    Test.group('transformBytesToJson', function() {
        Test.case('transforms bytes back to JSON object', async function() {
            const originalData = { message: 'hello world' };
            const jsonString = JSON.stringify(originalData);
            const lengthPrefix = `${jsonString.length}:`;
            const fullData = lengthPrefix + jsonString;

            const encoder = new TextEncoder();
            const bytes = encoder.encode(fullData);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = transformBytesToJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            const { done, value } = await reader.read();
            Assert.equal(done, false);
            Assert.equal(value, originalData);

            const { done: done2 } = await reader.read();
            Assert.equal(done2, true);
        });

        Test.case('handles multiple JSON objects in sequence', async function() {
            const objects = [
                { id: 1, name: 'Alice' },
                { id: 2, name: 'Bob' },
                { id: 3, name: 'Charlie' },
            ];

            let fullData = '';
            objects.forEach(function(object) {
                const json = JSON.stringify(object);
                fullData += `${json.length}:${json}`;
            });

            const encoder = new TextEncoder();
            const bytes = encoder.encode(fullData);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = transformBytesToJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            const results = [];
            while(true) {
                const { done, value } = await reader.read();
                if(done) break;
                results.push(value);
            }

            Assert.equal(results, objects);
        });

        Test.case('handles fragmented data across multiple chunks', async function() {
            const originalData = { message: 'hello world', id: 123 };
            const jsonString = JSON.stringify(originalData);
            const lengthPrefix = `${jsonString.length}:`;
            const fullData = lengthPrefix + jsonString;

            const encoder = new TextEncoder();
            const bytes = encoder.encode(fullData);

            // Split the data into small chunks to test fragmentation
            const chunks: Uint8Array[] = [];
            for(let chunkStartIndex = 0; chunkStartIndex < bytes.length; chunkStartIndex += 3) {
                chunks.push(bytes.slice(chunkStartIndex, chunkStartIndex + 3));
            }

            const readable = new ReadableStream({
                start(controller) {
                    chunks.forEach(function(chunk) {
                        controller.enqueue(chunk);
                    });
                    controller.close();
                },
            });

            const transform = transformBytesToJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            const { done, value } = await reader.read();
            Assert.equal(done, false);
            Assert.equal(value, originalData);

            const { done: done2 } = await reader.read();
            Assert.equal(done2, true);
        });

        Test.case('handles partial length prefix in separate chunks', async function() {
            const originalData = { test: 'data' };
            const jsonString = JSON.stringify(originalData);
            const lengthPrefix = `${jsonString.length}:`;
            const fullData = lengthPrefix + jsonString;

            const encoder = new TextEncoder();
            const bytes = encoder.encode(fullData);

            // Split specifically to test partial length prefix
            const chunk1 = bytes.slice(0, 2); // Partial length
            const chunk2 = bytes.slice(2); // Rest of length + data

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(chunk1);
                    controller.enqueue(chunk2);
                    controller.close();
                },
            });

            const transform = transformBytesToJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            const { done, value } = await reader.read();
            Assert.equal(done, false);
            Assert.equal(value, originalData);
        });

        Test.case('throws error for invalid length prefix', async function() {
            const invalidData = 'invalid:{"test":"data"}';
            const encoder = new TextEncoder();
            const bytes = encoder.encode(invalidData);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = transformBytesToJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            await Assert.rejects(reader.read(), { message: /invalid length prefix/u });
        });

        Test.case('handles empty length prefix gracefully', async function() {
            const data = ':{"test":"data"}';
            const encoder = new TextEncoder();
            const bytes = encoder.encode(data);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = transformBytesToJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            await Assert.rejects(reader.read(), { message: /invalid length prefix/u });
        });

        Test.case('handles malformed JSON in data section', async function() {
            const malformedJson = '{"test":"data"'; // Missing closing brace - 14 chars
            const lengthPrefix = `${malformedJson.length}:`;
            const fullData = lengthPrefix + malformedJson;

            const encoder = new TextEncoder();
            const bytes = encoder.encode(fullData);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = transformBytesToJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            await Assert.rejects(reader.read());
        });
    });

    Test.group('round-trip transformations', function() {
        Test.case('preserves data through JSON -> bytes -> JSON transformation', async function() {
            const originalData = [
                { id: 1, name: 'Alice', active: true },
                { id: 2, name: 'Bob', active: false },
                { id: 3, name: 'Charlie', active: true },
            ];

            // Create readable stream with original data
            const readable = new ReadableStream({
                start(controller) {
                    originalData.forEach(function(data) {
                        controller.enqueue(data);
                    });
                    controller.close();
                },
            });

            // Transform through JSON -> bytes -> JSON
            const jsonToBytes = transformJsonToBytes<(typeof originalData)[0]>();
            const bytesToJson = transformBytesToJson();

            const transformed = readable.pipeThrough(jsonToBytes).pipeThrough(bytesToJson);

            const reader = transformed.getReader();
            const results = [];

            while(true) {
                const { done, value } = await reader.read();
                if(done) break;
                results.push(value);
            }

            Assert.equal(results, originalData);
        });

        Test.case('handles complex nested objects in round-trip', async function() {
            const originalData = {
                user: {
                    id: 123,
                    profile: {
                        name: 'John Doe',
                        settings: {
                            theme: 'dark',
                            notifications: true,
                            preferences: {
                                language: 'en',
                                timezone: 'UTC',
                            },
                        },
                    },
                },
                metadata: {
                    created: new Date().toISOString(),
                    tags: ['important', 'user-data'],
                },
                data: [1, 2, 3, { nested: 'value', array: [4, 5, 6] }],
            };

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(originalData);
                    controller.close();
                },
            });

            const jsonToBytes = transformJsonToBytes<typeof originalData>();
            const bytesToJson = transformBytesToJson();

            const transformed = readable.pipeThrough(jsonToBytes).pipeThrough(bytesToJson);

            const reader = transformed.getReader();
            const { done, value } = await reader.read();

            Assert.equal(done, false);
            Assert.equal(value, originalData);
        });

        Test.case('handles large objects in round-trip transformation', async function() {
            const largeObject = {
                data: arrayFromLength(1000, (itemIndex) => ({
                    id: itemIndex,
                    name: `Item ${itemIndex}`,
                    description: `This is item number ${itemIndex} with some additional text to make it larger`,
                    tags: [`tag${itemIndex}`, `category${itemIndex % 10}`, 'common'],
                    metadata: {
                        created: new Date().toISOString(),
                        updated: new Date().toISOString(),
                        version: itemIndex % 5,
                    },
                })),
            };

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(largeObject);
                    controller.close();
                },
            });

            const jsonToBytes = transformJsonToBytes<typeof largeObject>();
            const bytesToJson = transformBytesToJson();

            const transformed = readable.pipeThrough(jsonToBytes).pipeThrough(bytesToJson);

            const reader = transformed.getReader();
            const { done, value } = await reader.read();

            Assert.equal(done, false);
            Assert.equal(value, largeObject);
        });
    });

    Test.group('edge cases and error scenarios', function() {
        Test.case('handles zero-length JSON data', async function() {
            const data = '0:';
            const encoder = new TextEncoder();
            const bytes = encoder.encode(data);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = transformBytesToJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            await Assert.rejects(reader.read());
        });

        Test.case('handles very large length prefix', async function() {
            const data = '999999999:{"test":"data"}';
            const encoder = new TextEncoder();
            const bytes = encoder.encode(data);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = transformBytesToJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            // Should wait for more data since length indicates much more data
            const { done } = await reader.read();
            Assert.equal(done, true); // Stream ends without enough data
        });

        Test.case('logs data left over in flush', async function(testContext) {
            const writeLeftOver = testContext.fake<[string, number], void>(noOperation);

            const partialData = '10:{"test":"'; // Incomplete data
            const encoder = new TextEncoder();
            const bytes = encoder.encode(partialData);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = transformBytesToJson(writeLeftOver);
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            // Read until done to trigger flush
            while(true) {
                const { done } = await reader.read();
                if(done) break;
            }

            // All 12 bytes are left: the 3 of the prefix stay until the 10 it promised arrive, and only 9 did.
            Assert.equal(writeLeftOver.calls, [['data left over', 12]]);
        });
    });
});
