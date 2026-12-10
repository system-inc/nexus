// Dependencies - Nexus
import type { ExecutableInterface } from '@nexus/source/coordination/Executable';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('ExecutableInterface', function() {
    Test.case(
        'lets a runner await a unit that works at once and one that works asynchronously alike',
        async function() {
            const done: string[] = [];
            const atOnce: ExecutableInterface<[string]> = {
                execute: function(context) {
                    done.push(`at once with ${context}`);
                },
            };
            const later: ExecutableInterface<[string]> = {
                execute: async function(context) {
                    await Promise.resolve();
                    done.push(`later with ${context}`);
                },
            };

            // A runner as a scheduler is one: it hands each unit the same context and awaits what each answers.
            await later.execute('the schedule');
            await atOnce.execute('the schedule');

            Assert.equal(done, ['later with the schedule', 'at once with the schedule']);
        },
    );

    Test.case('takes no arguments unless its runner names some', async function() {
        let ran = false;
        const unit: ExecutableInterface = {
            execute: function() {
                ran = true;
            },
        };

        await unit.execute();

        Assert.true(ran);
    });
});
