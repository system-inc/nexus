// A message channel between a process and a child it started: over a world a case scripts, and over Node's own fork.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import type { JsonType } from '@nexus/source/serialization/JsonTypes';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import type {
    ProgramChildInterface,
    ProgramMessageChannelInterface,
    ProgramMessageFailureInterface,
    ProgramMessageListenerInterface,
    ProgramProcessMessageChannelInterface,
} from '@nexus/source/system/ProgramTypes';
import { programMessageChannel } from '@nexus/source/system/program/ProgramMessageChannel';
import { Test, type TestContext } from '@nexus/source/testing/Test';

// Fails the case unless the result is a failure of the kind given.
function assertFailedAs(
    result: { readonly outcome: 'Success' } | ProgramMessageFailureInterface,
    failure: ProgramMessageFailureInterface['failure'],
): void {
    Assert.failed(result);
    Assert.equal(result.failure, failure);
}

// A world's channel a case drives: what it was sent, whether anybody listens, and values and a close said at will.
function scriptedWorld(): {
    readonly world: ProgramProcessMessageChannelInterface;
    readonly sent: JsonType[];
    readonly listening: () => boolean;
    readonly arrive: (value: JsonType) => void;
    readonly close: () => void;
} {
    const sent: JsonType[] = [];
    const held: JsonType[] = [];
    let listener: ProgramMessageListenerInterface | undefined;
    let closed = false;
    return {
        world: {
            send: function(value) {
                if(closed) return Promise.resolve({ outcome: 'Failure' });
                sent.push(value);
                return Promise.resolve({ outcome: 'Success' });
            },
            listen: function(given) {
                listener = given;
                queueMicrotask(function() {
                    for(const value of held.splice(0)) given.heard(value);
                    if(closed) given.closed();
                });
                return function() {
                    listener = undefined;
                };
            },
            close: function() {
                closed = true;
                listener?.closed();
            },
        },
        sent,
        listening: function() {
            return listener !== undefined;
        },
        arrive: function(value) {
            if(listener === undefined) held.push(value);
            else listener.heard(value);
        },
        close: function() {
            closed = true;
            listener?.closed();
        },
    };
}

// The modules a child's script imports: Node's environment first, as every program enters it, then Process.
const enterNodeEnvironment = Path.join(import.meta.dirname, '..', '..', 'environment', 'EnterNodeEnvironment.ts');
const processModule = Path.join(import.meta.dirname, '..', 'Process.ts');

/*
 * A child that echoes each value its parent sends, until it is sent 'Done', when it closes its channel and ends, or
 * 'Exit', when it exits at once with code 3. Started without a channel it writes `none` and ends. It ends by itself
 * after twenty seconds, so a case that fails first never leaves it running.
 */
const echoingScript = [
    `import ${encodeJson(enterNodeEnvironment)};`,
    `import { Process } from ${encodeJson(processModule)};`,
    'setTimeout(() => { process.exit(9); }, 20_000).unref();',
    'const parent = Process.parentMessageChannel();',
    "if(parent === undefined) { process.stdout.write('none'); }",
    'else {',
    '    for(;;) {',
    '        const heard = await parent.nextMessage();',
    "        if(heard.outcome === 'Failure') break;",
    "        if(heard.value === 'Done') { parent.close(); break; }",
    "        if(heard.value === 'Exit') process.exit(3);",
    '        await parent.send({ echoed: heard.value });',
    '    }',
    '}',
].join('\n');

// Starts the echoing child, held by the case and stopped by its own handle when the case ends, with or without a
// message channel.
async function startEchoing(testContext: TestContext, messageChannel: boolean): Promise<ProgramChildInterface> {
    const started = await Program.startChild(
        Process.runtimePath(),
        ['--import', 'tsx', '--input-type=module', '--eval', echoingScript],
        { messageChannel, timeoutInMilliseconds: 30_000 },
    );
    Assert.succeeded(started);
    testContext.afterTest(async function() {
        started.child.stop('SIGKILL');
        await started.child.ended;
    });
    return started.child;
}

// The echoing child with its message channel.
async function startEchoingWithChannel(
    testContext: TestContext,
): Promise<{ readonly child: ProgramChildInterface; readonly channel: ProgramMessageChannelInterface }> {
    const child = await startEchoing(testContext, true);
    return { child, channel: Assert.exists(child.messageChannel) };
}

