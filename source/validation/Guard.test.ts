// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import {
    isArray,
    isBoolean,
    isNull,
    isNumber,
    isObjectRecord,
    isPlainObject,
    isString,
} from '@nexus/source/validation/Guard';

/*
 * The type-level assertions here are checked by the compiler rather than by the test runner:
 * `IsExactlyType` resolves to `false` unless the two types are identical, and `false` is not
 * assignable to the `true` annotation. Asking for exact equality matters because a guard whose
 * narrowed type degraded to `any` would satisfy any looser check.
 */
type IsExactlyType<TLeft, TRight> =
    (<T>() => T extends TLeft ? 1 : 2) extends <T>() => T extends TRight ? 1 : 2 ? true : false;

Test.group('primitive guards', function() {
    Test.case('accept their own type only', function() {
        Assert.equal(isString('a'), true);
        Assert.equal(isString(1), false);
        Assert.equal(isNumber(0), true);
        Assert.equal(isNumber('0'), false);
        Assert.equal(isBoolean(false), true);
        Assert.equal(isBoolean(0), false);
        Assert.equal(isNull(null), true);
        Assert.equal(isNull(undefined), false);
    });

    Test.case('narrows any array to unknown items', function() {
        const value: unknown = [1, 'two'];
        Assert.equal(isArray(value), true);
        Assert.equal(isArray({ length: 0 }), false);
        if(isArray(value)) {
            const isUnknownItems: IsExactlyType<typeof value, unknown[]> = true;
            Assert.equal(isUnknownItems, true);
        }
    });

    Test.case('treats only non-null, non-array objects as object records', function() {
        Assert.equal(isObjectRecord({}), true);
        Assert.equal(isObjectRecord(new Date(0)), true);
        Assert.equal(isObjectRecord([]), false);
        Assert.equal(isObjectRecord(null), false);
        Assert.equal(isObjectRecord('text'), false);
    });

    Test.case('treats only object literals as plain objects, where a class instance is an object record', function() {
        Assert.equal(isPlainObject({ a: 1 }), true);
        Assert.equal(isPlainObject(Object.create(null)), true);
        Assert.equal(isPlainObject(new Date(0)), false);
        Assert.equal(isPlainObject([]), false);
        Assert.equal(isPlainObject(null), false);
    });
});
