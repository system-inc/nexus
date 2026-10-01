// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';

describe('noOperation', function() {
    it('should run without throwing', function() {
        expect(function() {
            noOperation();
        }).not.toThrow();
    });

    it('should stand in for a callback that takes arguments, without a cast', function() {
        const callback: (value: number, label: string) => void = noOperation;
        expect(function() {
            callback(1, 'one');
        }).not.toThrow();
    });

    it('should swallow a rejection when used as the rejection handler', async function() {
        await expect(Promise.reject(new Error('Swallowed on purpose.')).catch(noOperation)).resolves.toBeUndefined();
    });
});
