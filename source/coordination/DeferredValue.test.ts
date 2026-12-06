// Dependencies - Nexus
import { DeferredValue } from '@nexus/source/coordination/DeferredValue';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('DeferredValue', function() {
    Test.case('initializes once and caches the value', function() {
        let calls = 0;
        const lazy = new DeferredValue(function() {
            calls++;
            return { id: calls };
        });
        const first = lazy.get();
        const second = lazy.get();
        Assert.same(first, second);
        Assert.equal(calls, 1);
    });

    Test.case('does not re-run the initializer for a falsy value', function() {
        for(const falsy of [0, '', false, null] as const) {
            let calls = 0;
            const lazy = new DeferredValue<typeof falsy>(function() {
                calls++;
                return falsy;
            });
            Assert.equal(lazy.get(), falsy);
            Assert.equal(lazy.get(), falsy);
            // Before the fix a falsy cache re-ran init on every get()
            Assert.equal(calls, 1);
        }
    });
});
