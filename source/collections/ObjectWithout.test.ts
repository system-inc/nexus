// Dependencies - Nexus
import { objectWithout } from '@nexus/source/collections/ObjectWithout';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('objectWithout', function() {
    Test.case('drops the named keys and keeps the rest', function() {
        Assert.equal(objectWithout({ path: 'a', content: 'b', changed: true }, ['content']), {
            path: 'a',
            changed: true,
        });
    });

    Test.case('drops several keys at once', function() {
        Assert.equal(objectWithout({ a: 1, b: 2, c: 3 }, ['a', 'c']), { b: 2 });
    });

    Test.case('leaves the input untouched', function() {
        const input = { a: 1, b: 2 };
        objectWithout(input, ['a']);
        Assert.equal(input, { a: 1, b: 2 });
    });

    Test.case('removes the key itself, not just its value', function() {
        Assert.equal(Object.keys(objectWithout({ a: 1, b: undefined }, ['b'])), ['a']);
    });

    Test.case('returns an equal copy when no keys are named', function() {
        const input = { a: 1 };
        const copy = objectWithout(input, []);
        Assert.equal(copy, input);
        Assert.notSame(copy, input);
    });
});
