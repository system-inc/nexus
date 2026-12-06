// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import type { UnionFromClassesType } from '@nexus/source/types/UnionFromClasses';

/**
 * `UnionFromClasses` turns the tuple of classes a union declares into the union
 * of their instance types, using `InstanceType<...>`.
 *
 * `InstanceType` needs a `prototype` on the type it is given, which is the only
 * thing separating `ClassType` from a bare `Constructor`. Constrain this helper
 * on the wrong one and the failure does not have to surface at the definition:
 * it can arrive as an inferred `any` at the call site, where nothing is checked
 * and nothing is reported. That has happened here once already.
 *
 * The real assertion below is `isTheUnion`, and it is checked by the compiler
 * rather than by jest: `IsExactly` resolves to `false` if the type is anything
 * but `Cat | Dog`, and `false` is not assignable to the `true` annotation. A
 * plain assignment would not do, because a type that degraded to `any` accepts
 * every value and would pass. Asking whether the type is *exactly* the expected
 * union is the question `any` gets wrong.
 */

type IsExactlyType<TLeft, TRight> =
    (<T>() => T extends TLeft ? 1 : 2) extends <T>() => T extends TRight ? 1 : 2 ? true : false;

Test.group('UnionFromClasses', function() {
    Test.case('resolves a class tuple to the union of its instance types', function() {
        class Cat {
            declare meow: string;
        }
        class Dog {
            declare bark: string;
        }

        type PetType = UnionFromClassesType<readonly [typeof Cat, typeof Dog]>;

        // The assertion. Fails to compile if `Pet` is anything other than
        // `Cat | Dog`, `any` included.
        const isTheUnion: IsExactlyType<PetType, Cat | Dog> = true;

        // Values of each member type are assignable to the union, which is the
        // property every call site depends on.
        const pets: PetType[] = [new Cat(), new Dog()];

        Assert.equal(isTheUnion, true);
        Assert.count(pets, 2);
    });
});
