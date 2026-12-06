// Dependencies - Nexus
import { neverResolves } from '@nexus/source/coordination/testing/NeverResolves';
import { nextEventLoopTurn } from '@nexus/source/coordination/testing/NextEventLoopTurn';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('neverResolves', function() {
    Test.case('is still pending after the event loop has turned', async function() {
        let settled = false;
        neverResolves().then(
            function() {
                settled = true;
            },
            function() {
                settled = true;
            },
        );

        await nextEventLoopTurn();
        Assert.equal(settled, false);
    });

    Test.case('loses every race against a promise that settles', async function() {
        const winner = await Promise.race([neverResolves<string>(), Promise.resolve('settled')]);
        Assert.equal(winner, 'settled');
    });
});