Test.group('programMessageChannel', function() {
    Test.case('answers values in the order they came, holding those that came while nobody asked', async function() {
        const scripted = scriptedWorld();
        const channel = programMessageChannel(scripted.world);
        scripted.arrive('first');
        scripted.arrive(2);
        Assert.equal(await channel.nextMessage(), { outcome: 'Success', value: 'first' });
        Assert.equal(await channel.nextMessage(), { outcome: 'Success', value: 2 });
        const third = channel.nextMessage();
        scripted.arrive({ third: true });
        Assert.equal(await third, { outcome: 'Success', value: { third: true } });
    });

    Test.case('listens only while somebody asks', async function() {
        const scripted = scriptedWorld();
        const channel = programMessageChannel(scripted.world);
        Assert.false(scripted.listening());
        const asked = channel.nextMessage();
        Assert.true(scripted.listening());
        scripted.arrive('value');
        Assert.succeeded(await asked);
        Assert.false(scripted.listening());
    });

    Test.case('answers Closed once the channel has closed and every value heard is taken', async function() {
        const scripted = scriptedWorld();
        const channel = programMessageChannel(scripted.world);
        const asked = channel.nextMessage();
        scripted.arrive('last');
        scripted.close();
        Assert.equal(await asked, { outcome: 'Success', value: 'last' });
        assertFailedAs(await channel.nextMessage(), 'Closed');
        assertFailedAs(await channel.send('late'), 'Closed');
    });

    Test.case('answers Stopped when the stop comes first, and keeps the next value for the next ask', async function() {
        const scripted = scriptedWorld();
        const channel = programMessageChannel(scripted.world);
        const stopping = new AbortController();
        const asked = channel.nextMessage({ stop: stopping.signal });
        stopping.abort();
        assertFailedAs(await asked, 'Stopped');
        Assert.false(scripted.listening());
        scripted.arrive('kept');
        Assert.equal(await channel.nextMessage(), { outcome: 'Success', value: 'kept' });
        assertFailedAs(await channel.nextMessage({ stop: AbortSignal.abort() }), 'Stopped');
    });

    Test.case('sends through the world, in the order sent', async function() {
        const scripted = scriptedWorld();
        const channel = programMessageChannel(scripted.world);
        Assert.succeeded(await channel.send('one'));
        Assert.succeeded(await channel.send({ two: [2] }));
        Assert.equal(scripted.sent, ['one', { two: [2] }]);
    });
});

Test.group('Program.startChild messageChannel', function() {
    Test.case(
        'talks with a child both ways, and the child ends once it closes its channel',
        async function(testContext) {
            const { child, channel } = await startEchoingWithChannel(testContext);
            // Both are sent before the child asks for either, so the child hears them held, in order.
            Assert.succeeded(await channel.send('a'));
            Assert.succeeded(await channel.send(['b']));
            Assert.equal(await channel.nextMessage(), { outcome: 'Success', value: { echoed: 'a' } });
            Assert.equal(await channel.nextMessage(), { outcome: 'Success', value: { echoed: ['b'] } });
            Assert.succeeded(await channel.send('Done'));
            assertFailedAs(await channel.nextMessage(), 'Closed');
            Assert.succeeded(await child.ended);
        },
    );

    Test.case('answers Closed to a parent waiting on a child that exits', async function(testContext) {
        const { child, channel } = await startEchoingWithChannel(testContext);
        Assert.succeeded(await channel.send('Exit'));
        assertFailedAs(await channel.nextMessage(), 'Closed');
        const ended = await child.ended;
        Assert.failed(ended);
        Assert.equal(ended.exitCode, 3);
    });

    Test.case('a wait its stop ends leaves the next answer for the next ask', async function(testContext) {
        const { child, channel } = await startEchoingWithChannel(testContext);
        assertFailedAs(await channel.nextMessage({ stop: AbortSignal.timeout(50) }), 'Stopped');
        Assert.succeeded(await channel.send('after'));
        Assert.equal(await channel.nextMessage(), { outcome: 'Success', value: { echoed: 'after' } });
        Assert.succeeded(await channel.send('Done'));
        Assert.succeeded(await child.ended);
    });

    Test.case('a child started without a channel has none, on either side', async function(testContext) {
        const child = await startEchoing(testContext, false);
        const output: string[] = [];
        for await(const read of child.standardOutput.lines()) {
            Assert.succeeded(read);
            output.push(read.line);
        }
        Assert.equal(output, ['none']);
        // The child printed 'none' for its own side; this file's process is left unjudged, since a suite runner that
        // shards over a channel, as ahra's does, starts it with one.
        Assert.missing(child.messageChannel);
    });
});
