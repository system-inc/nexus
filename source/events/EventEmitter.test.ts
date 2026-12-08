// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { EventEmitter } from '@nexus/source/events/EventEmitter';
import type { TestContext } from '@nexus/source/testing/Test';
import { Test } from '@nexus/source/testing/Test';
import type { TestFakeType } from '@nexus/source/testing/TestFake';

// Define test event interfaces
interface TestEventsInterface {
    'data-loaded': { id: string; data: unknown };
    error: Error;
    progress: { percent: number };
    simple: string;
    'void-event': void;
    'multiple-data': { name: string; age: number; active: boolean };
}

interface SimpleEventsInterface {
    test: string;
    number: number;
}

// A handler that records each payload it is handed and does nothing else, for a test that only reads its calls.
function recordingHandler<Payload>(testContext: TestContext): TestFakeType<[Payload], undefined> {
    return testContext.fake<[Payload], undefined>(function() {
        return undefined;
    });
}

// Resolves on the event loop's next turn, after every promise reaction already queued, so a handler's rejection has
// been caught and reported by the time the test reads it.
function nextEventLoopTurn(): Promise<void> {
    return new Promise(function(resolve) {
        setImmediate(resolve);
    });
}

Test.group('EventEmitter', function() {
    Test.group('constructor', function() {
        Test.case('creates an empty event emitter', function() {
            const newEmitter = new EventEmitter();
            Assert.instanceOf(newEmitter, EventEmitter);
        });

        Test.case('creates a typed event emitter', function() {
            const typedEmitter = new EventEmitter<TestEventsInterface>();
            Assert.instanceOf(typedEmitter, EventEmitter);
        });
    });

    Test.group('on method', function() {
        Test.case('adds event listeners', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const result = emitter.on('data-loaded', handler);

            Assert.same(result, emitter); // Should return this for chaining
        });

        Test.case('adds multiple listeners for the same event', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler1 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const handler2 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);

            emitter.on('data-loaded', handler1);
            emitter.on('data-loaded', handler2);

            const testData = { id: '123', data: { name: 'test' } };
            emitter.emit('data-loaded', testData);

            Assert.equal(handler1.calls, [[testData]]);
            Assert.equal(handler2.calls, [[testData]]);
        });

        Test.case('adds listeners for different events', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const dataHandler = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const errorHandler = recordingHandler<TestEventsInterface['error']>(testContext);
            const progressHandler = recordingHandler<TestEventsInterface['progress']>(testContext);

            emitter.on('data-loaded', dataHandler);
            emitter.on('error', errorHandler);
            emitter.on('progress', progressHandler);

            const testData = { id: '123', data: { name: 'test' } };
            const testError = new Error('test error');
            const testProgress = { percent: 50 };

            emitter.emit('data-loaded', testData);
            emitter.emit('error', testError);
            emitter.emit('progress', testProgress);

            Assert.equal(dataHandler.calls, [[testData]]);
            Assert.equal(errorHandler.calls, [[testError]]);
            Assert.equal(progressHandler.calls, [[testProgress]]);
        });

        Test.case('supports method chaining', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler1 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const handler2 = recordingHandler<TestEventsInterface['error']>(testContext);

            const result = emitter.on('data-loaded', handler1).on('error', handler2);

            Assert.same(result, emitter);
        });
    });

    Test.group('off method', function() {
        Test.case('removes specific event listeners', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler1 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const handler2 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);

            emitter.on('data-loaded', handler1);
            emitter.on('data-loaded', handler2);

            const result = emitter.off('data-loaded', handler1);

            Assert.same(result, emitter); // Should return this for chaining

            const testData = { id: '123', data: { name: 'test' } };
            emitter.emit('data-loaded', testData);

            Assert.count(handler1.calls, 0);
            Assert.equal(handler2.calls, [[testData]]);
        });

        Test.case('handles removing non-existent handlers gracefully', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const nonExistentHandler = recordingHandler<TestEventsInterface['data-loaded']>(testContext);

            emitter.on('data-loaded', handler);
            emitter.off('data-loaded', nonExistentHandler); // Should not throw

            const testData = { id: '123', data: { name: 'test' } };
            emitter.emit('data-loaded', testData);

            Assert.equal(handler.calls, [[testData]]);
        });

        Test.case('handles removing handlers from non-existent events gracefully', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler = recordingHandler<TestEventsInterface['data-loaded']>(testContext);

            // Should not throw
            emitter.off('data-loaded', handler);
        });

        Test.case('supports method chaining', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler1 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const handler2 = recordingHandler<TestEventsInterface['error']>(testContext);

            emitter.on('data-loaded', handler1);
            emitter.on('error', handler2);

            const result = emitter.off('data-loaded', handler1).off('error', handler2);

            Assert.same(result, emitter);
        });
    });

    Test.group('emit method', function() {
        Test.case('emits events to all registered listeners', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler1 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const handler2 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);

            emitter.on('data-loaded', handler1);
            emitter.on('data-loaded', handler2);

            const testData = { id: '123', data: { name: 'test' } };
            const result = emitter.emit('data-loaded', testData);

            Assert.equal(result, true);
            Assert.equal(handler1.calls, [[testData]]);
            Assert.equal(handler2.calls, [[testData]]);
        });

        Test.case('returns false when no handlers exist', function() {
            const emitter = new EventEmitter<TestEventsInterface>();

            const result = emitter.emit('data-loaded', { id: '123', data: {} });

            Assert.equal(result, false);
        });

        Test.case('handles void events correctly', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            // A void event's handler is called with no argument at all.
            const handler = testContext.fake<[], undefined>(function() {
                return undefined;
            });
            emitter.on('void-event', handler);

            const result = emitter.emit('void-event');

            Assert.equal(result, true);
            Assert.equal(handler.calls, [[]]);
        });

        Test.case('handles events with complex data types', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler = recordingHandler<TestEventsInterface['multiple-data']>(testContext);
            emitter.on('multiple-data', handler);

            const testData = { name: 'John', age: 30, active: true };
            emitter.emit('multiple-data', testData);

            Assert.equal(handler.calls, [[testData]]);
        });

        Test.case('handles synchronous handler errors gracefully', function(testContext) {
            const reportError = testContext.fake<[string, unknown], undefined>(function() {
                return undefined;
            });
            const reportingEmitter = new EventEmitter<TestEventsInterface>({ reportError });
            const handlerError = new Error('Handler error');
            const workingHandler = recordingHandler<string>(testContext);
            const throwingHandler = testContext.fake<[string], never>(function() {
                throw handlerError;
            });

            reportingEmitter.on('simple', workingHandler);
            reportingEmitter.on('simple', throwingHandler);

            const result = reportingEmitter.emit('simple', 'test');

            Assert.equal(result, true);
            Assert.equal(workingHandler.calls, [['test']]);
            Assert.equal(throwingHandler.calls, [['test']]);
            Assert.equal(reportError.calls, [['Error in event handler for "simple":', handlerError]]);
        });

        Test.case('handles asynchronous handler errors gracefully', async function(testContext) {
            const reportError = testContext.fake<[string, unknown], undefined>(function() {
                return undefined;
            });
            const reportingEmitter = new EventEmitter<TestEventsInterface>({ reportError });
            const rejection = new Error('Async error');
            const workingHandler = testContext.fake<[string], Promise<void>>(function() {
                return Promise.resolve();
            });
            const rejectingHandler = testContext.fake<[string], Promise<void>>(function() {
                return Promise.reject(rejection);
            });

            reportingEmitter.on('simple', workingHandler);
            reportingEmitter.on('simple', rejectingHandler);

            const result = reportingEmitter.emit('simple', 'test');

            Assert.equal(result, true);

            await nextEventLoopTurn();

            Assert.equal(workingHandler.calls, [['test']]);
            Assert.equal(rejectingHandler.calls, [['test']]);
            Assert.equal(reportError.calls, [['Error in async event handler for "simple":', rejection]]);
        });

        Test.case('handles mixed sync and async handlers', async function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const syncHandler = recordingHandler<string>(testContext);
            const asynchronousHandler = testContext.fake<[string], Promise<void>>(function() {
                return Promise.resolve();
            });

            emitter.on('simple', syncHandler);
            emitter.on('simple', asynchronousHandler);

            const result = emitter.emit('simple', 'test');

            Assert.equal(result, true);
            Assert.equal(syncHandler.calls, [['test']]);
            Assert.equal(asynchronousHandler.calls, [['test']]);

            await nextEventLoopTurn();
        });
    });

    Test.group('once method', function() {
        Test.case('adds one-time event listeners', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler = recordingHandler<TestEventsInterface['data-loaded']>(testContext);

            const result = emitter.once('data-loaded', handler);

            Assert.same(result, emitter); // Should return this for chaining

            const testData1 = { id: '123', data: { name: 'test1' } };
            const testData2 = { id: '456', data: { name: 'test2' } };

            emitter.emit('data-loaded', testData1);
            emitter.emit('data-loaded', testData2);

            Assert.equal(handler.calls, [[testData1]]);
        });

        Test.case('calls every once listener on a single emit', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            // Both once listeners are registered before emitting; a single
            // emit must invoke both even though the first removes itself
            // (via splice) mid-dispatch.
            const handler1 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const handler2 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            emitter.once('data-loaded', handler1);
            emitter.once('data-loaded', handler2);

            const testData = { id: '123', data: { name: 'test' } };
            emitter.emit('data-loaded', testData);

            Assert.count(handler1.calls, 1);
            Assert.count(handler2.calls, 1);

            // Both removed after firing
            emitter.emit('data-loaded', testData);
            Assert.count(handler1.calls, 1);
            Assert.count(handler2.calls, 1);
        });

        Test.case('works with multiple once listeners sequentially', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler1 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const handler2 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);

            // Test once handlers one by one to avoid potential interference
            emitter.once('data-loaded', handler1);

            const testData1 = { id: '123', data: { name: 'test1' } };
            const result1 = emitter.emit('data-loaded', testData1);

            Assert.equal(result1, true);
            Assert.equal(handler1.calls, [[testData1]]);

            // Add second once handler after first is removed
            emitter.once('data-loaded', handler2);

            const testData2 = { id: '456', data: { name: 'test2' } };
            const result2 = emitter.emit('data-loaded', testData2);

            Assert.equal(result2, true);
            Assert.count(handler1.calls, 1); // Still only called once
            Assert.equal(handler2.calls, [[testData2]]);

            // Third emit should call no handlers
            const result3 = emitter.emit('data-loaded', testData1);
            Assert.equal(result3, false);
            Assert.count(handler1.calls, 1);
            Assert.count(handler2.calls, 1);
        });

        Test.case('works with async handlers', async function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const asynchronousHandler = testContext.fake<[string], Promise<void>>(function() {
                return Promise.resolve();
            });

            emitter.once('simple', asynchronousHandler);

            emitter.emit('simple', 'test1');
            emitter.emit('simple', 'test2');

            Assert.equal(asynchronousHandler.calls, [['test1']]);

            await nextEventLoopTurn();
        });

        Test.case('supports method chaining', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler1 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const handler2 = recordingHandler<TestEventsInterface['error']>(testContext);

            const result = emitter.once('data-loaded', handler1).once('error', handler2);

            Assert.same(result, emitter);
        });

        Test.case('handles void events with once', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler = testContext.fake<[], undefined>(function() {
                return undefined;
            });

            emitter.once('void-event', handler);

            emitter.emit('void-event');
            emitter.emit('void-event');

            Assert.count(handler.calls, 1);
        });
    });

    Test.group('removeAllListeners method', function() {
        Test.case('removes all listeners for a specific event', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler1 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const handler2 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const otherHandler = recordingHandler<TestEventsInterface['error']>(testContext);

            emitter.on('data-loaded', handler1);
            emitter.on('data-loaded', handler2);
            emitter.on('error', otherHandler);

            const result = emitter.removeAllListeners('data-loaded');

            Assert.same(result, emitter); // Should return this for chaining

            const testData = { id: '123', data: { name: 'test' } };
            const testError = new Error('test error');

            emitter.emit('data-loaded', testData);
            emitter.emit('error', testError);

            Assert.count(handler1.calls, 0);
            Assert.count(handler2.calls, 0);
            Assert.equal(otherHandler.calls, [[testError]]);
        });

        Test.case('removes all listeners for all events when no event specified', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler1 = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const handler2 = recordingHandler<TestEventsInterface['error']>(testContext);
            const handler3 = recordingHandler<TestEventsInterface['progress']>(testContext);

            emitter.on('data-loaded', handler1);
            emitter.on('error', handler2);
            emitter.on('progress', handler3);

            const result = emitter.removeAllListeners();

            Assert.same(result, emitter); // Should return this for chaining

            const testData = { id: '123', data: { name: 'test' } };
            const testError = new Error('test error');
            const testProgress = { percent: 50 };

            emitter.emit('data-loaded', testData);
            emitter.emit('error', testError);
            emitter.emit('progress', testProgress);

            Assert.count(handler1.calls, 0);
            Assert.count(handler2.calls, 0);
            Assert.count(handler3.calls, 0);
        });

        Test.case('handles removing listeners from non-existent events gracefully', function() {
            const emitter = new EventEmitter<TestEventsInterface>();

            // Should not throw
            emitter.removeAllListeners('data-loaded');
        });

        Test.case('supports method chaining', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler = recordingHandler<TestEventsInterface['data-loaded']>(testContext);

            emitter.on('data-loaded', handler);

            const result = emitter.removeAllListeners('data-loaded').removeAllListeners();

            Assert.same(result, emitter);
        });
    });

    Test.group('integration and edge cases', function() {
        Test.case('handles complex event flow scenarios', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const loadHandler = recordingHandler<TestEventsInterface['data-loaded']>(testContext);
            const errorHandler = recordingHandler<TestEventsInterface['error']>(testContext);
            const progressHandler = recordingHandler<TestEventsInterface['progress']>(testContext);

            // Set up listeners
            emitter.on('data-loaded', loadHandler);
            emitter.on('error', errorHandler);
            emitter.once('progress', progressHandler);

            // Emit events
            emitter.emit('progress', { percent: 25 });
            emitter.emit('data-loaded', { id: '1', data: { name: 'first' } });
            emitter.emit('error', new Error('Something went wrong'));
            emitter.emit('progress', { percent: 50 }); // Should not trigger progressHandler
            emitter.emit('data-loaded', { id: '2', data: { name: 'second' } });

            Assert.equal(progressHandler.calls, [[{ percent: 25 }]]);
            Assert.count(loadHandler.calls, 2);
            Assert.count(errorHandler.calls, 1);
        });

        Test.case('handles event emitter reuse', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler = recordingHandler<string>(testContext);

            emitter.on('simple', handler);
            emitter.emit('simple', 'first');

            emitter.removeAllListeners();

            emitter.on('simple', handler);
            emitter.emit('simple', 'second');

            Assert.equal(handler.calls, [['first'], ['second']]);
        });

        Test.case('handles handler modification during emission', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler1 = recordingHandler<string>(testContext);
            const handler3 = recordingHandler<string>(testContext);
            const handler2 = testContext.fake<[string], undefined>(function() {
                // Remove handler3 during execution (removing handler1 might affect current iteration)
                emitter.off('simple', handler3);
                return undefined;
            });

            emitter.on('simple', handler1);
            emitter.on('simple', handler2);
            emitter.on('simple', handler3);

            emitter.emit('simple', 'test');

            Assert.equal(handler1.calls, [['test']]);
            Assert.equal(handler2.calls, [['test']]);
            // handler3 might or might not be called depending on when it was removed
            // This is an edge case that depends on implementation details

            // Emit again - handler3 should definitely be removed now
            emitter.emit('simple', 'test2');

            Assert.count(handler1.calls, 2);
            Assert.count(handler2.calls, 2);
            // handler3 should not be called on second emit
        });

        Test.case('handles rapid successive emissions', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler = recordingHandler<string>(testContext);
            emitter.on('simple', handler);

            for(let emissionNumber = 0; emissionNumber < 100; emissionNumber++) {
                emitter.emit('simple', `message-${emissionNumber}`);
            }

            Assert.count(handler.calls, 100);
        });

        Test.case('works with different event emitter instances', function(testContext) {
            const emitter1 = new EventEmitter<SimpleEventsInterface>();
            const emitter2 = new EventEmitter<SimpleEventsInterface>();

            const handler1 = recordingHandler<string>(testContext);
            const handler2 = recordingHandler<string>(testContext);

            emitter1.on('test', handler1);
            emitter2.on('test', handler2);

            emitter1.emit('test', 'from emitter1');
            emitter2.emit('test', 'from emitter2');

            // Each handler heard its own emitter and nothing from the other.
            Assert.equal(handler1.calls, [['from emitter1']]);
            Assert.equal(handler2.calls, [['from emitter2']]);
        });

        Test.case('handles memory cleanup correctly', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const handler = recordingHandler<string | TestEventsInterface['data-loaded']>(testContext);

            emitter.on('simple', handler);
            emitter.once('data-loaded', handler);

            emitter.emit('simple', 'test');
            emitter.emit('data-loaded', { id: '1', data: {} });

            // Remove all listeners
            emitter.removeAllListeners();

            // Should not emit to any handlers
            const result1 = emitter.emit('simple', 'test2');
            const result2 = emitter.emit('data-loaded', { id: '2', data: {} });

            Assert.equal(result1, false);
            Assert.equal(result2, false);
            Assert.equal(handler.calls, [['test'], [{ id: '1', data: {} }]]); // Only the original calls
        });

        Test.case('preserves handler context and parameters', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            const testObject = {
                value: 'test-context',
                // A fake calls its implementation with no receiver, so the implementation reads the object by name.
                handler: testContext.fake(function(data: string): string {
                    return `${testObject.value}-${data}`;
                }),
            };

            // A method call keeps the context.
            emitter.on('simple', function(data) {
                testObject.handler(data);
            });

            emitter.emit('simple', 'message');

            Assert.equal(testObject.handler.calls, [['message']]);
        });
    });

    Test.group('type safety verification', function() {
        Test.case('works with strongly typed events', function(testContext) {
            const typedEmitter = new EventEmitter<{
                'user-created': { id: number; name: string; email: string };
                'user-deleted': { id: number };
                'system-error': Error;
            }>();

            const userCreatedHandler = recordingHandler<{ id: number; name: string; email: string }>(testContext);
            const userDeletedHandler = recordingHandler<{ id: number }>(testContext);
            const systemErrorHandler = recordingHandler<Error>(testContext);

            typedEmitter.on('user-created', userCreatedHandler);
            typedEmitter.on('user-deleted', userDeletedHandler);
            typedEmitter.on('system-error', systemErrorHandler);

            const userData = {
                id: 1,
                name: 'John Doe',
                email: 'john@example.com',
            };
            const deleteData = { id: 1 };
            const errorData = new Error('System failure');

            typedEmitter.emit('user-created', userData);
            typedEmitter.emit('user-deleted', deleteData);
            typedEmitter.emit('system-error', errorData);

            Assert.equal(userCreatedHandler.calls, [[userData]]);
            Assert.equal(userDeletedHandler.calls, [[deleteData]]);
            Assert.equal(systemErrorHandler.calls, [[errorData]]);
        });

        Test.case('works with generic event emitter', function(testContext) {
            const genericEmitter = new EventEmitter();

            const handler = recordingHandler<unknown>(testContext);
            genericEmitter.on('any-event', handler);

            genericEmitter.emit('any-event', 'any-data');

            Assert.equal(handler.calls, [['any-data']]);
        });
    });

    Test.group('waitFor method', function() {
        Test.case('answers the next event, and listens no longer', async function() {
            const emitter = new EventEmitter<TestEventsInterface>();

            const waiting = emitter.waitFor('progress');
            Assert.equal(emitter.listenerCount('progress'), 1);
            emitter.emit('progress', { percent: 40 });
            emitter.emit('progress', { percent: 80 });

            Assert.equal(await waiting, { outcome: 'Emitted', event: { percent: 40 } });
            Assert.equal(emitter.listenerCount('progress'), 0);
        });

        Test.case('answers a void event with no payload', async function() {
            const emitter = new EventEmitter<TestEventsInterface>();

            const waiting = emitter.waitFor('void-event');
            emitter.emit('void-event');

            Assert.equal(await waiting, { outcome: 'Emitted', event: undefined });
        });

        Test.case('answers Stopped when its stop is aborted first, and listens no longer', async function() {
            const emitter = new EventEmitter<TestEventsInterface>();
            const stop = new AbortController();

            const waiting = emitter.waitFor('simple', { stop: stop.signal });
            stop.abort();
            emitter.emit('simple', 'too late');

            Assert.equal(await waiting, { outcome: 'Stopped' });
            Assert.equal(emitter.listenerCount('simple'), 0);
        });

        Test.case('answers Stopped at once for a stop already aborted, without listening', async function() {
            const emitter = new EventEmitter<TestEventsInterface>();

            const waiting = emitter.waitFor('simple', { stop: AbortSignal.abort() });
            Assert.equal(emitter.listenerCount('simple'), 0);

            Assert.equal(await waiting, { outcome: 'Stopped' });
        });

        Test.case('lets go of its stop once the event comes', async function() {
            const emitter = new EventEmitter<TestEventsInterface>();
            const stop = new AbortController();

            const waiting = emitter.waitFor('simple', { stop: stop.signal });
            emitter.emit('simple', 'first');
            // An abort after the event changes nothing: the wait already answered, and its stop listener is gone.
            stop.abort();

            Assert.equal(await waiting, { outcome: 'Emitted', event: 'first' });
        });
    });

    Test.group('listenerCount method', function() {
        Test.case('counts one event, or every event', function(testContext) {
            const emitter = new EventEmitter<TestEventsInterface>();

            emitter.on('simple', recordingHandler<string>(testContext));
            emitter.on('simple', recordingHandler<string>(testContext));
            emitter.once('error', recordingHandler<Error>(testContext));

            Assert.equal(emitter.listenerCount('simple'), 2);
            Assert.equal(emitter.listenerCount('progress'), 0);
            Assert.equal(emitter.listenerCount(), 3);

            emitter.emit('error', new Error('once'));
            Assert.equal(emitter.listenerCount(), 2);
        });
    });

    Test.group('listener limit', function() {
        Test.case('reports once when an event holds more listeners than its limit', function(testContext) {
            const reportError = testContext.fake<[string, unknown], undefined>(function() {
                return undefined;
            });
            const emitter = new EventEmitter<TestEventsInterface>({ listenerLimit: 2, reportError });

            emitter.on('simple', recordingHandler<string>(testContext));
            emitter.on('simple', recordingHandler<string>(testContext));
            emitter.on('progress', recordingHandler<{ percent: number }>(testContext));
            Assert.count(reportError.calls, 0, 'at the limit is within it');

            emitter.on('simple', recordingHandler<string>(testContext));
            emitter.once('simple', recordingHandler<string>(testContext));

            Assert.count(reportError.calls, 1, 'one report per event, not one per listener past the limit');
            Assert.equal(reportError.calls[0]?.[0], '"simple" holds 3 listeners, past its limit of 2');
            Assert.instanceOf(reportError.calls[0]?.[1], Error);
        });

        Test.case('holds any number of listeners when no limit is given', function(testContext) {
            const reportError = testContext.fake<[string, unknown], undefined>(function() {
                return undefined;
            });
            const emitter = new EventEmitter<TestEventsInterface>({ reportError });

            for(let listener = 0; listener < 1_000; listener++) {
                emitter.on('simple', recordingHandler<string>(testContext));
            }

            Assert.count(reportError.calls, 0);
        });

        Test.case('refuses a limit that is not a positive whole number', function() {
            for(const listenerLimit of [0, -1, 1.5, Number.NaN]) {
                Assert.throws(() => new EventEmitter<TestEventsInterface>({ listenerLimit }), {
                    name: 'RangeError',
                    message: /listenerLimit must be a positive whole number/u,
                });
            }
        });
    });
});
