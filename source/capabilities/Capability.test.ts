/*
 * Checks which implementation of a capability work is in: the one an overlay of runWithEnvironment handed it, through
 * everything it awaits, the innermost when runs nest, each run's own when runs go on at once, and the entered
 * environment's outside every run, which a test file has entered as Node's. A capability answers from this, so a test's
 * stand-in reaches the code under test only if each of these holds.
 *
 * The capability here names no native default, so it answers from the environment alone and never from the fallback
 * that stays until every entry enters one (#4pqzaac).
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { delay } from '@nexus/source/coordination/Delay';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { NodeEnvironment } from '@nexus/source/environment/environments/NodeEnvironment';
import { Assert } from '@nexus/source/errors/Assert';
import { RandomSeededAdapter } from '@nexus/source/numbers/RandomSeededAdapter';
import type { RandomAdapterInterface } from '@nexus/source/security/Random';
import { Test } from '@nexus/source/testing/Test';
import type { ClockAdapterInterface } from '@nexus/source/time/Clock';
import { ClockNativeAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';

// The random capability, read from the environment alone.
const randoms = defineCapability<RandomAdapterInterface>('Random', function(environment) {
    return environment.random;
});

Test.group('defineCapability', function() {
    Test.case("answers the entered environment's implementation outside every run", function() {
        Assert.same(randoms.current(), NodeEnvironment.random);
    });

    Test.case('reads the implementation when it is asked for, never as the capability is made', function() {
        let ready = false;
        const capability = defineCapability<RandomAdapterInterface>('Random', function(environment) {
            if(!ready) {
                throw new Error('the implementation was read before the capability was asked for');
            }
            return environment.random;
        });
        ready = true;

        Assert.same(capability.current(), NodeEnvironment.random);
    });

    Test.case('holds the implementation it was handed through every await and timer', async function() {
        const random = new RandomSeededAdapter(1);

        await runWithEnvironment({ random }, async function() {
            Assert.same(randoms.current(), random);
            await delay(1);
            Assert.same(randoms.current(), random);
            const afterImmediate = await new Promise<RandomAdapterInterface>(function(resolve) {
                setImmediate(function() {
                    resolve(randoms.current());
                });
            });
            Assert.same(afterImmediate, random);
        });

        Assert.same(randoms.current(), NodeEnvironment.random);
    });

    Test.case('answers what the work answers', function() {
        const random = new RandomSeededAdapter(1);

        const answered = runWithEnvironment({ random }, function() {
            return randoms.current();
        });

        Assert.same(answered, random);
    });

    Test.case('answers the innermost run when runs nest, and the outer one after', async function() {
        const outer = new RandomSeededAdapter(1);
        const inner = new RandomSeededAdapter(2);

        await runWithEnvironment({ random: outer }, async function() {
            await runWithEnvironment({ random: inner }, async function() {
                await delay(1);
                Assert.same(randoms.current(), inner);
            });
            Assert.same(randoms.current(), outer);
        });
    });

    Test.case('keeps each of two runs going on at once to its own', async function() {
        const first = new RandomSeededAdapter(1);
        const second = new RandomSeededAdapter(2);
        // Each reads after a turn of the timers, so the two interleave.
        const randomAfterATurn = async function(): Promise<RandomAdapterInterface> {
            await delay(1);
            return randoms.current();
        };

        const answered = await Promise.all([
            runWithEnvironment({ random: first }, randomAfterATurn),
            runWithEnvironment({ random: second }, randomAfterATurn),
        ]);

        Assert.same(answered[0], first);
        Assert.same(answered[1], second);
    });

    Test.case(
        'answers each capability from the innermost run that holds it, an outer run holding the rest',
        function() {
            const clocks = defineCapability<ClockAdapterInterface>('Clock', function(environment) {
                return environment.clock;
            });
            const clock: ClockAdapterInterface = { ...ClockNativeAdapter };
            const random = new RandomSeededAdapter(1);

            runWithEnvironment({ clock }, function() {
                runWithEnvironment({ random }, function() {
                    Assert.same(randoms.current(), random);
                    Assert.same(clocks.current(), clock);
                });
            });
        },
    );
});
