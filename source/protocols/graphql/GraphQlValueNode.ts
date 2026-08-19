/*
 * The literal AST shapes a scalar's `coerceInputLiteral` is handed, and the kind
 * strings it branches on.
 *
 * These are declarations of shape, not an implementation. The `graphql` package
 * owns the parser that produces these nodes; this file only says what one looks
 * like, so a scalar can be declared here and constructed over there. The string
 * values are the wire spellings graphql-js emits, so they are fixed by that
 * package rather than chosen by us, and they must not be renamed.
 *
 * Only the const-literal node kinds are here. A scalar literal is always
 * constant, never a variable reference, so `Variable` has no place in the union.
 */

/**
 * The AST node kinds a scalar coercion callback branches on.
 *
 * @example
 * ```ts
 * if(valueNode.kind !== GraphQlValueNodeKind.String) {
 *     throw new Error('Only string literals are accepted.');
 * }
 * ```
 */
export const GraphQlValueNodeKind = {
    String: 'StringValue',
    Integer: 'IntValue',
    Float: 'FloatValue',
    Boolean: 'BooleanValue',
    Enum: 'EnumValue',
    Null: 'NullValue',
    List: 'ListValue',
    Object: 'ObjectValue',
    ObjectField: 'ObjectField',
} as const;

/**
 * The union of AST node kind strings a scalar coercion callback branches on.
 *
 * @example
 * ```ts
 * const acceptedKind: GraphQlValueNodeKindType = GraphQlValueNodeKind.String;
 * ```
 */
export type GraphQlValueNodeKindType = (typeof GraphQlValueNodeKind)[keyof typeof GraphQlValueNodeKind];

/**
 * The source region an AST node was parsed from.
 *
 * Declared as `unknown` on purpose. The concrete shape belongs to the parser and
 * carries tokens and a source document with it, none of which a coercion callback
 * reads. Naming the property keeps the node shapes assignable in both directions
 * without pulling the parser's object graph into this library.
 *
 * @example
 * ```ts
 * const location: GraphQlValueNodeLocationType = undefined;
 * ```
 */
export type GraphQlValueNodeLocationType = unknown;

/**
 * An identifier inside an AST node, such as an input object field's name.
 *
 * @example
 * ```ts
 * const name: GraphQlNameNodeInterface = { kind: 'Name', value: 'quantity' };
 * ```
 */
export interface GraphQlNameNodeInterface {
    readonly kind: 'Name';
    readonly loc?: GraphQlValueNodeLocationType;
    readonly value: string;
}

/**
 * A string literal. `value` is the decoded text, and `block` marks triple-quoted syntax.
 *
 * @example
 * ```ts
 * const node: GraphQlStringValueNodeInterface = { kind: GraphQlValueNodeKind.String, value: '12.50' };
 * ```
 */
export interface GraphQlStringValueNodeInterface {
    readonly kind: typeof GraphQlValueNodeKind.String;
    readonly loc?: GraphQlValueNodeLocationType;
    readonly value: string;
    readonly block?: boolean | undefined;
}

/**
 * An integer literal. `value` stays a string so no precision is lost before the scalar reads it.
 *
 * @example
 * ```ts
 * const node: GraphQlIntegerValueNodeInterface = { kind: GraphQlValueNodeKind.Integer, value: '1250' };
 * ```
 */
export interface GraphQlIntegerValueNodeInterface {
    readonly kind: typeof GraphQlValueNodeKind.Integer;
    readonly loc?: GraphQlValueNodeLocationType;
    readonly value: string;
}

/**
 * A floating point literal. `value` stays a string for the same reason as the integer node.
 *
 * @example
 * ```ts
 * const node: GraphQlFloatValueNodeInterface = { kind: GraphQlValueNodeKind.Float, value: '12.5' };
 * ```
 */
export interface GraphQlFloatValueNodeInterface {
    readonly kind: typeof GraphQlValueNodeKind.Float;
    readonly loc?: GraphQlValueNodeLocationType;
    readonly value: string;
}

