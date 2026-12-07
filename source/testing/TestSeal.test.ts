// Holds the seal to naming what a test file added to the global object and left there.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { takeTestSealSnapshot, testSealLeaks } from '@nexus/source/testing/TestSeal';

// The leaks a seal finds on the global object, leaving out the handles and variables it judges too.
async function globalLeaks(snapshot: ReturnType<typeof takeTestSealSnapshot>): Promise<string[]> {
    const leaks = await testSealLeaks(snapshot);
    return leaks.filter(function(leak) {
        return leak.includes('the global object');
    });
}

Test.group('the test seal', function() {
    Test.case('names a name added to the global object and left there', async function() {
        const snapshot = takeTestSealSnapshot(undefined);
        Reflect.set(globalThis, 'testSealPlantedGlobal', 1);
        try {
            Assert.equal(await globalLeaks(snapshot), [
                "added testSealPlantedGlobal to the global object and didn't remove it",
            ]);
        }
        finally {
            Reflect.deleteProperty(globalThis, 'testSealPlantedGlobal');
        }
    });

    Test.case('finds nothing once the name is removed', async function() {
        const snapshot = takeTestSealSnapshot(undefined);
        Reflect.set(globalThis, 'testSealRemovedGlobal', 1);
        Reflect.deleteProperty(globalThis, 'testSealRemovedGlobal');
        Assert.empty(await globalLeaks(snapshot));
    });

    Test.case("leaves a symbol key alone, as a library's own cache is", async function() {
        const snapshot = takeTestSealSnapshot(undefined);
        const cacheKey = Symbol('testSealLibraryCache');
        Reflect.set(globalThis, cacheKey, 1);
        try {
            Assert.empty(await globalLeaks(snapshot));
        }
        finally {
            Reflect.deleteProperty(globalThis, cacheKey);
        }
    });
});
