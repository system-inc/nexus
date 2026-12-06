/*
 * The union of the instances of a tuple of classes, and the element type it is built from.
 */

// Dependencies - Nexus
import type { ClassType } from '@nexus/source/types/Constructor';

/**
 * The element type of an array or tuple.
 *
 * Given a tuple this distributes to the union of its members, which is what
 * makes {@link UnionFromClassesType} work on a literal `[A, B]`.
 */
export type ArrayElementsType<TArray extends readonly unknown[]> = TArray extends readonly (infer TElement)[]
    ? TElement
    : never;

/**
 * The union of the instance types of a tuple of classes.
 *
 * Constrained on {@link ClassType} rather than {@link ConstructorType} on purpose:
 * `InstanceType` needs the `prototype` half, and a bare constructor signature
 * does not carry it. Widening this constraint is the one change here that fails
 * quietly, by resolving to a widened type at the call site rather than erroring
 * at the definition.
 */
export type UnionFromClassesType<TClassesArray extends readonly ClassType[]> = InstanceType<
    ArrayElementsType<TClassesArray>
>;
