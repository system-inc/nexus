// Dependencies - Nexus
import { neverResolves } from '@nexus/source/coordination/testing/NeverResolves';
import { nextEventLoopTurn } from '@nexus/source/coordination/testing/NextEventLoopTurn';

describe('neverResolves', function() {
    it('should still be pending after the event loop has turned', async function() {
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
        expect(settled).toBe(false);
    });

    it('should lose every race against a promise that settles', async function() {
        const winner = await Promise.race([neverResolves<string>(), Promise.resolve('settled')]);
        expect(winner).toBe('settled');
    });
});
