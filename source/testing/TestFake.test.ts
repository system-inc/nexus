// Holds a fake to recording every call, in order, a throwing call included, and a fake of an interface to answering
// with the methods it was given and refusing, by name, a method it wasn't. That a refused call fails the case even when
// it is caught is the bootstrap's to prove.

// Dependencies - Nexus
import type { AssertionError } from '@nexus/source/errors/Assert';
import { Assert } from '@nexus/source/errors/Assert';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { Test } from '@nexus/source/testing/Test';
import { testFakeOf } from '@nexus/source/testing/TestFake';

// The interface the fakes below stand in for.
interface ClaudeInterface {
    readonly model: string;
    ask: (prompt: string) => string;
    stream: (prompt: string, limit: number) => readonly string[];
}

Test.group('fake', function() {
    Test.case('answers as its implementation does and records each call', function(testContext) {
        const add = testContext.fake(function(left: number, right: number) {
            return left + right;
        });
        Assert.equal(add(1, 2), 3);
        Assert.equal(add(4, 5), 9);
        Assert.equal(add.calls, [
            [1, 2],
            [4, 5],
        ]);
    });

    Test.case('records a call that throws, before the throw', function(testContext) {
        const refuse = testContext.fake(function(reason: string): never {
            throw new Error(reason);
        });
        Assert.throws(
            function() {
                refuse('no');
            },
            { message: 'no' },
        );
        Assert.equal(refuse.calls, [['no']]);
    });
});

Test.group('fakeOf', function() {
    Test.case('answers as each given method does and records its calls', function(testContext) {
        const claude = testContext.fakeOf<ClaudeInterface>('claude', {
            model: 'opus',
            ask: function(prompt) {
                return `answered ${prompt}`;
            },
        });
        // Read through the interface, as the code under test reads it.
        const asked: ClaudeInterface = claude;
        Assert.equal(asked.ask('one'), 'answered one');
        Assert.equal(asked.ask('two'), 'answered two');
        Assert.equal(asked.model, 'opus');
        Assert.equal(claude.calls.ask, [['one'], ['two']]);
        Assert.equal(claude.calls.stream, []);
        const askReached = claude.ask;
        Assert.true(askReached === claude.ask, 'a method is the same fake each time it is reached');
    });

    Test.case('refuses a method it was not given, by name, telling the case before it throws', function() {
        const recorded: AssertionError[] = [];
        const claude = testFakeOf<ClaudeInterface>('claude', {}, function(failure) {
            recorded.push(failure);
        });
        const thrown = Assert.throws(
            function() {
                claude.stream('hi', 3);
            },
            { name: 'AssertionError', message: "`claude.stream` was called, and the fake doesn't have it" },
        );
        Assert.equal(recorded, [thrown]);
        Assert.equal(claude.calls.stream, [['hi', 3]]);
    });

    Test.case('answers as a plain object where code asks any object what it is', async function(testContext) {
        const claude = testContext.fakeOf<ClaudeInterface>('claude', {});
        // Awaiting reads then, JSON.stringify reads toJSON, and every object has constructor; none of them is a method
        // of the interface.
        Assert.equal(await Promise.resolve(claude), claude);
        Assert.equal(encodeJson(claude), '{}');
        Assert.equal(claude.constructor, Object);
    });

    Test.case('types what it is given against the interface', function(testContext) {
        testContext.fakeOf<ClaudeInterface>('claude', {
            // @ts-expect-error a method the interface doesn't name is refused
            asks: function(prompt: string) {
                return prompt;
            },
        });
        testContext.fakeOf<ClaudeInterface>('claude', {
            // @ts-expect-error a method's result is held to the interface's
            ask: function(prompt: string) {
                return prompt.length;
            },
        });
        testContext.fakeOf<ClaudeInterface>('claude', {
            // @ts-expect-error a method's parameters are held to the interface's
            stream: function(prompt: number) {
                return [String(prompt)];
            },
        });
        // @ts-expect-error a method's calls hold the arguments the interface gives it
        Assert.notEqual(testContext.fakeOf<ClaudeInterface>('claude', {}).calls.ask, [[1]]);
    });
});