/**
 * A boolean literal.
 *
 * @example
 * ```ts
 * const node: GraphQlBooleanValueNodeInterface = { kind: GraphQlValueNodeKind.Boolean, value: true };
 * ```
 */
export interface GraphQlBooleanValueNodeInterface {
    readonly kind: typeof GraphQlValueNodeKind.Boolean;
    readonly loc?: GraphQlValueNodeLocationType;
    readonly value: boolean;
}

/**
 * An enum member literal, written unquoted in the document.
 *
 * @example
 * ```ts
 * const node: GraphQlEnumValueNodeInterface = { kind: GraphQlValueNodeKind.Enum, value: 'Ascending' };
 * ```
 */
export interface GraphQlEnumValueNodeInterface {
    readonly kind: typeof GraphQlValueNodeKind.Enum;
    readonly loc?: GraphQlValueNodeLocationType;
    readonly value: string;
}

/**
 * The `null` literal. It carries no value, only the kind.
 *
 * @example
 * ```ts
 * const node: GraphQlNullValueNodeInterface = { kind: GraphQlValueNodeKind.Null };
 * ```
 */
export interface GraphQlNullValueNodeInterface {
    readonly kind: typeof GraphQlValueNodeKind.Null;
    readonly loc?: GraphQlValueNodeLocationType;
}

/**
 * A list literal whose every element is itself a constant literal.
 *
 * @example
 * ```ts
 * const node: GraphQlListValueNodeInterface = {
 *     kind: GraphQlValueNodeKind.List,
 *     values: [{ kind: GraphQlValueNodeKind.String, value: '12.50' }],
 * };
 * ```
 */
export interface GraphQlListValueNodeInterface {
    readonly kind: typeof GraphQlValueNodeKind.List;
    readonly loc?: GraphQlValueNodeLocationType;
    readonly values: readonly GraphQlValueNodeType[];
}

/**
 * One field inside an input object literal.
 *
 * @example
 * ```ts
 * const field: GraphQlObjectFieldNodeInterface = {
 *     kind: GraphQlValueNodeKind.ObjectField,
 *     name: { kind: 'Name', value: 'amount' },
 *     value: { kind: GraphQlValueNodeKind.String, value: '12.50' },
 * };
 * ```
 */
export interface GraphQlObjectFieldNodeInterface {
    readonly kind: typeof GraphQlValueNodeKind.ObjectField;
    readonly loc?: GraphQlValueNodeLocationType;
    readonly name: GraphQlNameNodeInterface;
    readonly value: GraphQlValueNodeType;
}

/**
 * An input object literal whose every field value is itself a constant literal.
 *
 * @example
 * ```ts
 * const node: GraphQlObjectValueNodeInterface = { kind: GraphQlValueNodeKind.Object, fields: [] };
 * ```
 */
export interface GraphQlObjectValueNodeInterface {
    readonly kind: typeof GraphQlValueNodeKind.Object;
    readonly loc?: GraphQlValueNodeLocationType;
    readonly fields: readonly GraphQlObjectFieldNodeInterface[];
}

/**
 * Every constant literal a scalar's `coerceInputLiteral` can be handed.
 *
 * The union must stay complete. A callback declared over a narrower union would
 * refuse to accept a node the parser is entitled to produce, and the seam that
 * hands this configuration to the reference implementation would stop type-checking.
 *
 * @example
 * ```ts
 * function readString(valueNode: GraphQlValueNodeType): string {
 *     if(valueNode.kind !== GraphQlValueNodeKind.String) throw new Error('Expected a string literal.');
 *     return valueNode.value;
 * }
 * ```
 */
export type GraphQlValueNodeType =
    | GraphQlStringValueNodeInterface
    | GraphQlIntegerValueNodeInterface
    | GraphQlFloatValueNodeInterface
    | GraphQlBooleanValueNodeInterface
    | GraphQlEnumValueNodeInterface
    | GraphQlNullValueNodeInterface
    | GraphQlListValueNodeInterface
    | GraphQlObjectValueNodeInterface;
