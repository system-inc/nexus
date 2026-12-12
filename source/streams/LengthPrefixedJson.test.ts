// Dependencies - Nexus
import { arrayFromLength } from '@nexus/source/collections/Array';
import { noOperation } from '@nexus/source/coordination/Function';
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { Json } from '@nexus/source/serialization/Json';
import { readLengthPrefixedJson, writeLengthPrefixedJson } from '@nexus/source/streams/LengthPrefixedJson';
import { Test } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';

Test.group('LengthPrefixedJson', function() {
    Test.group('writeLengthPrefixedJson', function() {
        Test.case('transforms simple JSON object to bytes with length prefix', async function() {
            const input = { message: 'hello' };
            const transform = writeLengthPrefixedJson<typeof input>();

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

            const result = chunks.map((chunk) => bytesToUtf8(chunk)).join('');
            const expectedJson = Json.encode(input);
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
            const transform = writeLengthPrefixedJson<(typeof inputs)[0]>();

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

            const result = chunks.map((chunk) => bytesToUtf8(chunk)).join('');

            let expected = '';
            inputs.forEach(function(input) {
                const json = Json.encode(input);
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
            const transform = writeLengthPrefixedJson<typeof input>();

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

            const result = chunks.map((chunk) => bytesToUtf8(chunk)).join('');
            const expectedJson = Json.encode(input);
            const expected = `${expectedJson.length}:${expectedJson}`;

            Assert.equal(result, expected);
        });

        Test.case('handles empty objects and arrays', async function() {
            const inputs = [{}, [], { empty: {} }, { emptyArray: [] }];
            const transform = writeLengthPrefixedJson<Record<string, unknown> | unknown[]>();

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

            const result = chunks.map((chunk) => bytesToUtf8(chunk)).join('');

            let expected = '';
            inputs.forEach(function(input) {
                const json = Json.encode(input);
                expected += `${json.length}:${json}`;
            });

            Assert.equal(result, expected);
        });

        Test.case('counts the bytes of the UTF-8 JSON, not its characters', async function() {
            const readable = new ReadableStream<string>({
                start(controller) {
                    controller.enqueue('naïve ✓');
                    controller.close();
                },
            });

            const reader = readable.pipeThrough(writeLengthPrefixedJson<string>()).getReader();
            const chunks: Uint8Array[] = [];
            while(true) {
                const { done, value } = await reader.read();
                if(done) break;
                chunks.push(value);
            }

            // Nine characters with their quotes, twelve bytes, since ï takes two and ✓ three.
            Assert.equal(chunks.map((chunk) => bytesToUtf8(chunk)).join(''), '12:"naïve ✓"');
        });

        Test.table(
            'errors the stream for a value with no JSON representation, writing no frame',
            [
                { name: 'undefined', value: undefined },
                { name: 'a function', value: noOperation },
            ],
            async function(testContext, row) {
                const readable = new ReadableStream<unknown>({
                    start(controller) {
                        controller.enqueue(row.value);
                        controller.close();
                    },
                });

                const reader = readable.pipeThrough(writeLengthPrefixedJson<unknown>()).getReader();

                await Assert.rejects(reader.read(), {
                    name: 'TypeError',
                    message: 'the value has no JSON representation',
                });
            },
        );
    });

    Test.group('readLengthPrefixedJson', function() {
        Test.case('transforms bytes back to JSON object', async function() {
            const originalData = { message: 'hello world' };
            const jsonString = Json.encode(originalData);
            const lengthPrefix = `${jsonString.length}:`;
            const fullData = lengthPrefix + jsonString;

            const bytes = utf8ToBytes(fullData);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = readLengthPrefixedJson();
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
                const json = Json.encode(object);
                fullData += `${json.length}:${json}`;
            });

            const bytes = utf8ToBytes(fullData);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = readLengthPrefixedJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            const results = [];
            while(true) {
                const { done, value } = await reader.read();
                if(done) break;
                results.push(value);
            }

            Assert.equal<readonly unknown[]>(results, objects);
        });

        Test.case('handles fragmented data across multiple chunks', async function() {
            const originalData = { message: 'hello world', id: 123 };
            const jsonString = Json.encode(originalData);
            const lengthPrefix = `${jsonString.length}:`;
            const fullData = lengthPrefix + jsonString;

            const bytes = utf8ToBytes(fullData);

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

            const transform = readLengthPrefixedJson();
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
            const jsonString = Json.encode(originalData);
            const lengthPrefix = `${jsonString.length}:`;
            const fullData = lengthPrefix + jsonString;

            const bytes = utf8ToBytes(fullData);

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

            const transform = readLengthPrefixedJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            const { done, value } = await reader.read();
            Assert.equal(done, false);
            Assert.equal(value, originalData);
        });

        Test.case('throws error for invalid length prefix', async function() {
            const invalidData = 'invalid:{"test":"data"}';
            const bytes = utf8ToBytes(invalidData);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = readLengthPrefixedJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            await Assert.rejects(reader.read(), { message: /invalid length prefix/u });
        });

        Test.case('handles empty length prefix gracefully', async function() {
            const data = ':{"test":"data"}';
            const bytes = utf8ToBytes(data);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = readLengthPrefixedJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            await Assert.rejects(reader.read(), { message: /invalid length prefix/u });
        });

        Test.case('handles malformed JSON in data section', async function() {
            const malformedJson = '{"test":"data"'; // Missing closing brace - 14 chars
            const lengthPrefix = `${malformedJson.length}:`;
            const fullData = lengthPrefix + malformedJson;

            const bytes = utf8ToBytes(fullData);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = readLengthPrefixedJson();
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
            const jsonToBytes = writeLengthPrefixedJson<(typeof originalData)[0]>();
            const bytesToJson = readLengthPrefixedJson();

            const transformed = readable.pipeThrough(jsonToBytes).pipeThrough(bytesToJson);

            const reader = transformed.getReader();
            const results = [];

            while(true) {
                const { done, value } = await reader.read();
                if(done) break;
                results.push(value);
            }

            Assert.equal<readonly unknown[]>(results, originalData);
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
                    created: Clock.nowAsDate().toISOString(),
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

            const jsonToBytes = writeLengthPrefixedJson<typeof originalData>();
            const bytesToJson = readLengthPrefixedJson();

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
                        created: Clock.nowAsDate().toISOString(),
                        updated: Clock.nowAsDate().toISOString(),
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

            const jsonToBytes = writeLengthPrefixedJson<typeof largeObject>();
            const bytesToJson = readLengthPrefixedJson();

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
            const bytes = utf8ToBytes(data);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = readLengthPrefixedJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            await Assert.rejects(reader.read());
        });

        Test.case('handles very large length prefix', async function() {
            const data = '999999999:{"test":"data"}';
            const bytes = utf8ToBytes(data);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = readLengthPrefixedJson();
            const transformed = readable.pipeThrough(transform);
            const reader = transformed.getReader();

            // Should wait for more data since length indicates much more data
            const { done } = await reader.read();
            Assert.equal(done, true); // Stream ends without enough data
        });

        Test.case('logs data left over in flush', async function(testContext) {
            const writeLeftOver = testContext.fake<[string, number], void>(noOperation);

            const partialData = '10:{"test":"'; // Incomplete data
            const bytes = utf8ToBytes(partialData);

            const readable = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            });

            const transform = readLengthPrefixedJson(writeLeftOver);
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
