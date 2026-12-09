/*
 * Checks which implementation of a capability work is in: the one runWith handed it, through everything it awaits, the
 * innermost when runs nest, each run's own when runs go on at once, and the native one outside every run.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { delay } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// A capability small enough to tell its implementations apart by name.
interface GreetingInterface {
    readonly name: string;
}

const nativeGreeting: GreetingInterface = { name: 'native' };

Test.group('defineCapability', function() {
    Test.case('answers the native implementation outside every run', function() {
        const greetings = defineCapability<GreetingInterface>('Greeting', function() {
            return nativeGreeting;
        });

        Assert.same(greetings.current(), nativeGreeting);
    });

    Test.case('reads the native implementation when it is asked for, never as the capability is made', function() {
        let native: GreetingInterface | undefined;
        const greetings = defineCapability<GreetingInterface>('Greeting', function() {
            if(native === undefined) {
                throw new Error('the native implementation was read before it was made');
            }
            return native;
        });
        native = nativeGreeting;

        Assert.same(greetings.current(), nativeGreeting);
    });

    Test.case('holds the implementation it was handed through every await and timer', async function() {
        const greetings = defineCapability<GreetingInterface>('Greeting', function() {
            return nativeGreeting;
        });
        const handed: GreetingInterface = { name: 'handed' };

        await greetings.runWith(handed, async function() {
            Assert.same(greetings.current(), handed);
            await delay(1);
            Assert.same(greetings.current(), handed);
            await new Promise<void>(function(resolve) {
                setImmediate(function() {
                    Assert.same(greetings.current(), handed);
                    resolve();
                });
            });
        });

        Assert.same(greetings.current(), nativeGreeting);
    });

    Test.case('answers what the work answers', function() {
        const greetings = defineCapability<GreetingInterface>('Greeting', function() {
            return nativeGreeting;
        });

        const answered = greetings.runWith({ name: 'handed' }, function() {
            return greetings.current().name.length;
        });

        Assert.equal(answered, 6);
    });

    Test.case('answers the innermost run when runs nest, and the outer one after', async function() {
        const greetings = defineCapability<GreetingInterface>('Greeting', function() {
            return nativeGreeting;
        });
        const outer: GreetingInterface = { name: 'outer' };
        const inner: GreetingInterface = { name: 'inner' };

        await greetings.runWith(outer, async function() {
            await greetings.runWith(inner, async function() {
                await delay(1);
                Assert.same(greetings.current(), inner);
            });
            Assert.same(greetings.current(), outer);
        });
    });

    Test.case('keeps each of two runs going on at once to its own', async function() {
        const greetings = defineCapability<GreetingInterface>('Greeting', function() {
            return nativeGreeting;
        });
        // Each reads after a turn of the timers, so the two interleave.
        const nameAfterATurn = async function(): Promise<string> {
            await delay(1);
            return greetings.current().name;
        };

        const names = await Promise.all([
            greetings.runWith({ name: 'first' }, nameAfterATurn),
            greetings.runWith({ name: 'second' }, nameAfterATurn),
        ]);

        Assert.equal(names, ['first', 'second']);
    });

    Test.case('keeps each capability to its own runs', function() {
        const greetings = defineCapability<GreetingInterface>('Greeting', function() {
            return nativeGreeting;
        });
        const otherNative: GreetingInterface = { name: 'other native' };
        const others = defineCapability<GreetingInterface>('Other', function() {
            return otherNative;
        });

        const seen = greetings.runWith({ name: 'handed' }, function() {
            return others.current();
        });

        Assert.same(seen, otherNative);
    });
});
