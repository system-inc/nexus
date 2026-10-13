// Dependencies - Nexus
import { isArray, isBoolean, isNull, isNumber, isObjectRecord, isString } from '@nexus/source/validation/Guard';

/*
 * The type-level assertions here are checked by the compiler rather than by the test runner:
 * `IsExactlyType` resolves to `false` unless the two types are identical, and `false` is not
 * assignable to the `true` annotation. Asking for exact equality matters because a guard whose
 * narrowed type degraded to `any` would satisfy any looser check.
 */
type IsExactlyType<TLeft, TRight> =
    (<T>() => T extends TLeft ? 1 : 2) extends <T>() => T extends TRight ? 1 : 2 ? true : false;

describe('primitive guards', function() {
    it('accept their own type only', function() {
        expect(isString('a')).toBe(true);
        expect(isString(1)).toBe(false);
        expect(isNumber(0)).toBe(true);
        expect(isNumber('0')).toBe(false);
        expect(isBoolean(false)).toBe(true);
        expect(isBoolean(0)).toBe(false);
        expect(isNull(null)).toBe(true);
        expect(isNull(undefined)).toBe(false);
    });

    it('narrows any array to unknown items', function() {
        const value: unknown = [1, 'two'];
        expect(isArray(value)).toBe(true);
        expect(isArray({ length: 0 })).toBe(false);
        if(isArray(value)) {
            const isUnknownItems: IsExactlyType<typeof value, unknown[]> = true;
            expect(isUnknownItems).toBe(true);
        }
    });

    it('treats only non-null, non-array objects as object records', function() {
        expect(isObjectRecord({})).toBe(true);
        expect(isObjectRecord(new Date())).toBe(true);
        expect(isObjectRecord([])).toBe(false);
        expect(isObjectRecord(null)).toBe(false);
        expect(isObjectRecord('text')).toBe(false);
    });
});
