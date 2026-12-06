// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('noOperation', function() {
    Test.case('runs without throwing', function() {
        // A throw would fail the test.
        noOperation();
    });

    Test.case('stands in for a callback that takes arguments, without a cast', function() {
        const callback: (value: number, label: string) => void = noOperation;
        // A throw would fail the test.
        callback(1, 'one');
    });

    Test.case('swallows a rejection when used as the rejection handler', async function() {
        const swallowed = Promise.reject(new Error('Swallowed on purpose.')).catch(noOperation);
        Assert.equal(await Promise.allSettled([swallowed]), [{ status: 'fulfilled', value: undefined }]);
    });
});
