// Holds a fake to recording every call, in order, a throwing call included.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('fake', function() {
    Test.case('answers as its implementation does and records each call', function(testContext) {
        const add = testContext.fake(function(left: number, right: number) {
            return left + right;
        });
        Assert.equal(add(1, 2), 3);
        Assert.equal(add(4, 5), 9);
        Assert.equal(add.calls, [
            [1, 2],
            [4, 5],
        ]);
    });

    Test.case('records a call that throws, before the throw', function(testContext) {
        const refuse = testContext.fake(function(reason: string): never {
            throw new Error(reason);
        });
        Assert.throws(
            function() {
                refuse('no');
            },
            { message: 'no' },
        );
        Assert.equal(refuse.calls, [['no']]);
    });
});
