// Dependencies - Nexus
import { parseJson } from '@nexus/source/structured-text/json/Json';
import type { GuardType, GuardedType } from '@nexus/source/validation/Guard';
import {
    arrayGuard,
    isArray,
    isBoolean,
    isNull,
    isNumber,
    isObjectRecord,
    isString,
    literalGuard,
    nullableGuard,
    objectGuard,
    optionalGuard,
    recordGuard,
    unionGuard,
} from '@nexus/source/validation/Guard';

/*
 * The type-level assertions here are checked by the compiler rather than by the test runner:
 * `IsExactlyType` resolves to `false` unless the two types are identical, and `false` is not
 * assignable to the `true` annotation. Asking for exact equality matters because a guard whose
 * narrowed type degraded to `any` would satisfy any looser check.
 */
type IsExactlyType<TLeft, TRight> =
    (<T>() => T extends TLeft ? 1 : 2) extends <T>() => T extends TRight ? 1 : 2 ? true : false;

interface CredentialsInterface {
    clientId: string;
    port: number;
    scopes?: string[];
}

const isCredentials: GuardType<CredentialsInterface> = objectGuard({
    clientId: isString,
    port: isNumber,
    scopes: optionalGuard(arrayGuard(isString)),
});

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

describe('objectGuard', function() {
    it('accepts an object whose listed properties pass their guards', function() {
        expect(isCredentials({ clientId: 'a', port: 1 })).toBe(true);
        expect(isCredentials({ clientId: 'a', port: 1, scopes: ['read'] })).toBe(true);
    });

    it('allows properties the shape does not list', function() {
        expect(isCredentials({ clientId: 'a', port: 1, extra: true })).toBe(true);
    });

    it('rejects a missing required property, a wrong type, or a non-object', function() {
        expect(isCredentials({ clientId: 'a' })).toBe(false);
        expect(isCredentials({ clientId: 'a', port: '1' })).toBe(false);
        expect(isCredentials({ clientId: 'a', port: 1, scopes: [1] })).toBe(false);
        expect(isCredentials(null)).toBe(false);
        expect(isCredentials([])).toBe(false);
    });

    it('reads own properties only, never the prototype', function() {
        const hasConstructor = objectGuard({ constructor: isString });
        expect(hasConstructor({})).toBe(false);
        expect(hasConstructor({ constructor: 'own' })).toBe(true);
    });

    it('narrows to required and optional properties by whether the guard admits undefined', function() {
        const isShape = objectGuard({ name: isString, nickname: optionalGuard(isString) });
        type ShapeType = GuardedType<typeof isShape>;
        const isRequiredName: IsExactlyType<ShapeType['name'], string> = true;
        const isOptionalNickname: IsExactlyType<ShapeType['nickname'], string | undefined> = true;
        const withoutNickname: ShapeType = { name: 'a' };
        expect(isRequiredName && isOptionalNickname).toBe(true);
        expect(isShape(withoutNickname)).toBe(true);
    });

    it('narrows an unknown value for the caller', function() {
        const credentialsParse = parseJson('{"clientId":"a","port":443}', 'test credentials');
        if(credentialsParse.outcome === 'Invalid') {
            throw new Error(credentialsParse.message);
        }
        if(!isCredentials(credentialsParse.value)) {
            throw new Error('expected credentials');
        }
        expect(credentialsParse.value.port + 1).toBe(444);
    });
});

describe('arrayGuard and recordGuard', function() {
    it('check every item', function() {
        const isNumbers = arrayGuard(isNumber);
        expect(isNumbers([1, 2, 3])).toBe(true);
        expect(isNumbers([])).toBe(true);
        expect(isNumbers([1, '2'])).toBe(false);
        expect(isNumbers({ 0: 1 })).toBe(false);
    });

    it('check every own value of a dictionary', function() {
        const isCounts = recordGuard(isNumber);
        expect(isCounts({ a: 1, b: 2 })).toBe(true);
        expect(isCounts({ a: 1, b: 'two' })).toBe(false);
        expect(isCounts([1])).toBe(false);
    });
});

describe('optionalGuard, nullableGuard and unionGuard', function() {
    it('widen a guard by undefined, null, or another guard', function() {
        expect(optionalGuard(isString)(undefined)).toBe(true);
        expect(optionalGuard(isString)(null)).toBe(false);
        expect(nullableGuard(isString)(null)).toBe(true);
        expect(nullableGuard(isString)(undefined)).toBe(false);

        const isStringOrNumber = unionGuard(isString, isNumber);
        const isTheUnion: IsExactlyType<GuardedType<typeof isStringOrNumber>, string | number> = true;
        expect(isTheUnion).toBe(true);
        expect(isStringOrNumber('a')).toBe(true);
        expect(isStringOrNumber(1)).toBe(true);
        expect(isStringOrNumber(true)).toBe(false);
    });
});

describe('literalGuard', function() {
    it('accepts exactly the listed literals and narrows to their union', function() {
        const isStatus = literalGuard('Active', 'Paused');
        const isTheUnion: IsExactlyType<GuardedType<typeof isStatus>, 'Active' | 'Paused'> = true;
        expect(isTheUnion).toBe(true);
        expect(isStatus('Active')).toBe(true);
        expect(isStatus('active')).toBe(false);
        expect(isStatus(null)).toBe(false);
    });
});
