/*
 * What a custom GraphQL scalar is, stated as a shape rather than an object.
 *
 * A scalar is three coercion functions and a name. None of that is an algorithm
 * the `graphql` package owns, so a scalar can be declared in this library, which
 * takes no packages, and constructed by whichever seam holds the reference
 * implementation. The configuration below is structurally the same object that
 * implementation's scalar constructor accepts, which is what makes the handoff
 * a plain assignment rather than a translation.
 */

// Dependencies - Types
import type { GraphQlValueNodeType } from '@nexus/source/protocols/graphql/GraphQlValueNode';

/**
 * Turns the value a resolver returned into the value that goes out in the response.
 *
 * Runs on the way out, and throws when handed something the scalar does not represent.
 *
 * @example
 * ```ts
 * const coerceOutputValue: GraphQlScalarOutputValueCoercerType<string> = function (outputValue) {
 *     if(typeof outputValue !== 'bigint') throw new Error('Expected a bigint.');
 *     return outputValue.toString();
 * };
 * ```
 */
export type GraphQlScalarOutputValueCoercerType<ExternalType> = (outputValue: unknown) => ExternalType;

/**
 * Turns a value that arrived as a query variable into the runtime representation.
 *
 * Runs on the way in, for values supplied outside the document text.
 *
 * @example
 * ```ts
 * const coerceInputValue: GraphQlScalarInputValueCoercerType<bigint> = function (inputValue) {
 *     if(typeof inputValue !== 'string') throw new Error('Expected a string.');
 *     return BigInt(inputValue);
 * };
 * ```
 */
export type GraphQlScalarInputValueCoercerType<InternalType> = (inputValue: unknown) => InternalType;

/**
 * Turns a literal written inline in the query document into the runtime representation.
 *
 * The parameter is the full literal union, because the parser is free to hand
 * over any constant node and the callback is the one that decides what it accepts.
 * Returning `null` or `undefined` is how a scalar says the literal produced no value.
 *
 * @example
 * ```ts
 * const coerceInputLiteral: GraphQlScalarInputLiteralCoercerType<bigint> = function (valueNode) {
 *     if(valueNode.kind !== GraphQlValueNodeKind.String) throw new Error('Expected a string literal.');
 *     return BigInt(valueNode.value);
 * };
 * ```
 */
export type GraphQlScalarInputLiteralCoercerType<InternalType> = (
    valueNode: GraphQlValueNodeType,
) => InternalType | null | undefined;

/**
 * The complete declaration of a custom scalar: its name, its documentation, and its coercions.
 *
 * `InternalType` is how the value is held in this process; `ExternalType` is how
 * it appears on the wire. For a decimal scalar those are a decimal instance and a
 * string. Every coercion is optional in the same way it is optional in the
 * reference implementation: a scalar that omits one gets pass-through behavior
 * for that direction.
 *
 * @example
 * ```ts
 * export const bigIntegerScalarConfiguration: GraphQlScalarConfigurationInterface<bigint, string> = {
 *     name: 'BigInteger',
 *     description: 'An integer of arbitrary size, carried as a string.',
 *     coerceOutputValue(outputValue) {
 *         if(typeof outputValue !== 'bigint') throw new Error('Expected a bigint.');
 *         return outputValue.toString();
 *     },
 *     coerceInputValue(inputValue) {
 *         if(typeof inputValue !== 'string') throw new Error('Expected a string.');
 *         return BigInt(inputValue);
 *     },
 *     coerceInputLiteral(valueNode) {
 *         if(valueNode.kind !== GraphQlValueNodeKind.String) throw new Error('Expected a string literal.');
 *         return BigInt(valueNode.value);
 *     },
 * };
 * ```
 */
export interface GraphQlScalarConfigurationInterface<InternalType, ExternalType = InternalType> {
    name: string;
    description?: string | null | undefined;
    /*
     * Spelled `URL`, not `Url`, against our own casing rule. The reference
     * implementation reads this exact key, so a house-style spelling would sit
     * in the object being quietly ignored, which is worse than the
     * inconsistency. The name crosses a boundary we do not control.
     */
    specifiedByURL?: string | null | undefined;
    coerceOutputValue?: GraphQlScalarOutputValueCoercerType<ExternalType> | undefined;
    coerceInputValue?: GraphQlScalarInputValueCoercerType<InternalType> | undefined;
    coerceInputLiteral?: GraphQlScalarInputLiteralCoercerType<InternalType> | undefined;
}
